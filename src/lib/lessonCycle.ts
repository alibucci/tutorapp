import { hasDebrief } from "./debrief";
import { homeworkDone } from "./homework";
import type { Lesson } from "./types";

/**
 * The lesson's own five steps (UI/UX V2: New lesson, Lesson, Debrief, After
 * the lesson): Prepare → Teach → Debrief → Assign → Review.
 *
 * Each step's state comes from the lesson record, never from the page being
 * looked at, so the strip cannot claim what has not happened. The page only
 * marks which step the tutor is viewing. A step links only once it can be
 * opened: a step still ahead is plain text.
 *
 * - Prepare: done once the lesson exists.
 * - Teach: done once the lesson has ended (or has a debrief or summary,
 *   for lessons from before the end was recorded).
 * - Debrief: done once there are answers, or the tutor went on without.
 * - Assign: done once the homework is sent.
 * - Review: done once the learner has finished it.
 *
 * Pure, so `scripts/lessonCycle.test.mjs` can hold it to its word.
 */

export const CYCLE_STEPS = ["prepare", "teach", "debrief", "assign", "review"] as const;
export type CycleStep = (typeof CYCLE_STEPS)[number];

const LABEL: Record<CycleStep, string> = {
  prepare: "Prepare",
  teach: "Teach",
  debrief: "Debrief",
  assign: "Assign",
  review: "Review",
};

export type CycleStage = {
  id: CycleStep;
  label: string;
  state: "done" | "now" | "todo";
  /** The page the tutor is on. */
  current: boolean;
  href?: string;
};

type CycleLesson = Pick<Lesson, "id" | "studentId" | "endedAt" | "debrief" | "debriefSkipped" | "summary" | "homework">;

/** Which steps are done, for a lesson; none for a lesson not made yet. */
function doneSteps(lesson: CycleLesson | null): Record<CycleStep, boolean> {
  if (!lesson) return { prepare: false, teach: false, debrief: false, assign: false, review: false };
  const debriefed = hasDebrief(lesson) || Boolean(lesson.debriefSkipped);
  return {
    prepare: true,
    teach: Boolean(lesson.endedAt) || debriefed || Boolean(lesson.summary),
    debrief: debriefed,
    assign: Boolean(lesson.homework?.sentAt),
    review: homeworkDone(lesson.homework),
  };
}

export function lessonCycle(lesson: CycleLesson | null, viewing: CycleStep): CycleStage[] {
  const done = doneSteps(lesson);
  // The first step not done is the one waiting; with all done, none is.
  const now = CYCLE_STEPS.find((s) => !done[s]);
  const href: Record<CycleStep, string | undefined> = lesson
    ? {
        prepare: undefined,
        teach: `/lesson/${lesson.id}`,
        debrief: `/lesson/${lesson.id}/debrief`,
        assign: `/lesson/${lesson.id}/review`,
        review: `/student/${encodeURIComponent(lesson.studentId)}?tab=progress`,
      }
    : { prepare: undefined, teach: undefined, debrief: undefined, assign: undefined, review: undefined };
  return CYCLE_STEPS.map((id) => {
    const state = done[id] ? "done" : id === now ? "now" : "todo";
    // Teaching again after the lesson has ended is not a thing: its page
    // turns into the summary, so a finished Teach does not link back.
    const reachable = state !== "todo" && !(id === "teach" && done.teach);
    return {
      id,
      label: LABEL[id],
      state,
      current: id === viewing,
      ...(reachable && href[id] && id !== viewing && { href: href[id] }),
    };
  });
}

type GroupChild = Pick<Lesson, "homework">;

/**
 * The same five steps for a group lesson (UI/UX V2, prototype 10c). The group
 * lesson holds the shared teaching and debrief; each child's homework is on
 * the lesson split off for them, so Assign is done once every child's is
 * sent and Review once every child has finished. Before the split no child
 * has a lesson, and neither step can be done.
 */
export function groupLessonCycle(
  lesson: Pick<Lesson, "id" | "endedAt" | "debrief" | "debriefSkipped" | "summary">,
  children: GroupChild[],
  viewing: CycleStep,
): CycleStage[] {
  const debriefed = hasDebrief(lesson) || Boolean(lesson.debriefSkipped);
  const split = children.length > 0;
  const done: Record<CycleStep, boolean> = {
    prepare: true,
    teach: Boolean(lesson.endedAt) || debriefed,
    debrief: debriefed,
    assign: split && children.every((c) => Boolean(c.homework?.sentAt)),
    review: split && children.every((c) => homeworkDone(c.homework)),
  };
  const now = CYCLE_STEPS.find((s) => !done[s]);
  const results = `/lesson/${lesson.id}/group`;
  const href: Record<CycleStep, string | undefined> = {
    prepare: undefined,
    teach: `/lesson/${lesson.id}`,
    debrief: `/lesson/${lesson.id}/debrief`,
    assign: results,
    review: results,
  };
  return CYCLE_STEPS.map((id) => {
    const state = done[id] ? "done" : id === now ? "now" : "todo";
    // Split: the debrief went into each child's lesson and cannot be changed here.
    const reachable = state !== "todo" && !(id === "teach" && done.teach) && !(id === "debrief" && split);
    return {
      id,
      label: LABEL[id],
      state,
      current: id === viewing,
      ...(reachable && href[id] && id !== viewing && { href: href[id] }),
    };
  });
}
