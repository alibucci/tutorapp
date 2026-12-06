import type { DebriefSource, Lesson } from "./types";

/**
 * Where one debrief answer's words came from (F10-T03, LI-04: a tutor's
 * correction keeps its provenance).
 *
 * `said` is what was transcribed for the question, `typed` what was typed
 * beside it while recording, and `edited` the answer as the tutor changed it
 * on the check screen, if they did. An answer left as it was put together is
 * not corrected, even when the tutor clicked into it.
 */
export function debriefSource(
  said: string,
  typed: string,
  edited?: string,
): DebriefSource | undefined {
  const s = said.trim();
  const t = typed.trim();
  if (edited !== undefined) {
    if (!edited.trim()) return undefined;
    if (!s) return "typed";
    const asPut = [s, t].filter(Boolean).join("\n");
    if (edited.trim() !== asPut) return "corrected";
  }
  if (s && t) return "both";
  if (s) return "said";
  if (t) return "typed";
  return undefined;
}

/** How the review page names it. */
export const SOURCE_LABEL: Record<DebriefSource, string> = {
  said: "Said",
  typed: "Typed",
  both: "Said and typed",
  corrected: "Said, then corrected by you",
};

/** Whether the tutor said anything at all in the debrief: a saved one can be all blanks. */
export function hasDebrief(lesson: Pick<Lesson, "debrief">): boolean {
  return lesson.debrief.some((a) => a.text.trim());
}

/**
 * Whether the tutor may go on without a debrief (F10-T03): a single lesson
 * that has ended and has none. Not an intro note, which is nothing but its
 * answers, nor a group lesson, whose answers are how the children are kept
 * apart - there the tutor may leave answers blank and save.
 */
export function canSkipDebrief(
  lesson: Pick<Lesson, "kind" | "endedAt" | "debrief" | "groupId">,
): boolean {
  return (
    !lesson.kind &&
    !lesson.groupId &&
    Boolean(lesson.endedAt) &&
    !hasDebrief(lesson)
  );
}

/** The summary was written before the debrief it should reflect was last saved. */
export function summaryBehindDebrief(lesson: Pick<Lesson, "summary" | "debriefAt">): boolean {
  return Boolean(lesson.summary && lesson.debriefAt && lesson.debriefAt > lesson.summary.generatedAt);
}
