import { NextResponse } from "next/server";
import { LIMIT, readJson } from "@/lib/http";
import { characterCardOpen, planFor, storyCardOpen } from "@/lib/plans";
import { notRunning, ShownIn, withShown } from "@/lib/shownSlides";
import { getLesson, updateLesson } from "@/lib/store";

type Params = { params: Promise<{ id: string; cardId: string }> };

/**
 * Slides shown during a lesson (F10-T02, shownSlides.ts). The slide window
 * opened in the app posts here: slide ids and which screen, nothing a learner
 * said or did. Only the plan's own tutor, on the release list (planFor), can
 * reach it. Kept on the lesson running from this card; with none running -
 * the tutor looking through the slides on their own - nothing is kept and the
 * answer says so (409), so the slide window may report the slide again later.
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
  const parsed = ShownIn.safeParse(raw);
  if (!parsed.success) return NextResponse.json({ error: "That could not be read." }, { status: 400 });

  const ref = { planId: id, cardId };
  const lesson = card.lessonId ? await getLesson(card.lessonId) : null;
  const why = notRunning(lesson, ref, Date.now());
  if (why || !lesson) return NextResponse.json({ error: why, saved: false }, { status: 409 });

  const ids = new Set((card.materials?.slides ?? []).map((s) => s.id));
  const now = new Date().toISOString();
  let refused: string | null = null;
  await updateLesson(lesson.id, (current) => {
    // Decided again under the lesson's lock: it may have ended meanwhile.
    refused = notRunning(current, ref, Date.parse(now));
    if (refused) return null;
    const shown = withShown(current.shown, parsed.data.slides, ids, now);
    return shown ? { shown } : null;
  });
  if (refused) return NextResponse.json({ error: refused, saved: false }, { status: 409 });
  return NextResponse.json({ saved: true });
}
