import { NextResponse } from "next/server";
import { deckVersion, MeasureIn } from "@/lib/deckQuality";
import { LIMIT, readJson } from "@/lib/http";
import { characterCardOpen, planFor, startFit, storyCardOpen, updateCard } from "@/lib/plans";

type Params = { params: Promise<{ id: string; cardId: string }> };

/**
 * How the slides really drew (F04-T06 v1.1, deckQuality.ts). The tutor's
 * editor opens the deck out of sight, the deck's own script fits every slide
 * as on a projector, and posts here: slide ids and two numbers each, nothing
 * a learner wrote or said. Only the plan's own tutor, on the release list
 * (planFor), can reach it.
 *
 * A measurement of slides that have changed since is refused (409): it
 * would describe a lesson that no longer exists. Slides measured too full
 * may then be written shorter in the background (plans.ts startFit);
 * `fitting` says whether that started, so the editor knows to wait.
 */
export async function POST(request: Request, { params }: Params) {
  const { id, cardId } = await params;
  const found = await planFor(id);
  const card = found?.plan.cards.find((c) => c.id === cardId);
  if (!found || !card || !(await storyCardOpen(found.plan, card)) || !(await characterCardOpen(found.plan, card))) {
    return NextResponse.json({ error: "No such lesson." }, { status: 404 });
  }
  const raw = await readJson<unknown>(request, LIMIT.small);
  if (raw instanceof Response) return raw;
  const parsed = MeasureIn.safeParse(raw);
  if (!parsed.success) return NextResponse.json({ error: "That measurement could not be read." }, { status: 400 });
  const { version, slides } = parsed.data;

  let stale = false;
  const done = await updateCard(id, cardId, (now) => {
    const current = now.materials?.slides ?? [];
    if (!current.length || deckVersion(current) !== version) {
      stale = true;
      return null;
    }
    const ids = new Set(current.map((s) => s.id));
    return {
      rendered: { version, at: new Date().toISOString(), slides: slides.filter((s) => ids.has(s.id)) },
      // A measurement is not a change to the lesson: the offline file stays fresh.
      updatedAt: now.updatedAt,
    };
  });
  if (!done) return NextResponse.json({ error: "No such lesson." }, { status: 404 });
  if (stale) return NextResponse.json({ error: "The slides changed since they were measured." }, { status: 409 });
  const fitting = await startFit(done.plan, done.card);
  return NextResponse.json({ ok: true, fitting });
}
