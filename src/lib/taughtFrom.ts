import { materialsHash } from "./slideRevisions";
import { teachingVersion } from "./teachingContent";
import type { LessonMaterials, PlanCard, PlanPoint, TaughtFrom, TaughtVersion } from "./types";

/**
 * What a lesson was actually taught from (F10-T02, LI-02).
 *
 * When a lesson starts from a plan card, the lesson keeps the plan's points
 * and the slides' version as they are then; when it ends, the slides'
 * version again if the tutor changed them during the lesson. The slides
 * themselves are kept with the card's versions (slideRevisions.ts, pinned as
 * "taught"); the lesson holds only their fingerprints, so it never carries a
 * second copy of the deck.
 *
 * What this is not: proof that anything was taught. A slide in the version is
 * planned material, not covered material. What the lesson reached is still
 * the after-lesson check's (planCheck.ts), made from the transcript and the
 * tutor's notes against these points, never from the deck.
 *
 * Pure: plans.ts writes it; lessonContext.ts (plannedFor) reads it. Not
 * imported there: this module reaches slideRevisions.ts, and lessonContext.ts
 * must stay light (exercises.ts imports it).
 */

/** The fingerprints of one state of the slides; none when there are no slides. */
export function versionOf(m: LessonMaterials | undefined, at: string): TaughtVersion | undefined {
  if (!m?.slides.length) return undefined;
  return { at, hash: materialsHash(m), teaching: teachingVersion(m), slides: m.slides.length };
}

/** What a lesson starting now from this card is taught from. */
export function taughtFromCard(
  card: Pick<PlanCard, "words" | "goal" | "materials" | "blueprint">,
  points: PlanPoint[],
  at: string,
): TaughtFrom {
  const start = versionOf(card.materials, at);
  const blueprintVersion = card.materials?.blueprintVersion ?? card.blueprint?.version;
  return {
    at,
    points,
    words: [...card.words],
    goal: card.goal,
    ...(blueprintVersion !== undefined && { blueprintVersion }),
    ...(start && { start }),
  };
}

/**
 * The record once the lesson has ended with the slides as they are now, or
 * null when it already says so. A lesson whose slides were changed and then
 * put back as they were ends on its starting version, and says so.
 */
export function withEnd(from: TaughtFrom, m: LessonMaterials | undefined, at: string): TaughtFrom | null {
  const now = versionOf(m, at);
  if (!now) return null;
  if (now.hash === from.start?.hash) {
    if (!from.end) return null;
    const rest = { ...from };
    delete rest.end;
    return rest;
  }
  if (now.hash === from.end?.hash) return null;
  return { ...from, end: now };
}

/** Whether what the learners were taught changed during the lesson, not only how it looked. */
export function changedDuringLesson(from: TaughtFrom): boolean {
  return Boolean(from.end && from.start && from.end.teaching !== from.start.teaching);
}
