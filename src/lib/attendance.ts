import { ATTENDANCE, type Attendance, type Lesson } from "./types";

/** How each mark reads on a screen. */
export const ATTENDANCE_LABEL: Record<Attendance, string> = {
  present: "Present",
  late: "Late",
  "left-early": "Left early",
  absent: "Absent",
  unknown: "Not marked",
};

const isMark = (v: unknown): v is Attendance => typeof v === "string" && (ATTENDANCE as readonly string[]).includes(v);

/** A child's mark on a group lesson: unmarked is unknown, never assumed present. */
export function attendanceOf(lesson: Pick<Lesson, "attendance">, childId: string): Attendance {
  const mark = lesson.attendance?.[childId];
  return isMark(mark) ? mark : "unknown";
}

/**
 * The marks a tutor sent, kept only for children who were in this group
 * lesson and only with a known mark. "unknown" is the same as no mark, so it
 * is not stored. Anything else is dropped, never guessed.
 */
export function cleanAttendance(
  lesson: Pick<Lesson, "kind" | "groupStudentIds">,
  marks: Record<string, unknown>,
): Partial<Record<string, Attendance>> | null {
  if (lesson.kind !== "group") return null;
  const children = new Set(lesson.groupStudentIds ?? []);
  const out: Partial<Record<string, Attendance>> = {};
  for (const [child, mark] of Object.entries(marks)) {
    if (children.has(child) && isMark(mark) && mark !== "unknown") out[child] = mark;
  }
  return out;
}

/** Counts for a header: how many of each mark, and how many children in all. */
export function attendanceCounts(lesson: Pick<Lesson, "attendance" | "groupStudentIds">): Record<Attendance, number> & { total: number } {
  const ids = lesson.groupStudentIds ?? [];
  const counts = Object.fromEntries(ATTENDANCE.map((a) => [a, 0])) as Record<Attendance, number>;
  for (const id of ids) counts[attendanceOf(lesson, id)] += 1;
  return { ...counts, total: ids.length };
}
