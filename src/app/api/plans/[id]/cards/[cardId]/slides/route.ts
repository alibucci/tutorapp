import { NextResponse } from "next/server";
import { LIMIT, readJson } from "@/lib/http";
import { characterCardOpen, planFor, storyCardOpen } from "@/lib/plans";
import { OpsIn } from "@/lib/slideSave";
import { saveSlideOps } from "@/lib/slideWrites";

type Params = { params: Promise<{ id: string; cardId: string }> };

/**
 * The slide workspace's edits (F06-T02): a batch of operations on the
 * lesson's slides (slideEdit.ts). Only the plan's own tutor, on the release
 * list (planFor), can reach it. Each change names the slide as the tutor last
 * saw it; one that changed since is refused, not written over, and the
 * answer carries the slides as they now are, so the editor can show them.
 *
 * The write itself is saveSlideOps (slideWrites.ts): the same function the
 * copilot's approval applies (F07-T05), so both go through one stale check
 * and one kept version.
 *
 * Refused while the lesson is being written; allowed while the app shortens
 * slides that did not fit, which never touches a slide changed meanwhile.
 */
export async function PATCH(request: Request, { params }: Params) {
  const { id, cardId } = await params;
  const found = await planFor(id);
  const card = found?.plan.cards.find((c) => c.id === cardId);
  if (!found || !card || !(await storyCardOpen(found.plan, card)) || !(await characterCardOpen(found.plan, card))) {
    return NextResponse.json({ error: "No such lesson." }, { status: 404 });
  }
  const raw = await readJson<unknown>(request, LIMIT.medium);
  if (raw instanceof Response) return raw;
  const parsed = OpsIn.safeParse(raw);
  if (!parsed.success) return NextResponse.json({ error: "Those changes could not be read." }, { status: 400 });

  const saved = await saveSlideOps({
    plan: found.plan,
    cardId,
    ops: parsed.data.ops,
    ai: parsed.data.ai === true,
  });
  if (!saved.ok) return NextResponse.json({ error: saved.error }, { status: saved.status });
  return NextResponse.json(saved.saved);
}
