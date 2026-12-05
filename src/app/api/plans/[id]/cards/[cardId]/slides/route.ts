import { NextResponse } from "next/server";
import { LIMIT, readJson } from "@/lib/http";
import { FIT_STEP, characterCardOpen, isBuilding, planFor, storyCardOpen, updateCard } from "@/lib/plans";
import { slideHash, type SlidesSaved } from "@/lib/slideEdit";
import { OpsIn, applySlideOps, heldAfter } from "@/lib/slideSave";
import { acceptsProposal, keepBeforeEdits, keepVersion } from "@/lib/slideRevisions";
import type { LessonMaterials } from "@/lib/types";

type Params = { params: Promise<{ id: string; cardId: string }> };

/**
 * The slide workspace's edits (F06-T02): a batch of operations on the
 * lesson's slides (slideEdit.ts). Only the plan's own tutor, on the release
 * list (planFor), can reach it. Each change names the slide as the tutor last
 * saw it; one that changed since is refused, not written over, and the
 * answer carries the slides as they now are, so the editor can show them.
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

  let failure: { error: string; status: number } | undefined;
  let outcome: Omit<SlidesSaved, "slides" | "updatedAt"> = { keys: {}, refused: [] };
  // The lesson as it was before this change, and whether the change takes an AI proposal (F06-T04).
  let before: LessonMaterials | undefined;
  let fromAi = false;
  const done = await updateCard(id, cardId, (now) => {
    if (!now.materials) {
      failure = { error: "This lesson has no slides yet.", status: 409 };
      return null;
    }
    if (isBuilding(now) && now.building?.step !== FIT_STEP) {
      failure = { error: "The lesson is being written. Your changes are kept here; they save when it is done.", status: 409 };
      return null;
    }
    const at = new Date().toISOString();
    const applied = applySlideOps(now.materials.slides, parsed.data.ops, {
      topic: now.topic,
      now: at,
      hashOf: slideHash,
      held: now.materials.held,
    });
    if ("error" in applied) {
      failure = { error: applied.error, status: 400 };
      return null;
    }
    outcome = { keys: applied.keys, refused: applied.refused };
    const same = JSON.stringify(applied.slides) === JSON.stringify(now.materials.slides);
    // Nothing changed (every change refused, or the same words again): not an edit.
    if (same) return null;
    before = now.materials;
    fromAi = parsed.data.ai === true || acceptsProposal(parsed.data.ops, now.materials.held);
    // What was taken out is held aside, so Undo can put it back whole.
    const held = heldAfter(now.materials.held, applied.removed.map((slide) => ({ why: "removed" as const, at, slide })), applied.slides);
    return { materials: { ...now.materials, slides: applied.slides, held } };
  });
  if (failure) return NextResponse.json({ error: failure.error }, { status: failure.status });
  if (!done) return NextResponse.json({ error: "No such lesson." }, { status: 404 });
  const ref = { tutorId: found.plan.tutorId, planId: id, cardId };
  if (before && fromAi) await keepVersion(ref, before, "before-ai");
  else if (before) await keepBeforeEdits(ref, before);
  const saved: SlidesSaved = {
    slides: done.card.materials?.slides ?? [],
    updatedAt: done.card.updatedAt,
    ...outcome,
  };
  return NextResponse.json(saved);
}
