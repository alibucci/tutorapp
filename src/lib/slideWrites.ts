import { FIT_STEP, isBuilding, updateCard } from "./plans";
import { slideHash, type SlidesSaved } from "./slideEdit";
import { applySlideOps, heldAfter, type OpIn } from "./slideSave";
import { acceptsProposal, keepBeforeEdits, keepVersion } from "./slideRevisions";
import type { LessonMaterials, LessonPlan, PlanCard } from "./types";

/**
 * One batch of slide edits, written through the editor's own save (F06-T02):
 * each operation names the slide as the tutor last saw it, so one that
 * changed meanwhile is refused rather than overwritten, and the lesson before
 * an accepted change is kept as a version.
 *
 * Shared by the slide workspace's route and the copilot's approval execution
 * (F07-T05), so an applied copilot preview is exactly the save a tutor's own
 * edit goes through - one write path, one stale check, one version.
 */

export type SlideWriteResult =
  | {
      ok: true;
      plan: LessonPlan;
      card: PlanCard;
      /** The slides after the save, as the editor reads them back. */
      saved: SlidesSaved;
      /** Whether anything was written: the same edits again change nothing. */
      changed: boolean;
    }
  | { ok: false; status: number; error: string };

export async function saveSlideOps(input: {
  plan: LessonPlan;
  cardId: string;
  ops: OpIn[];
  /** An AI proposal's accepted change keeps the lesson before it as a version. */
  ai: boolean;
}): Promise<SlideWriteResult> {
  const { plan, cardId, ops } = input;
  let failure: { error: string; status: number } | undefined;
  let outcome: Omit<SlidesSaved, "slides" | "updatedAt"> = { keys: {}, refused: [] };
  // The lesson as it was before this change, and whether the change takes an AI proposal (F06-T04).
  let before: LessonMaterials | undefined;
  let fromAi = false;
  let changed = false;
  const done = await updateCard(plan.id, cardId, (now) => {
    if (!now.materials) {
      failure = { error: "This lesson has no slides yet.", status: 409 };
      return null;
    }
    if (isBuilding(now) && now.building?.step !== FIT_STEP) {
      failure = {
        error: "The lesson is being written. Your changes are kept here; they save when it is done.",
        status: 409,
      };
      return null;
    }
    const at = new Date().toISOString();
    const applied = applySlideOps(now.materials.slides, ops, {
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
    fromAi = input.ai || acceptsProposal(ops, now.materials.held);
    // What was taken out is held aside, so Undo can put it back whole.
    const held = heldAfter(
      now.materials.held,
      applied.removed.map((slide) => ({ why: "removed" as const, at, slide })),
      applied.slides,
    );
    changed = true;
    return { materials: { ...now.materials, slides: applied.slides, held } };
  });
  if (failure) return { ok: false, status: failure.status, error: failure.error };
  if (!done) return { ok: false, status: 404, error: "No such lesson." };
  const ref = { tutorId: plan.tutorId, planId: plan.id, cardId };
  if (before && fromAi) await keepVersion(ref, before, "before-ai");
  else if (before) await keepBeforeEdits(ref, before);
  return {
    ok: true,
    plan: done.plan,
    card: done.card,
    changed,
    saved: {
      slides: done.card.materials?.slides ?? [],
      updatedAt: done.card.updatedAt,
      ...outcome,
    },
  };
}
