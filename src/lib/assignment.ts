import { homeworkDone } from "./homework";
import type { EarlierAttempt, Homework, Lesson } from "./types";

/**
 * Where a piece of homework stands (F11-T04, on the contract F13-T01 drew up
 * and F11-T01 applied to homework, accepted by Alibi on 5 Dec 2026).
 *
 * A read model: worked out from what each lesson already saves (`sentAt`,
 * `takenBackAt`, `answers`, `results`, `autoFailed`, a Smart Review's
 * `state`). Nothing here is stored, so nothing is migrated, and every
 * pipeline that writes those fields carries on as before.
 *
 * Character homework is "homework": it is the same record, built the same
 * way. "scheduled" is Smart Review's only - lesson homework is made by an
 * event (the debrief), not on a timetable, and before it is built it has no
 * assignment at all. A Smart Review slot that has not been filled yet is the
 * learning schedule's (`scheduleView`), not a lesson's.
 *
 * "overdue" waits for a deadline the tutor sets (F13-T02); none exists yet,
 * so nothing is ever overdue.
 */

export type AssignmentSource = "homework" | "smart_review";

export type AssignmentStatus =
  | "scheduled"
  | "ready"
  | "assigned"
  | "in_progress"
  | "completed"
  | "overdue"
  | "cancelled"
  | "failed";

export type Assignment = {
  lessonId: string;
  studentId: string;
  source: AssignmentSource;
  status: AssignmentStatus;
  /** When it came to this status, where that is known. */
  since?: string;
  /** Why it failed, for the tutor (only on "failed"). */
  error?: string;
  /** Goes set aside by a reopen, so the panel can show them. */
  earlier: number;
};

type Source = Pick<Lesson, "id" | "studentId" | "kind" | "review" | "homework" | "autoFailed">;

/** Whether anything the child could be given has been made. */
function built(h: Homework | undefined): boolean {
  return Boolean(h && ((h.exercises?.length ?? 0) > 0 || h.imageFile || (h.read?.pages.length ?? 0) > 0));
}

/** Whether the child has started: answered the picture, finished a game. */
function started(h: Homework): boolean {
  return Boolean(h.answers) || (h.results?.length ?? 0) > 0;
}

/**
 * The assignment a lesson's homework is, or null when there is none: nothing
 * built and nothing failed, or a group lesson (its homework goes out in each
 * child's own lesson, never the group's).
 */
export function assignmentOf(lesson: Source): Assignment | null {
  if (lesson.kind === "group") return null;
  const h = lesson.homework;
  const base = {
    lessonId: lesson.id,
    studentId: lesson.studentId,
    source: (lesson.review ? "smart_review" : "homework") as AssignmentSource,
    earlier: h?.earlier?.length ?? 0,
  };
  const is = (status: AssignmentStatus, since?: string, error?: string): Assignment => ({
    ...base,
    status,
    ...(since ? { since } : {}),
    ...(error ? { error } : {}),
  });

  const state = lesson.review?.state;
  // A Smart Review the tutor or the queue set aside: cancelled even when it
  // had already been sent (F15-T05). Skipping is how a tutor stops pushing a
  // review, and a skipped review must let go of its skills, or nothing else
  // can be made for them. Work the child had already handed in still stands.
  if ((state === "skipped" || state === "archived") && !homeworkDone(h)) {
    return is("cancelled", lesson.review?.stateAt);
  }

  // Something the child has been given stands as it is, whatever happened
  // to the queue since.
  if (h?.sentAt) {
    if (homeworkDone(h)) return is("completed", h.sentAt);
    return is(started(h) ? "in_progress" : "assigned", h.sentAt);
  }

  if (state === "deferred") return is("scheduled", lesson.review?.stateAt);

  // Taken back by the tutor: theirs to send again, never sent by itself.
  if (h?.takenBackAt) return is("cancelled", h.takenBackAt);
  if (lesson.autoFailed) return is("failed", lesson.autoFailed.at, lesson.autoFailed.error);
  if (built(h)) return is("ready");
  return null;
}

/**
 * The skills held by Smart Reviews that are still open: ready, scheduled
 * (deferred), assigned or in progress. A new review leaves them out so a
 * skill is never queued twice. Finished, cancelled (skipped, archived, taken
 * back) and failed reviews release theirs. A review sent but never done holds
 * its skills until it is finished or set aside - nothing piles up on it.
 */
export function skillsInOpenReviews(lessons: Source[]): Set<string> {
  const ids = new Set<string>();
  for (const l of lessons) {
    if (!l.review) continue;
    const status = assignmentOf(l)?.status;
    if (status === "ready" || status === "scheduled" || status === "assigned" || status === "in_progress") {
      for (const id of l.review.skillIds) ids.add(id);
    }
  }
  return ids;
}

/** How many earlier goes a homework keeps; the oldest go first. */
export const EARLIER_KEPT = 5;

/**
 * The homework handed back for another go. What the child had done is set
 * aside in `earlier`, not deleted, so a reopen never rewrites work that was
 * handed in. Pronunciation scores stay where they are, as before: they are
 * from the first try at each line.
 */
export function reopened(h: Homework, at: string): Homework {
  const next: Homework = { ...h };
  if (h.answers || h.results?.length) {
    const go: EarlierAttempt = { reopenedAt: at };
    if (h.answers) go.answers = h.answers;
    if (h.results?.length) go.results = h.results;
    next.earlier = [...(h.earlier ?? []), go].slice(-EARLIER_KEPT);
  }
  delete next.answers;
  delete next.results;
  return next;
}

/** How the homework panel names where a homework stands. */
export type AssignmentTag = {
  label: string;
  tone: "done" | "info" | "warn" | "quiet";
  /** Why it failed, for the tutor. */
  error?: string;
};

/**
 * The panel's tag (F11-T04): the assignment's status in the tutor's words.
 * `now` is what only the page knows - the homework is being built this
 * moment, or goes out by itself once built, or is a story waiting for the
 * tutor's check. Being built wins over an old failure: a retry is running.
 */
export function assignmentTag(
  a: Assignment | null,
  now: { building: boolean; goesItself: boolean; story: boolean },
): AssignmentTag {
  if (now.building && (!a || a.status === "failed" || a.status === "ready")) return { label: "Preparing…", tone: "quiet" };
  switch (a?.status) {
    case "completed":
      return { label: "Handed in", tone: "done" };
    case "in_progress":
      return { label: "Started", tone: "info" };
    case "assigned":
      return { label: "Sent · waiting", tone: "info" };
    case "cancelled":
      return a.source === "smart_review" ? { label: "Set aside", tone: "quiet" } : { label: "Taken back", tone: "warn" };
    case "scheduled":
      return { label: "Later", tone: "quiet" };
    case "failed":
      // Building or sending stopped short: either way it is the tutor's now.
      return { label: "Needs you", tone: "warn", ...(a.error ? { error: a.error } : {}) };
    case "ready":
      if (now.story) return { label: "Ready for your review", tone: "warn" };
      if (now.goesItself) return { label: "On its way", tone: "warn" };
      return { label: "Not sent", tone: "warn" };
    default:
      return { label: "Not sent", tone: "warn" };
  }
}
