import { NextResponse } from "next/server";
import { SUGGEST_MAX, cleanHorizon } from "@/lib/planHorizon";
import { LIMIT, readJson } from "@/lib/http";
import { MONTH_DEFAULT, fullBoardMessage, generationOpen, isSuggesting, roomOn, newCard, planFor, startBuild, startMonth, studentsOf } from "@/lib/plans";
import { nextLiveStory, storyFor, storyOpen } from "@/lib/storySlides";
import { cardById as characterCardById, characterOpenTo, nextCardInCategory } from "@/lib/character";
import { updatePlan } from "@/lib/store";
import { cleanBrief } from "@/lib/blueprint";
import { TOPIC_MAX } from "@/lib/planShared";
import { CHARACTER_CATEGORIES, type CharacterCategory, type LessonBlueprint, type PlanCard } from "@/lib/types";
import { copiedMaterials } from "@/lib/lessonCopy";

/** A blueprint without its learner letters and the per-learner support tied to them. */
function withoutLearners(bp: LessonBlueprint): LessonBlueprint {
  const out = { ...bp, activities: bp.activities.map((a) => ({ ...a })) };
  delete out.learners;
  for (const a of out.activities) delete a.support;
  return out;
}

type Params = { params: Promise<{ id: string }> };

/**
 * Add to the board:
 * - `{ mode: "topic", topic? }`  one lesson on the tutor's topic (or one the
 *   model picks), with its slides written straight away;
 * - `{ mode: "month", count?, horizon? }`  lessons suggested by the model, up to
 *   SUGGEST_MAX in turns; `horizon` is the stretch the tutor chose, kept;
 * - `{ mode: "blank" }`          an empty card to fill in by hand;
 * - `{ duplicate: cardId }`      a copy of a card, materials and all.
 */
export async function POST(request: Request, { params }: Params) {
  const { id } = await params;
  const found = await planFor(id);
  if (!found) return NextResponse.json({ error: "No such plan." }, { status: 404 });
  const { plan } = found;
  const body = await readJson<{
    mode?: unknown;
    topic?: unknown;
    count?: unknown;
    duplicate?: unknown;
    copyFrom?: unknown;
    storyId?: unknown;
    category?: unknown;
    cardId?: unknown;
    brief?: unknown;
    outline?: unknown;
    horizon?: unknown;
  }>(
    request,
    LIMIT.small,
  );
  if (body instanceof Response) return body;
  // A completed (or replaced) plan takes no new lessons; a paused one takes
  // ones added by hand but nothing written by the model - before a card is
  // added, so a paused plan never gets a lesson that cannot be built (F08).
  const closed = plan.lifecycle === "completed" || plan.lifecycle === "superseded";
  if (closed && !plan.archivedAt) {
    return NextResponse.json({ error: "This plan is completed. Start a new plan to add lessons." }, { status: 409 });
  }
  const writes = body.mode === "month" || body.mode === "topic" || body.mode === "story" || body.mode === "character";
  if (writes && !closed && !generationOpen(plan)) {
    const why = plan.archivedAt ? "This plan is archived. Restore it to build more lessons." : "This plan is paused. Resume it to build more lessons.";
    return NextResponse.json({ error: why }, { status: 409 });
  }
  const room = roomOn(plan);
  if (room <= 0) return NextResponse.json({ error: fullBoardMessage(plan) }, { status: 409 });

  if (body.mode === "month") {
    if (isSuggesting(plan)) return NextResponse.json(plan, { status: 202 });
    const count = Number(body.count ?? MONTH_DEFAULT);
    if (!Number.isInteger(count) || count < 1 || count > SUGGEST_MAX) {
      return NextResponse.json({ error: `From 1 to ${SUGGEST_MAX} lessons at a time.` }, { status: 400 });
    }
    if (count > room) {
      return NextResponse.json({ error: `There is room for ${room} more lesson${room === 1 ? "" : "s"} on this plan. Ask for ${room === 1 ? "one" : `${room} or fewer`}.` }, { status: 400 });
    }
    // The horizon the tutor chose, remembered for next time (planHorizon.ts); optional.
    const horizon = body.horizon === undefined ? undefined : cleanHorizon(body.horizon);
    if (horizon === null) return NextResponse.json({ error: "Choose how far ahead to plan." }, { status: 400 });
    return NextResponse.json(await startMonth(plan, count, horizon), { status: 202 });
  }

  let card: PlanCard;
  // A Bible story for a live lesson: only while the track is open for every
  // child of this plan. The next one in the programme, or one the tutor picks.
  if (body.mode === "story") {
    const { students } = await studentsOf(plan);
    if (!(await storyOpen(plan.tutorId, students))) {
      return NextResponse.json({ error: "No such lesson." }, { status: 404 });
    }
    const story = typeof body.storyId === "string" ? storyFor(body.storyId) : nextLiveStory(students);
    if (!story) return NextResponse.json({ error: "The programme has no more stories." }, { status: 409 });
    card = newCard({ topic: story.title, goal: `Today's good habit: ${story.value.rule}`, story: { storyId: story.id } });
    await updatePlan(id, (current) => ({ cards: [...current.cards, card] }));
    return NextResponse.json((await startBuild(id, card.id)) ?? card, { status: 201 });
  }
  // A Character Development lesson (F09-T06): the tutor picks the category
  // and, optionally, which of its cards; the next unused one otherwise.
  if (body.mode === "character") {
    if (!(await characterOpenTo(plan.tutorId))) {
      return NextResponse.json({ error: "No such lesson." }, { status: 404 });
    }
    const category = body.category as CharacterCategory;
    if (!(CHARACTER_CATEGORIES as readonly string[]).includes(category)) {
      return NextResponse.json({ error: "Choose a category." }, { status: 400 });
    }
    const usedIds = plan.cards.flatMap((c) => (c.character ? [c.character.cardId] : []));
    const picked = typeof body.cardId === "string" ? characterCardById(body.cardId) : nextCardInCategory(category, usedIds);
    if (!picked) return NextResponse.json({ error: "No such lesson." }, { status: 404 });
    card = newCard({ topic: picked.title, character: { cardId: picked.id, category: picked.category } });
    await updatePlan(id, (current) => ({ cards: [...current.cards, card] }));
    return NextResponse.json((await startBuild(id, card.id)) ?? card, { status: 201 });
  }
  // From the library: a card of one of this tutor's plans, into this one.
  const copy = body.copyFrom as { planId?: unknown; cardId?: unknown } | undefined;
  const fromPlan =
    copy && typeof copy.planId === "string" && typeof copy.cardId === "string"
      ? copy.planId === id
        ? plan
        : (await planFor(copy.planId))?.plan
      : undefined;
  if (copy && !fromPlan) return NextResponse.json({ error: "No such lesson." }, { status: 404 });
  if (typeof body.duplicate === "string" || fromPlan) {
    const sourceId = fromPlan ? (copy!.cardId as string) : (body.duplicate as string);
    const source = (fromPlan ?? plan).cards.find((c) => c.id === sourceId);
    if (!source) return NextResponse.json({ error: "No such lesson." }, { status: 404 });
    // Bible stories stay out of the library: not copied into other plans.
    if (source.story && fromPlan && fromPlan.id !== id) {
      return NextResponse.json({ error: "Bible stories are not copied between plans." }, { status: 409 });
    }
    card = newCard({
      topic: source.topic,
      words: source.words,
      goal: source.goal,
      link: source.link,
      source: source.source,
      audience: source.audience,
      visibility: "private",
      ...(fromPlan && { copiedFrom: source.id }),
      ...(source.story && { story: source.story }),
      ...(source.character && { character: source.character }),
      ...(source.brief && { brief: source.brief }),
      // The design the copied slides were written from; its history stays
      // behind. Copied to another plan, its learner letters would point at
      // the other plan's children: they stay behind too.
      ...(source.blueprint && { blueprint: fromPlan && fromPlan.id !== id ? withoutLearners(source.blueprint) : source.blueprint }),
      // New slide, sheet and quiz ids; nothing held aside; no wish into another plan.
      ...(source.materials && { materials: copiedMaterials(source.materials, { otherPlan: Boolean(fromPlan && fromPlan.id !== id) }) }),
    });
  } else if (body.mode === "topic") {
    const topic = typeof body.topic === "string" ? body.topic.trim().replace(/\s+/g, " ") : "";
    // Never cut without a word (the audit found topics silently cut at 60):
    // too long is said, and where the rest belongs.
    if (topic.length > TOPIC_MAX) {
      return NextResponse.json(
        { error: `The topic is too long: at most ${TOPIC_MAX} characters. Put instructions for this lesson under "This lesson only".` },
        { status: 400 },
      );
    }
    // The customized way in: what the tutor sets for this lesson only.
    const brief = cleanBrief(body.brief);
    if (brief === null) return NextResponse.json({ error: "Check the lesson's settings." }, { status: 400 });
    card = newCard({ topic, source: topic ? "tutor" : "ai", ...(brief && { brief }) });
  } else if (body.mode === "blank") {
    card = newCard({ topic: "New lesson" });
  } else {
    return NextResponse.json({ error: "Say what to add." }, { status: 400 });
  }

  await updatePlan(id, (current) => {
    const at = typeof body.duplicate === "string" ? current.cards.findIndex((c) => c.id === body.duplicate) + 1 : current.cards.length;
    const cards = [...current.cards];
    cards.splice(at, 0, card);
    return { cards };
  });
  // "Show me the plan first": the outline only, for the tutor to approve.
  const started = body.mode === "topic" ? await startBuild(id, card.id, { outline: body.outline === true }) : card;
  return NextResponse.json(started ?? card, { status: 201 });
}
