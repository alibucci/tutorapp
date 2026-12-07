import { planRevision } from "../planAdaptation";
import { materialsHash } from "../slideRevisions";
import type { LessonPlan } from "../types";

/**
 * The exact plan state a copilot preview was read from (F07-T05).
 *
 * An approval is bound to this, not only to the action: if the plan's
 * approved structure, its lifecycle, its board, or (for an edit) the lesson
 * it was about changed since the tutor saw the preview, applying it would
 * write a change nobody re-read. It is compared again on every apply, and a
 * mismatch is refused as stale with nothing written.
 *
 * This is a structure fingerprint, like F08-T04's planRevision, plus the
 * board and the target card - not the whole plan file: several things (the
 * memory log, a version kept, this approval list itself) change the record
 * without changing what a preview would look like.
 */
export function approvalRevision(plan: LessonPlan, cardId?: string): string {
  const card = cardId ? plan.cards.find((c) => c.id === cardId) : undefined;
  return JSON.stringify({
    structure: planRevision(plan),
    lifecycle: plan.lifecycle ?? null,
    archivedAt: plan.archivedAt ?? null,
    // A board that changed under a waiting lesson draft makes the draft stale,
    // so a new lesson is never added on top of work the tutor has not seen.
    board: plan.cards.map((c) => [c.id, c.status, c.updatedAt]),
    ...(cardId && {
      card: card
        ? [card.id, card.topic, card.goal, card.words, card.materials ? materialsHash(card.materials) : null]
        : null,
    }),
  });
}
