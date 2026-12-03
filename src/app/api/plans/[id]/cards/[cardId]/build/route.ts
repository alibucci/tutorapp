import { NextResponse } from "next/server";
import { deckFor } from "@/lib/deckFor";
import { LIMIT, readJson } from "@/lib/http";
import {
  checkLanguage,
  isBuilding,
  planFor,
  remakeActivity,
  remakeActivitySlides,
  proposeSlide,
  startBuild,
  startRedraw,
  storyCardOpen,
  characterCardOpen,
} from "@/lib/plans";

type Params = { params: Promise<{ id: string; cardId: string }> };

/**
 * Write the lesson's materials again.
 * - `{ wish?, keepEdited? }`  the whole lesson, in the background. Slides the
 *   tutor changed by hand stay where they are unless keepEdited is false.
 * - `{ outline: true, wish? }` the lesson's plan only, in the background, for
 *   the tutor to see, edit and approve before the slides.
 * - `{ activityId, wish? }`   one activity of the plan designed again.
 * - `{ activityId, slides }`  that activity's slides written again.
 * - `{ review: true }`        the optional AI read of language and level.
 * - `{ slideId, wish }`       one slide, answered straight away as a proposal:
 *   nothing is written; the editor shows it and saves it if the tutor
 *   accepts (F06-T03). With it, the lesson's deck with the proposal in place,
 *   to show it as the class would see it.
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
    redraw?: unknown;
    outline?: unknown;
    activityId?: unknown;
    slides?: unknown;
    review?: unknown;
  }>(request, LIMIT.small);
  if (body instanceof Response) return body;

  // A Bible story is told from its card and checked as a whole: no slide is
  // rewritten or drawn on its own, and it has no outline.
  if (card.story && (typeof body.slideId === "string" || typeof body.activityId === "string" || body.outline || body.review)) {
    return NextResponse.json({ error: "A Bible story is rebuilt as a whole, from its card." }, { status: 409 });
  }
  // A Character Development lesson is told from its card as a whole, same as a Bible story.
  if (card.character && (typeof body.slideId === "string" || typeof body.activityId === "string" || body.outline || body.review)) {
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
      const done =
        body.slides === true
          ? await remakeActivitySlides(found.plan, card, body.activityId)
          : await remakeActivity(found.plan, card, body.activityId, activityWish);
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

  if (typeof body.slideId === "string") {
    if (!wish) return NextResponse.json({ error: "Say what to change on the slide." }, { status: 400 });
    if (isBuilding(card)) return NextResponse.json({ error: "The lesson is being written. Wait for it." }, { status: 409 });
    try {
      const proposal = await proposeSlide(found.plan, card, body.slideId, wish);
      if (!proposal) return NextResponse.json({ error: "No such slide." }, { status: 404 });
      const slides = card.materials!.slides.map((s) => (s.id === proposal.slideId ? proposal.slide : s));
      const deck = await deckFor(found.plan, { ...card, materials: { ...card.materials!, slides } }, false, { measure: true });
      return NextResponse.json({ ...proposal, deck });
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
