import { NextResponse } from "next/server";
import { deckFor } from "@/lib/deckFor";
import { LIMIT, readJson } from "@/lib/http";
import {
  checkLanguage,
  isBuilding,
  planFor,
  remakeActivity,
  proposeActivitySlides,
  proposeLessonSlides,
  proposeSlides,
  startBuild,
  startRedraw,
  storyCardOpen,
  characterCardOpen,
  PROPOSE_MAX,
} from "@/lib/plans";
import type { LessonProposal } from "@/lib/slideProposal";
import type { LessonPlan, PlanCard } from "@/lib/types";

type Params = { params: Promise<{ id: string; cardId: string }> };

/**
 * Write the lesson's materials again.
 * - `{ wish?, keepEdited? }`  the whole lesson, in the background. Slides the
 *   tutor changed by hand stay where they are unless keepEdited is false.
 * - `{ outline: true, wish? }` the lesson's plan only, in the background, for
 *   the tutor to see, edit and approve before the slides.
 * - `{ activityId, wish? }`   one activity of the plan designed again.
 * - `{ activityId, slides }`  that activity's slides written again, as a
 *   proposal (below).
 * - `{ review: true }`        the optional AI read of language and level.
 * - `{ slideId, wish }` or `{ slideIds, wish }`  one slide or several chosen
 *   ones again, as a proposal.
 * - `{ lessonSlides: true, wish? }`  every slide of the lesson again from its
 *   plan as it is, as a proposal; the plan and the worksheets stay.
 * A proposal (F06-T03) changes nothing in the lesson: the editor shows it and
 * saves it if the tutor accepts. With it comes the lesson's deck with the
 * proposal in place, to show it as the class would see it.
 * - `{ slideId, redraw }`     a new picture for one slide, in the background.
 */
export async function POST(request: Request, { params }: Params) {
  const { id, cardId } = await params;
  const found = await planFor(id);
  const card = found?.plan.cards.find((c) => c.id === cardId);
  if (!found || !card || !(await storyCardOpen(found.plan, card)) || !(await characterCardOpen(found.plan, card))) {
    return NextResponse.json({ error: "No such lesson." }, { status: 404 });
  }
  const body = await readJson<{
    wish?: unknown;
    keepEdited?: unknown;
    slideId?: unknown;
    slideIds?: unknown;
    redraw?: unknown;
    outline?: unknown;
    activityId?: unknown;
    slides?: unknown;
    review?: unknown;
    lessonSlides?: unknown;
  }>(request, LIMIT.small);
  if (body instanceof Response) return body;

  // A Bible story is told from its card and checked as a whole: no slide is
  // rewritten or drawn on its own, and it has no outline.
  if (card.story && (typeof body.slideId === "string" || Array.isArray(body.slideIds) || typeof body.activityId === "string" || body.outline || body.review || body.lessonSlides)) {
    return NextResponse.json({ error: "A Bible story is rebuilt as a whole, from its card." }, { status: 409 });
  }
  // A Character Development lesson is told from its card as a whole, same as a Bible story.
  if (card.character && (typeof body.slideId === "string" || Array.isArray(body.slideIds) || typeof body.activityId === "string" || body.outline || body.review || body.lessonSlides)) {
    return NextResponse.json({ error: "A Character Development lesson is rebuilt as a whole, from its card." }, { status: 409 });
  }

  // The optional model read of the language and level: one call to the fast model.
  if (body.review === true) {
    if (isBuilding(card)) return NextResponse.json({ error: "The lesson is being written. Wait for it." }, { status: 409 });
    try {
      const done = await checkLanguage(found.plan, card);
      return NextResponse.json(done?.card ?? card);
    } catch (e) {
      console.error("[plans] language check", e);
      return NextResponse.json(
        { error: "The language check did not work just now. Nothing was changed; try again later." },
        { status: 502 },
      );
    }
  }

  // One activity of the outline designed again, or its slides written again.
  if (typeof body.activityId === "string") {
    if (isBuilding(card)) return NextResponse.json({ error: "The lesson is being written. Wait for it." }, { status: 409 });
    const activityWish = typeof body.wish === "string" ? body.wish.trim().slice(0, 400) : "";
    try {
      if (body.slides === true) {
        const proposal = await proposeActivitySlides(found.plan, card, body.activityId);
        if (!proposal) return NextResponse.json({ error: "No such activity, or the plan changed meanwhile." }, { status: 404 });
        return NextResponse.json(await withDeck(found.plan, card, proposal));
      }
      const done = await remakeActivity(found.plan, card, body.activityId, activityWish);
      if (!done) return NextResponse.json({ error: "No such activity, or the plan changed meanwhile." }, { status: 404 });
      return NextResponse.json(done.card);
    } catch (e) {
      console.error("[plans] activity", e);
      return NextResponse.json(
        { error: "The AI could not write that part just now. Nothing was changed; try again." },
        { status: 502 },
      );
    }
  }

  // A new picture for one slide.
  if (body.redraw === true && typeof body.slideId === "string") {
    if (isBuilding(card)) return NextResponse.json({ error: "The lesson is being written. Wait for it." }, { status: 409 });
    if (!(await startRedraw(found.plan, card, body.slideId))) {
      return NextResponse.json({ error: "No picture can be drawn for this slide." }, { status: 409 });
    }
    return NextResponse.json({ ok: true }, { status: 202 });
  }
  const wish = typeof body.wish === "string" ? body.wish.trim().slice(0, 400) : "";

  const slideIds =
    typeof body.slideId === "string"
      ? [body.slideId]
      : Array.isArray(body.slideIds)
        ? body.slideIds.filter((x): x is string => typeof x === "string" && x.length <= 80)
        : null;
  // Every slide again from the plan as it is: one call, as a proposal.
  if (body.lessonSlides === true) {
    if (isBuilding(card)) return NextResponse.json({ error: "The lesson is being written. Wait for it." }, { status: 409 });
    try {
      const proposal = await proposeLessonSlides(found.plan, card, wish);
      if (!proposal) return NextResponse.json({ error: "This lesson has no slides to rewrite yet." }, { status: 404 });
      return NextResponse.json(await withDeck(found.plan, card, proposal));
    } catch (e) {
      console.error("[plans] lesson slides", e);
      return NextResponse.json({ error: "The AI could not rewrite the slides just now. Nothing was changed; try again." }, { status: 502 });
    }
  }

  if (slideIds) {
    if (!wish) return NextResponse.json({ error: "Say what to change on the slide." }, { status: 400 });
    if (!slideIds.length || slideIds.length > PROPOSE_MAX) {
      return NextResponse.json({ error: `Choose one to ${PROPOSE_MAX} slides.` }, { status: 400 });
    }
    if (isBuilding(card)) return NextResponse.json({ error: "The lesson is being written. Wait for it." }, { status: 409 });
    try {
      const proposal = await proposeSlides(found.plan, card, slideIds, wish);
      if (!proposal) return NextResponse.json({ error: "No such slide." }, { status: 404 });
      return NextResponse.json(await withDeck(found.plan, card, proposal));
    } catch (e) {
      console.error("[plans] slide", e);
      return NextResponse.json({ error: "Could not write the slide. Try again." }, { status: 502 });
    }
  }

  if (isBuilding(card)) return NextResponse.json(card, { status: 202 });
  const started = await startBuild(id, cardId, {
    ...(wish && { wish }),
    keepEdited: body.keepEdited !== false,
    // The outline only, for the tutor to see and approve first.
    ...(body.outline === true && { outline: true }),
  });
  return NextResponse.json(started, { status: 202 });
}

/** A proposal with the lesson's deck drawn with it in place: the copy without live answers or names. */
async function withDeck(plan: LessonPlan, card: PlanCard, proposal: LessonProposal) {
  const deck = await deckFor(plan, { ...card, materials: { ...card.materials!, slides: proposal.slides } }, false, { measure: true });
  return { ...proposal, deck };
}
