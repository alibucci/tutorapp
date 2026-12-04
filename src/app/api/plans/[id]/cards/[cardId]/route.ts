import { NextResponse } from "next/server";
import { z } from "zod";
import { LIMIT, readJson } from "@/lib/http";
import { cleanBrief, editOutline, keepHistory } from "@/lib/blueprint";
import { buildExtraSheets } from "@/lib/lessonPlan";
import { approvalBlocks, checkLesson, programmeOf } from "@/lib/lessonCheck";
import { characterCardOpen, isBuilding, learnersOf, lessonMinutes, planFor, storyCardOpen, studentsOf, teachingOf, updateCard } from "@/lib/plans";
import { recordLiveStory, storyFor } from "@/lib/storySlides";
import { getCardRevisions, removeCardRevisions, updatePlan } from "@/lib/store";
import { dropUnused } from "@/lib/planImages";
import { keepBeforeEdits } from "@/lib/slideRevisions";
import { TOPIC_MAX, readTheme } from "@/lib/planShared";
import { SlideIn, savedSlides } from "@/lib/slideSave";
import { ACTIVITY_TYPES, SHEET_KINDS, type LessonMaterials, type PlanCard, type Sheet } from "@/lib/types";

type Params = { params: Promise<{ id: string; cardId: string }> };

const CardIn = z.object({
  topic: z.string().max(TOPIC_MAX).optional(),
  /** The look of the slides (F04 PG-03): one of DECK_THEMES, or "auto"/null for the learners' ages. */
  theme: z.unknown().optional(),
  goal: z.string().max(140).optional(),
  words: z.array(z.string().max(24)).max(8).optional(),
  status: z.enum(["planned", "done", "moved"]).optional(),
  plannedDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  slides: z.array(SlideIn).max(30).optional(),
  packed: z.boolean().optional(),
  mark: z.enum(["worked", "not", "none"]).optional(),
  sheetKinds: z.array(z.enum(SHEET_KINDS)).max(SHEET_KINDS.length).optional(),
  /** The review lines the tutor keeps; the ones left out are remembered as taken out. */
  review: z.array(z.string().max(200)).max(10).optional(),
  reviewOff: z.boolean().optional(),
  /** The tutor's edit of the lesson's plan (outline review, F03-T05). */
  outline: z
    .object({
      approach: z.string().max(400).optional(),
      objectives: z.array(z.object({ id: z.string().max(80).optional(), text: z.string().max(300) })).max(8),
      activities: z
        .array(
          z.object({
            id: z.string().max(80).optional(),
            title: z.string().max(120),
            type: z.enum(ACTIVITY_TYPES).optional(),
            minutes: z.number(),
            instructions: z.string().max(1000),
            objectives: z.array(z.string().max(80)).max(8),
            optional: z.boolean().optional(),
            differentiation: z.string().max(500).optional(),
            check: z.string().max(400).optional(),
          }),
        )
        .max(16),
    })
    .optional(),
  /** Approve the plan as it is (after any edit in the same request), or take approval back. */
  approve: z.boolean().optional(),
  /** What the tutor sets for this lesson only; null clears it. */
  brief: z.unknown().optional(),
});

/** How many taken-out review lines a card remembers: the newest. */
const SKIPPED_KEPT = 12;

/**
 * The tutor's say over the review a build worked in. A line taken out is kept
 * on the card so the next rebuild is told not to put it back; "no review"
 * empties the list and the next rebuild sends no practice record at all.
 * Neither changes the slides, so neither makes the offline file stale.
 */
function reviewPatch(card: PlanCard, body: { review?: string[]; reviewOff?: boolean }): Partial<PlanCard> {
  const patch: Partial<PlanCard> = {};
  if (body.review) {
    const kept = (card.review ?? []).filter((r) => body.review!.includes(r));
    const out = (card.review ?? []).filter((r) => !kept.includes(r));
    patch.review = kept.length ? kept : undefined;
    if (out.length) patch.reviewSkipped = [...(card.reviewSkipped ?? []), ...out].slice(-SKIPPED_KEPT);
  }
  if (body.reviewOff !== undefined) {
    patch.reviewOff = body.reviewOff || undefined;
    if (body.reviewOff) patch.review = undefined;
  }
  return patch;
}

/** The tutor's edits: card fields, or the whole slide list from the editor. */
export async function PATCH(request: Request, { params }: Params) {
  const { id, cardId } = await params;
  const found = await planFor(id);
  if (!found) return NextResponse.json({ error: "No such plan." }, { status: 404 });
  const before = found.plan.cards.find((c) => c.id === cardId);
  if (before && (!(await storyCardOpen(found.plan, before)) || !(await characterCardOpen(found.plan, before)))) {
    return NextResponse.json({ error: "No such lesson." }, { status: 404 });
  }
  const raw = await readJson<unknown>(request, LIMIT.medium);
  if (raw instanceof Response) return raw;
  const topicIn = (raw as { topic?: unknown } | null)?.topic;
  if (typeof topicIn === "string" && topicIn.trim().length > TOPIC_MAX) {
    return NextResponse.json(
      { error: `The topic is too long: at most ${TOPIC_MAX} characters. Put instructions for this lesson under "This lesson only".` },
      { status: 400 },
    );
  }
  const parsed = CardIn.safeParse(raw);
  if (!parsed.success) return NextResponse.json({ error: "Check the lesson's fields." }, { status: 400 });
  const body = parsed.data;
  const theme = body.theme === undefined ? undefined : readTheme(body.theme);
  if (theme === null) return NextResponse.json({ error: "Pick a look from the list." }, { status: 400 });
  const brief = body.brief === undefined ? undefined : cleanBrief(body.brief);
  if (brief === null) return NextResponse.json({ error: "Check the lesson's settings." }, { status: 400 });
  if ((body.outline || body.approve !== undefined) && (!before?.blueprint || before.story)) {
    return NextResponse.json({ error: "This lesson has no plan to change yet." }, { status: 409 });
  }
  if ((body.outline || body.approve) && before && isBuilding(before)) {
    return NextResponse.json({ error: "The lesson is being written. Wait for it." }, { status: 409 });
  }
  // The checks approval waits on read the programme of the children the plan is for.
  const programme = body.approve ? programmeOf((await studentsOf(found.plan)).students.map((s) => s.profile)) : undefined;
  let blocked: string[] = [];
  // The lesson as it was before the tutor's edit (F06-T04).
  let editedFrom: LessonMaterials | undefined;

  // Ticking match or reading on a lesson made before they existed: write just
  // those two now, so the tutor does not have to rebuild the whole lesson.
  let extra: Sheet[] = [];
  const has = new Set(before?.materials?.sheets.map((s) => s.kind));
  if (before?.materials && !before.story && body.sheetKinds?.some((k) => (k === "match" || k === "reading") && !has.has(k))) {
    try {
      const { students } = await studentsOf(found.plan);
      const learners = await learnersOf(students);
      const teaching = await teachingOf(found.plan.tutorId, students);
      extra = (await buildExtraSheets({ learners, card: before, teaching })).filter((s) => !has.has(s.kind));
    } catch {
      return NextResponse.json({ error: "Those sheets could not be written just now. Try again." }, { status: 502 });
    }
  }

  const result = await updateCard(id, cardId, (card) => {
    const patch: Partial<PlanCard> = {};
    if (body.topic !== undefined) patch.topic = body.topic.trim() || card.topic;
    if (body.goal !== undefined) patch.goal = body.goal.trim();
    if (body.words) {
      patch.words = body.words.map((w) => w.trim()).filter(Boolean).slice(0, 6);
    }
    if (body.status) patch.status = body.status;
    // The look changes the deck, so the offline file needs saving again.
    if (theme) patch.theme = theme.theme;
    if (body.mark) {
      patch.mark = body.mark === "none" ? undefined : body.mark;
      // A note for the library, not a change to the lesson.
      if (Object.keys(body).length === 1) patch.updatedAt = card.updatedAt;
    }
    if (body.plannedDate !== undefined) patch.plannedDate = body.plannedDate ?? undefined;
    if (body.review || body.reviewOff !== undefined) {
      Object.assign(patch, reviewPatch(card, body));
      if (Object.keys(body).every((k) => k === "review" || k === "reviewOff")) patch.updatedAt = card.updatedAt;
    }
    if (body.packed) {
      patch.packAt = new Date().toISOString();
      // Saving the pack is not a change to the lesson.
      if (Object.keys(body).length === 1) patch.updatedAt = card.updatedAt;
    }
    if (body.sheetKinds) {
      patch.sheetKinds = SHEET_KINDS.filter((k) => body.sheetKinds!.includes(k));
      if (extra.length && card.materials) {
        const now = new Set(card.materials.sheets.map((s) => s.kind));
        patch.materials = { ...card.materials, sheets: [...card.materials.sheets, ...extra.filter((s) => !now.has(s.kind))] };
      }
    }
    if (body.slides && card.materials) {
      const slides = savedSlides(card.materials.slides, body.slides, { topic: card.topic, now: new Date().toISOString() });
      patch.materials = { ...(patch.materials ?? card.materials), slides };
      if (JSON.stringify(slides) !== JSON.stringify(card.materials.slides)) editedFrom = card.materials;
    }
    if (body.brief !== undefined) patch.brief = brief;
    // The plan: edited by hand (a new version, kept ids, approval taken back),
    // then approved as it now stands if the tutor asked - unless a check says
    // it cannot be taught as it is.
    if (card.blueprint && (body.outline || body.approve !== undefined)) {
      let bp = card.blueprint;
      if (body.outline) {
        bp = editOutline(bp, body.outline);
        patch.blueprintHistory = keepHistory(card.blueprintHistory, card.blueprint);
      }
      if (body.approve) {
        blocked = approvalBlocks(checkLesson({ ...card, ...patch, blueprint: bp }, { minutes: lessonMinutes(found.plan, { ...card, ...patch }), programme }));
        if (!blocked.length) bp = { ...bp, approvedAt: new Date().toISOString() };
      } else if (body.approve === false) {
        bp = { ...bp };
        delete bp.approvedAt;
      }
      patch.blueprint = bp;
    }
    return patch;
  });
  if (!result) return NextResponse.json({ error: "No such lesson." }, { status: 404 });
  if (editedFrom) await keepBeforeEdits({ tutorId: found.plan.tutorId, planId: id, cardId }, editedFrom);
  if (blocked.length) {
    return NextResponse.json({ error: `Saved, but not approved yet: ${blocked.join(" ")}`, card: result.card }, { status: 409 });
  }
  // A Bible story marked taught moves the children's place in the programme,
  // the same one the homework follows.
  const story = storyFor(result.card.story?.storyId);
  if (story && body.status === "done" && before?.status !== "done") {
    await recordLiveStory((await studentsOf(result.plan)).students, story);
  }
  return NextResponse.json(result.card);
}

/** Remove a card, and its pictures unless another card still shows them. */
export async function DELETE(_request: Request, { params }: Params) {
  const { id, cardId } = await params;
  const found = await planFor(id);
  if (!found) return NextResponse.json({ error: "No such plan." }, { status: 404 });
  let removed: PlanCard | undefined;
  await updatePlan(id, (current) => {
    removed = current.cards.find((c) => c.id === cardId);
    return removed ? { cards: current.cards.filter((c) => c.id !== cardId) } : null;
  });
  if (!removed) return NextResponse.json({ error: "No such lesson." }, { status: 404 });
  // Its kept versions go with it (F06-T04), then every picture nothing else shows.
  const kept = await getCardRevisions(id, cardId);
  await removeCardRevisions(id, cardId);
  const versions = kept?.revisions ?? [];
  await dropUnused(found.plan.tutorId, {
    slides: [...(removed.materials?.slides ?? []), ...versions.flatMap((r) => r.slides)],
    sheets: [...(removed.materials?.sheets ?? []), ...versions.flatMap((r) => r.sheets)],
    videos: [],
    builtAt: "",
    held: removed.materials?.held,
  });
  return NextResponse.json({ ok: true });
}
