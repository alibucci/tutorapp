import { suggestionsWithout } from "./suggestions";
import type { Lesson, LessonPlan, ParentReport, Student, StudentGroup } from "./types";

/**
 * What permanent deletion takes with it, worked out before anything is
 * touched. Pure, so the tests can check the selection on fictional records;
 * deleteRun.ts carries it out against the store.
 *
 * Archiving is not this. Archiving hides a child and closes the family's way
 * in, and keeps everything for a restore. Deleting removes the record and
 * everything made from it, for good, and cannot be undone.
 *
 * Left alone on purpose:
 * - the usage log (data/usage): one line per paid call with ids, model and
 *   cost, never text - after deletion the ids point at nothing;
 * - messages already sent outside the app (WeChat, Telegram, email) and
 *   server backups made before the deletion.
 */

// ---------------------------------------------------------------------------
// References to lessons that are going
// ---------------------------------------------------------------------------

/**
 * The learner's own record with every reference to the given lessons taken
 * out: skill evidence and mistakes from them, the redo list built from their
 * answers, the schedule's links to them. A skill's status stays - the tutor
 * set it - but no longer rests on evidence that is gone. The tutor's brief
 * was written from those lessons too, so it goes and is written again on
 * request. Returns null when nothing refers to them.
 */
export function withoutLessons(student: Student, gone: ReadonlySet<string>): Partial<Student> | null {
  if (!gone.size) return null;
  let changed = false;
  const skills = (student.skills ?? []).map((s) => {
    const lessonIds = s.lessonIds.filter((id) => !gone.has(id));
    const evidence = s.evidence?.filter((e) => !gone.has(e.lessonId));
    const mistakes = s.mistakes?.filter((m) => !gone.has(m.lessonId));
    // Evidence the tutor took out (memoryPolicy.ts) came from a lesson too.
    const removed = s.removed?.filter((r) => !gone.has(r.evidence?.lessonId ?? r.mistakes?.[0]?.lessonId ?? ""));
    if (
      lessonIds.length === s.lessonIds.length &&
      (evidence?.length ?? 0) === (s.evidence?.length ?? 0) &&
      (mistakes?.length ?? 0) === (s.mistakes?.length ?? 0) &&
      (removed?.length ?? 0) === (s.removed?.length ?? 0)
    ) {
      return s;
    }
    changed = true;
    return { ...s, lessonIds, ...(evidence && { evidence }), ...(mistakes && { mistakes }), ...(removed && { removed }) };
  });

  const redo = student.redo
    ?.filter((r) => !gone.has(r.fromLesson))
    .map((r) => (r.usedIn && gone.has(r.usedIn) ? { ...r, usedIn: undefined } : r));
  if (redo && (redo.length !== student.redo!.length || redo.some((r, i) => r !== student.redo![i]))) changed = true;

  const log = student.schedule?.log?.map((e) =>
    e.lessonId && gone.has(e.lessonId) ? { ...e, lessonId: undefined, deleted: true } : e,
  );
  if (log?.some((e, i) => e !== student.schedule!.log![i])) changed = true;

  // The change log's entries about those lessons: their reasons and values came from them.
  const memoryLog = student.memoryLog?.filter((e) => !(e.lessonId && gone.has(e.lessonId)));
  if ((memoryLog?.length ?? 0) !== (student.memoryLog?.length ?? 0)) changed = true;

  // Suggestions quoting those lessons lose the quotes; a pending one with nothing left goes.
  const suggestions = suggestionsWithout(student.suggestions, gone);
  if (suggestions?.some((s, i) => s !== student.suggestions![i]) || (suggestions?.length ?? 0) !== (student.suggestions?.length ?? 0)) {
    changed = true;
  }

  const brief = Boolean(student.brief);
  if (!changed && !brief) return null;
  return {
    skills,
    ...(student.memoryLog && { memoryLog }),
    ...(student.suggestions && { suggestions }),
    ...(student.redo && { redo }),
    ...(student.schedule && log && { schedule: { ...student.schedule, log } }),
    ...(brief && { brief: undefined }),
  };
}

/** Weekly notes touching the lessons: drafts go; a note the parents have seen keeps its text, without the links. */
export function reportsTouching(
  reports: ParentReport[],
  gone: ReadonlySet<string>,
): { remove: string[]; unlink: { id: string; lessonIds: string[] }[] } {
  const remove: string[] = [];
  const unlink: { id: string; lessonIds: string[] }[] = [];
  for (const r of reports) {
    if (!r.lessonIds.some((id) => gone.has(id))) continue;
    if (!r.approvedAt) remove.push(r.id);
    else unlink.push({ id: r.id, lessonIds: r.lessonIds.filter((id) => !gone.has(id)) });
  }
  return { remove, unlink };
}

/** Plan cards that point at the lessons: the link goes, the card stays. */
export function planCardsTouching(plans: LessonPlan[], gone: ReadonlySet<string>): { planId: string; cardIds: string[] }[] {
  return plans
    .map((p) => ({ planId: p.id, cardIds: p.cards.filter((c) => c.lessonId && gone.has(c.lessonId)).map((c) => c.id) }))
    .filter((x) => x.cardIds.length > 0);
}

// ---------------------------------------------------------------------------
// One lesson
// ---------------------------------------------------------------------------

export type LessonDeletion = {
  /** The lesson itself. A group lesson's children keep their own lessons. */
  lessonId: string;
  /** A child's lesson split from a group: the group lesson forgets it. */
  groupLesson?: { id: string; groupLessonIds: string[] };
  reports: { remove: string[]; unlink: { id: string; lessonIds: string[] }[] };
  planCards: { planId: string; cardIds: string[] }[];
};

export function lessonDeletion(
  lesson: Lesson,
  context: { groupLesson?: Lesson | null; reports: ParentReport[]; plans: LessonPlan[] },
): LessonDeletion {
  const gone = new Set([lesson.id]);
  const group = context.groupLesson;
  return {
    lessonId: lesson.id,
    ...(group?.groupLessonIds?.includes(lesson.id) && {
      groupLesson: { id: group.id, groupLessonIds: group.groupLessonIds.filter((id) => id !== lesson.id) },
    }),
    reports: reportsTouching(context.reports, gone),
    planCards: planCardsTouching(context.plans, gone),
  };
}

// ---------------------------------------------------------------------------
// A whole learner
// ---------------------------------------------------------------------------

export type GroupLessonChange =
  | { id: string; remove: true }
  | { id: string; remove?: false; patch: Partial<Lesson> };

/**
 * A group lesson the learner was in, without them: their lines (as the tutor
 * labelled them) and their place in it go. It is filed under one of the
 * remaining children; with nobody left it goes entirely. Lines nobody
 * labelled cannot be told apart and stay: the tutor can delete the group
 * lesson itself.
 */
export function groupLessonWithout(lesson: Lesson, studentId: string, gone: ReadonlySet<string>): GroupLessonChange | null {
  const members = lesson.groupStudentIds ?? [];
  if (!members.includes(studentId) && lesson.studentId !== studentId) return null;
  const rest = members.filter((id) => id !== studentId);
  if (!rest.length) return { id: lesson.id, remove: true };
  return {
    id: lesson.id,
    patch: {
      studentId: rest[0],
      groupStudentIds: rest,
      ...(lesson.groupLessonIds && { groupLessonIds: lesson.groupLessonIds.filter((id) => !gone.has(id)) }),
      transcript: lesson.transcript.filter((s) => s.who !== studentId),
    },
  };
}

export type StudentDeletion = {
  studentId: string;
  /** The learner's own lessons (not group lessons), with their pictures. */
  lessonIds: string[];
  groupLessons: GroupLessonChange[];
  /** Every weekly note about the learner. */
  reportIds: string[];
  /** Plans for the learner alone, with their pictures. */
  planIds: string[];
  /** Cards in other plans (a group's) that pointed at the learner's lessons. */
  planCards: { planId: string; cardIds: string[] }[];
  /** Saved groups the learner leaves. */
  groupIds: string[];
};

export function studentDeletion(
  student: Pick<Student, "id">,
  all: {
    lessons: Lesson[];
    groupLessons: Lesson[];
    reports: ParentReport[];
    plans: LessonPlan[];
    groups: StudentGroup[];
  },
): StudentDeletion {
  const id = student.id;
  const lessonIds = all.lessons.filter((l) => l.studentId === id && l.kind !== "group").map((l) => l.id);
  const gone = new Set(lessonIds);
  const planIds = all.plans.filter((p) => p.studentId === id).map((p) => p.id);
  return {
    studentId: id,
    lessonIds,
    groupLessons: all.groupLessons
      .filter((l) => l.kind === "group")
      .map((l) => groupLessonWithout(l, id, gone))
      .filter((c): c is GroupLessonChange => c !== null),
    reportIds: all.reports.filter((r) => r.studentId === id).map((r) => r.id),
    planIds,
    planCards: planCardsTouching(
      all.plans.filter((p) => !planIds.includes(p.id)),
      gone,
    ),
    groupIds: all.groups.filter((g) => g.studentIds.includes(id)).map((g) => g.id),
  };
}

/** The counts for the log and the tutor: numbers only, never names or text. */
export function deletionCounts(d: StudentDeletion): Record<string, number> {
  return {
    lessons: d.lessonIds.length,
    groupLessons: d.groupLessons.length,
    reports: d.reportIds.length,
    plans: d.planIds.length,
    planCards: d.planCards.reduce((n, p) => n + p.cardIds.length, 0),
    groups: d.groupIds.length,
  };
}
