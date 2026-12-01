import type { Lesson } from "./types";

/**
 * How long the raw words of a lesson are kept.
 *
 * A lesson's transcript (what the microphone heard) and the debrief's raw
 * transcript are needed until everything made from them is made: the summary
 * and parent message, the plan check, the tutor's review of skill changes,
 * and for a group lesson the split into each child's lesson. After that the
 * summary, the debrief answers and the homework carry the lesson, and the
 * raw text is only a copy of what a child said, kept for nothing.
 *
 * TRANSCRIPT_RETENTION_DAYS turns the rule on: raw transcripts of lessons
 * that ended more than that many days ago, and whose work is done, are
 * emptied. Unset, empty, 0 or not a number: off, and nothing changes - the
 * behaviour before this rule existed. The runner is retentionRun.ts.
 *
 * Pure, so the tests run it as it is.
 */

export const RETENTION_ENV = "TRANSCRIPT_RETENTION_DAYS";

/** What the tutor reads when a regeneration needs words that are gone. */
export const TRANSCRIPT_CLEARED =
  "This lesson's transcript was removed under the retention rule, so it cannot be read again. The summary and homework stay as they are.";

const DAY_MS = 24 * 60 * 60 * 1000;

/** The number of days from the environment, or null when the rule is off. */
export function retentionDays(value: string | undefined): number | null {
  if (!value?.trim()) return null;
  const n = Number(value.trim());
  if (!Number.isInteger(n) || n < 1) return null;
  return n;
}

/** Why a lesson's transcript stays, or null when it may go. For the tests and the run's counts. */
export function transcriptKeptBecause(lesson: Lesson, now: number, days: number | null): string | null {
  if (days === null) return "off";
  if (!lesson.transcript.length && !lesson.debriefTranscript.length) return "nothing to clear";
  const ended = lesson.endedAt ?? (lesson.kind === "intro" ? lesson.createdAt : undefined);
  if (!ended) return "not finished";
  if (now - new Date(ended).getTime() < days * DAY_MS) return "too recent";

  if (lesson.kind === "group") {
    // The shared recording is what each child's lesson is cut from.
    if (!lesson.groupLessonIds?.length) return "not split yet";
    if (lesson.planCard && !lesson.planCheck) return "plan check not done";
    return null;
  }
  if (!lesson.summary) return "no summary yet";
  // A child's lesson from a group is checked against the plan on the group lesson.
  if (lesson.planCard && !lesson.groupId && !lesson.planCheck) return "plan check not done";
  // Extra homework has no lesson to review; every other lesson waits for the
  // tutor's review of what it changes in the learner's skills.
  if (lesson.kind !== "practice" && !lesson.skillsAppliedAt) return "skills not reviewed";
  return null;
}

export function transcriptDue(lesson: Lesson, now: number, days: number | null): boolean {
  return transcriptKeptBecause(lesson, now, days) === null;
}

/** The change that clears it: the raw words go, a date says when and why. */
export function clearedTranscript(at: string): Pick<Lesson, "transcript" | "debriefTranscript" | "transcriptClearedAt"> {
  return { transcript: [], debriefTranscript: [], transcriptClearedAt: at };
}
