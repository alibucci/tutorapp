import { homeworkDone } from "./homework";
import { completedAt, activityKind } from "./week";
import type { Lesson } from "./types";

/**
 * What the parent's page is built on (F16-T02, slice 1).
 *
 * Four things are counted on their own and never added into one number:
 * lessons held (attendance), notes the tutor sent (what was said about them),
 * practice activities finished (done, not learnt), and the date range and
 * freshness of all of it. Where evidence is missing the page says so in
 * plain words - missing is never shown as a failing.
 *
 * Works on the family's copies of the lessons (forFamilyLesson) only, so
 * nothing private is in hand. No score, rank, percentage or comparison, and
 * nothing here judges beliefs, character or attitude.
 */
export type ParentEvidence = {
  /** Lessons the tutor held with the learner (not practice, review or story homework). */
  lessonsHeld: number;
  /** Of those, how many have a note the tutor has sent to the family. */
  notesSent: number;
  /** Homework, practice and story activities finished, by the child. */
  activitiesFinished: number;
  /** ISO date (Y-M-D) of the first and latest evidence of any kind, or null. */
  from: string | null;
  to: string | null;
  /** Plain sentences on what the page cannot say yet. Empty when nothing is missing. */
  limits: string[];
};

const day = (iso: string) => iso.slice(0, 10);

export function parentEvidence(lessons: Lesson[], groupLessons: Lesson[] = []): ParentEvidence {
  // Group lessons the child took part in are lessons held too (the store lists them apart).
  // A group lesson the tutor has split is already in `lessons` as the child's own copy
  // (its groupId is the group lesson's id): count it once.
  const split = new Set(lessons.map((l) => l.groupId).filter(Boolean));
  const held = [...lessons, ...groupLessons.filter((g) => !split.has(g.id))].filter((l) => activityKind(l) === "lesson" && Boolean(l.startedAt || l.endedAt));
  const notesSent = held.filter((l) => l.parentMessage?.copiedAt).length;
  const finished = lessons.filter((l) => homeworkDone(l.homework));

  const dates: string[] = [
    ...held.map((l) => l.endedAt ?? l.startedAt ?? l.createdAt),
    ...finished.map((l) => completedAt(l.homework)).filter((t): t is string => Boolean(t)),
  ].map(day);
  dates.sort();

  const limits: string[] = [];
  if (held.length === 0) limits.push("No lessons are recorded yet, so there is nothing to say about progress.");
  else if (notesSent < held.length)
    limits.push("Some lessons have no note yet. That means nothing was sent, not that nothing happened.");
  if (finished.length === 0)
    limits.push("No practice has been finished yet. Practice not done yet is never counted as a wrong answer.");
  if (held.length > 0 && held.length < 3)
    limits.push("There have been only a few lessons so far, so the picture is still early.");

  return {
    lessonsHeld: held.length,
    notesSent,
    activitiesFinished: finished.length,
    from: dates[0] ?? null,
    to: dates.at(-1) ?? null,
    limits,
  };
}
