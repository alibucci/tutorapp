import { homeworkDone } from "./homework";
import type { Lesson, Student } from "./types";

/** The part of a staff session this needs (auth.ts Session), kept here so the tests need no cookies. */
type Staff = { role: "admin" | "tutor"; id: string };

/**
 * Who is asking for one lesson's homework, decided from what the request
 * carries - pure, so the tests can try every way in (access.ts reads the
 * cookies and calls this).
 *
 * - "tutor": the tutor who owns the child, or the superadmin. Any time.
 * - "child": the family's sign-in or the child's private link, once the
 *   homework is sent and while the child is not archived.
 * - "parent": the parent's private link, once the homework is handed in -
 *   to look at, never to answer.
 * - null: nobody this homework is for.
 */
export type HomeworkViewer = "tutor" | "child" | "parent";

export function homeworkViewer(opts: {
  lesson: Lesson;
  student: Student;
  staff: Staff | null;
  /** The student id of the family signed in, if any. */
  familyId: string | null;
  /** A private link's key from the request, if any. */
  key: string | null;
}): HomeworkViewer | null {
  const { lesson, student, staff, familyId, key } = opts;
  if (staff && (staff.role === "admin" || student.tutorId === staff.id)) return "tutor";
  if (student.archivedAt) return null;
  // A group's shared recording belongs to no child's page.
  if (lesson.kind === "group") return null;
  const child = familyId === student.id || (key !== null && key.length > 0 && key === student.studentKey);
  if (child && lesson.homework?.sentAt) return "child";
  const parent = key !== null && key.length > 0 && key === student.parentKey;
  if (parent && homeworkDone(lesson.homework)) return "parent";
  return null;
}

/**
 * Why the child's own homework cannot be opened right now (F15-T02), so the
 * page can say so kindly instead of "not found". Only for the child it is for
 * - the family's sign-in or the child's private link - and only while it is
 * not open to them; anyone else still gets nothing at all.
 *
 * - "taken_back": the tutor took it back; it comes back when it is sent again.
 * - "put_away": a Smart Review the tutor skipped or archived.
 * - "not_ready": not sent yet.
 */
export type HomeworkUnavailable = "taken_back" | "put_away" | "not_ready";

export function unavailableReason(opts: {
  lesson: Lesson;
  student: Student;
  familyId: string | null;
  key: string | null;
}): HomeworkUnavailable | null {
  const { lesson, student, familyId, key } = opts;
  if (student.archivedAt || lesson.kind === "group" || !lesson.homework) return null;
  const child = familyId === student.id || (key !== null && key.length > 0 && key === student.studentKey);
  if (!child || lesson.homework.sentAt) return null;
  if (lesson.homework.takenBackAt) return "taken_back";
  if (lesson.review?.state === "skipped" || lesson.review?.state === "archived") return "put_away";
  return "not_ready";
}
