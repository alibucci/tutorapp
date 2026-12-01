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
