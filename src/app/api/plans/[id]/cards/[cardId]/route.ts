import { NextResponse } from "next/server";
import { z } from "zod";
import { LIMIT, readJson } from "@/lib/http";
import { cleanBrief, editOutline, keepHistory } from "@/lib/blueprint";
import { buildExtraSheets, cleanSlide } from "@/lib/lessonPlan";
import { approvalBlocks, checkLesson, programmeOf } from "@/lib/lessonCheck";
import { isBuilding, learnersOf, lessonMinutes, planFor, storyCardOpen, studentsOf, teachingOf, updateCard } from "@/lib/plans";
import { recordLiveStory, storyFor } from "@/lib/storySlides";
import { deletePlanImage, listPlans, updatePlan } from "@/lib/store";
import { TOPIC_MAX, readTheme } from "@/lib/planShared";
import { ACTIVITY_TYPES, SHEET_KINDS, SLIDE_LAYOUTS, SLIDE_PARTS, type PlanCard, type Sheet, type Slide } from "@/lib/types";
import { randomUUID } from "crypto";

type Params = { params: Promise<{ id: string; cardId: string }> };

const SlideIn = z.object({
  id: z.string().max(80).optional(),
  part: z.enum(SLIDE_PARTS),
  title: z.string().max(200).default(""),
  text: z.string().max(400).optional(),
  say: z.string().max(200).optional(),
  emoji: z.string().max(32).optional(),
  notes: z.string().max(1000).optional(),
  harder: z
    .object({ title: z.string().max(200).optional(), text: z.string().max(400).optional(), say: z.string().max(200).optional() })
    .nullable()
    .optional(),
  image: z.string().max(120).optional(),
  removeImage: z.boolean().optional(),
  // The components (F04): the editor sends them back as the tutor left them;
  // cleanSlide holds them to their limits. Loose here on purpose, so a tutor's
  // half-finished quiz is saved and the checks say what is missing.
  layout: z.enum(SLIDE_LAYOUTS).optional(),
  points: z.array(z.string().max(1000)).max(20).optional(),
  terms: z
    .array(z.object({ word: z.string().max(200), meaning: z.string().max(400).optional(), emoji: z.string().max(32).optional(), say: z.string().max(200).optional() }))
    .max(20)
    .optional(),
  passage: z.string().max(3000).optional(),
  lines: z.array(z.object({ who: z.string().max(200), line: z.string().max(1000) })).max(20).optional(),
  table: z.object({ head: z.array(z.string().max(200)).max(6), rows: z.array(z.array(z.string().max(200)).max(6)).max(12) }).nullable().optional(),
  answers: z.array(z.string().max(1000)).max(20).optional(),
  /** Only the exercise: the check's id, version and mode stay the server's. */
  check: z.object({ exercise: z.unknown() }).nullable().optional(),
});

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

/** Same words on screen and in the notes: not a change worth keeping on a rebuild. */
function sameSlide(a: Slide, b: Omit<Slide, "id">): boolean {
  const keys = ["part", "layout", "title", "text", "say", "emoji", "notes", "image", "passage", "variant", "icon"] as const;
  const parts = ["harder", "points", "terms", "lines", "table", "answers"] as const;
  return (
    keys.every((k) => (a[k] ?? "") === (b[k] ?? "")) &&
    parts.every((k) => JSON.stringify(a[k] ?? null) === JSON.stringify(b[k] ?? null)) &&
    // The check's id and version are the server's: same task, same check.
    JSON.stringify(a.check ?? null) === JSON.stringify(b.check ?? null)
  );
}

/** The tutor's edits: card fields, or the whole slide list from the editor. */
export async function PATCH(request: Request, { params }: Params) {
  const { id, cardId } = await params;
  const found = await planFor(id);
  if (!found) return NextResponse.json({ error: "No such plan." }, { status: 404 });
  const before = found.plan.cards.find((c) => c.id === cardId);
  if (before && !(await storyCardOpen(found.plan, before))) {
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
      const before = new Map(card.materials.slides.map((s) => [s.id, s]));
      // A picture can only be one this lesson already has: never a path or a
      // file of somebody else's.
      const ownImages = new Set(card.materials.slides.map((s) => s.image).filter(Boolean));
      const now = new Date().toISOString();
      const slides: Slide[] = [];
      for (const s of body.slides) {
        const old = s.id ? before.get(s.id) : undefined;
        // A check edited by hand keeps its id; a changed task is one version
        // up, so answers say which version they were given to (F06 PE-08).
        const { check, ...rest } = s;
        const clean = cleanSlide(
          { ...rest, title: s.title || "", ...(check && { exercise: check.exercise }) },
          { topic: card.topic, old: old?.check },
        );
        if (!clean) continue;
        const image = s.removeImage ? undefined : s.image && ownImages.has(s.image) ? s.image : old?.image;
        // A slide edited by hand stays tied to the activity it was written for.
        const next = { ...clean, picture: old?.picture, ...(old?.activityId && { activityId: old.activityId }), ...(image && { image }) };
        if (old && sameSlide(old, next)) slides.push(old);
        else slides.push({ id: old?.id ?? randomUUID(), ...next, editedAt: now });
      }
      patch.materials = { ...(patch.materials ?? card.materials), slides };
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
  const stillUsed = new Set(
    (await listPlans(found.plan.tutorId)).flatMap((p) =>
      p.cards.flatMap((c) => [
        ...(c.materials?.slides ?? []).map((s) => s.image),
        ...(c.materials?.sheets ?? []).map((s) => s.image),
      ]),
    ),
  );
  const mine = [
    ...(removed.materials?.slides ?? []).map((s) => s.image),
    ...(removed.materials?.sheets ?? []).map((s) => s.image),
  ];
  await Promise.all(mine.filter((n) => n && !stillUsed.has(n)).map((n) => deletePlanImage(n)));
  return NextResponse.json({ ok: true });
}
