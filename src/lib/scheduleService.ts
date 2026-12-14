/**
 * One door for a schedule change on the server (FF-005, FF-001): the
 * one-date controls on a student's or group's page and the copilot's
 * confirmed proposal both come here. It applies a ScheduleOp under the
 * record's lock, refuses a change made against a schedule that has moved on
 * since (`base`), and lists clashes with the tutor's other lessons.
 *
 * The caller has already checked that the signed-in tutor owns the record.
 */

import { addDays, scheduleConflicts, type ScheduleConflict } from "./lessonTimes";
import { applyScheduleOp, type ScheduleOp } from "./scheduleOps";
export type { ScheduleOp };
import { getGroup, getStudent, listGroups, listStudents, updateGroup, updateStudent } from "./store";
import type { LessonTimes } from "./types";

export type ScheduleTarget = { kind: "student" | "group"; id: string };

export type ScheduleResult =
  | { ok: false; status: number; error: string }
  | {
      ok: true;
      name: string;
      /** The schedule before the change, and after it (undefined: none left). */
      before?: LessonTimes;
      after?: LessonTimes;
      conflicts: ScheduleConflict[];
      saved: boolean;
    };

/**
 * "Today" on the tutor's clock as the page says it, trusted only within a
 * day of the server's: near midnight the two disagree, and nothing else.
 */
export function tutorToday(claimed: unknown, now = new Date()): string {
  const server = now.toISOString().slice(0, 10);
  if (typeof claimed === "string" && /^\d{4}-\d{2}-\d{2}$/.test(claimed)) {
    if (claimed >= addDays(server, -1) && claimed <= addDays(server, 1)) return claimed;
  }
  return server;
}

async function othersOf(tutorId: string, target: ScheduleTarget) {
  const [students, groups] = await Promise.all([listStudents(tutorId), listGroups(tutorId)]);
  return [
    ...students.filter((s) => !s.archivedAt && !(target.kind === "student" && s.id === target.id)).map((s) => ({ name: s.name, times: s.lessonTimes })),
    ...groups.filter((g) => !g.archivedAt && !(target.kind === "group" && g.id === target.id)).map((g) => ({ name: g.name, times: g.lessonTimes })),
  ];
}

/**
 * Apply one change to a student's or group's lessons. `save: false` is the
 * preview: the result and its clashes, nothing written.
 */
export async function changeSchedule(input: {
  tutorId: string;
  target: ScheduleTarget;
  /** Applied in order, as one change: all of them or none. */
  ops: ScheduleOp[];
  today: string;
  /** The schedule's updatedAt the change was prepared against; a newer one refuses it. */
  base?: string | null;
  save: boolean;
}): Promise<ScheduleResult> {
  const { target, ops, today } = input;
  if (!ops.length) return { ok: false, status: 400, error: "There is no change to make." };
  const applyAll = (current: LessonTimes | undefined) => {
    let times: LessonTimes | undefined = current;
    let result: Omit<LessonTimes, "updatedAt"> | false = false;
    for (const op of ops) {
      const step = applyScheduleOp(times, op, today);
      if (!step.ok) return step;
      result = step.times;
      times = step.times === false ? undefined : { ...step.times, updatedAt: current?.updatedAt ?? "" };
    }
    return { ok: true as const, times: result };
  };
  const record = target.kind === "student" ? await getStudent(target.id) : await getGroup(target.id);
  if (!record || record.tutorId !== input.tutorId) return { ok: false, status: 404, error: "No such student or group." };
  if (record.archivedAt) return { ok: false, status: 409, error: `${record.name} is archived: no lessons are planned for them.` };

  const stale = (current?: LessonTimes) => input.base !== undefined && (current?.updatedAt ?? null) !== input.base;
  if (stale(record.lessonTimes)) {
    return { ok: false, status: 409, error: `${record.name}'s lessons changed since this was prepared. Look again before changing them.` };
  }
  const first = applyAll(record.lessonTimes);
  if (!first.ok) return { ok: false, status: 400, error: first.error };
  const stampOf = (t: Omit<LessonTimes, "updatedAt"> | false, at: string) => (t === false ? undefined : { ...t, updatedAt: at });
  const preview = stampOf(first.times, record.lessonTimes?.updatedAt ?? "");
  const conflicts = preview ? scheduleConflicts(preview, await othersOf(input.tutorId, target), today) : [];
  if (!input.save) {
    return { ok: true, name: record.name, before: record.lessonTimes, after: preview, conflicts, saved: false };
  }

  // Decided again under the record's lock: another save may have landed.
  let problem: { status: number; error: string } | null = null;
  let after: LessonTimes | undefined;
  const at = new Date().toISOString();
  const change = (current: { lessonTimes?: LessonTimes; archivedAt?: string }) => {
    if (current.archivedAt) {
      problem = { status: 409, error: `${record.name} is archived.` };
      return null;
    }
    if (stale(current.lessonTimes) || (input.base === undefined && current.lessonTimes?.updatedAt !== record.lessonTimes?.updatedAt)) {
      problem = { status: 409, error: `${record.name}'s lessons changed a moment ago. Look again before changing them.` };
      return null;
    }
    const applied = applyAll(current.lessonTimes);
    if (!applied.ok) {
      problem = { status: 400, error: applied.error };
      return null;
    }
    after = stampOf(applied.times, at);
    return { lessonTimes: after };
  };
  if (target.kind === "student") await updateStudent(target.id, change);
  else await updateGroup(target.id, change);
  if (problem) {
    const { status, error } = problem;
    return { ok: false, status, error };
  }
  return { ok: true, name: record.name, before: record.lessonTimes, after, conflicts, saved: true };
}
