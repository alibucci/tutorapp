import { getFamilySession, getSession, type Session } from "./auth";
import { homeworkViewer, unavailableReason, type HomeworkUnavailable, type HomeworkViewer } from "./accessRules";
import { getGroup, getLesson, getStudent } from "./store";
import { canOpenTutorRecord } from "./tenantDoors";
import type { Lesson, Student, StudentGroup } from "./types";

/**
 * Authorisation lives next to the data, not in proxy.ts.
 *
 * Every route that reads or writes one student's material goes through here, so
 * a tutor cannot reach another tutor's student by guessing an id.
 */

export function owns(session: Session, student: Student): boolean {
  // F17-T05: one implementation of the record door, in tenantDoors.ts. Its
  // meaning is unchanged: the owning tutor or the superadmin, never another
  // tutor - and AGENCY_TENANTS does not widen it.
  return canOpenTutorRecord(session, student.tutorId);
}

export async function studentFor(
  id: string,
): Promise<{ session: Session; student: Student } | null> {
  const session = await getSession();
  if (!session) return null;
  const student = await getStudent(id);
  if (!student || !owns(session, student)) return null;
  return { session, student };
}

export async function lessonFor(
  id: string,
): Promise<{ session: Session; lesson: Lesson; student: Student } | null> {
  const session = await getSession();
  if (!session) return null;
  const lesson = await getLesson(id);
  if (!lesson) return null;
  const student = await getStudent(lesson.studentId);
  if (!student || !owns(session, student)) return null;
  return { session, lesson, student };
}

/**
 * Who may see a lesson's homework: the tutor who owns the student, the
 * family signed in, or anyone holding the child's private link. The parent's
 * private link sees homework only once it is handed in - as history, never as
 * a task it could answer.
 */
export async function homeworkFor(
  lessonId: string,
  key: string | null,
): Promise<{ lesson: Lesson; student: Student; tutor: boolean; viewer: HomeworkViewer } | null> {
  const lesson = await getLesson(lessonId);
  if (!lesson) return null;
  const student = await getStudent(lesson.studentId);
  if (!student) return null;

  const staff = await getSession();
  const family = await getFamilySession();
  const viewer = homeworkViewer({ lesson, student, staff, familyId: family?.id ?? null, key });
  if (!viewer) return null;
  return { lesson, student, tutor: viewer === "tutor", viewer };
}

/** Why the asking child cannot open this homework now, or null (accessRules.ts). */
export async function homeworkUnavailable(lessonId: string, key: string | null): Promise<HomeworkUnavailable | null> {
  const lesson = await getLesson(lessonId);
  if (!lesson) return null;
  const student = await getStudent(lesson.studentId);
  if (!student) return null;
  const family = await getFamilySession();
  return unavailableReason({ lesson, student, familyId: family?.id ?? null, key });
}

/** A saved group, for the tutor who made it (or the superadmin). */
export async function groupFor(
  id: string,
): Promise<{ session: Session; group: StudentGroup } | null> {
  const session = await getSession();
  if (!session) return null;
  const group = await getGroup(id);
  if (!group || (session.role !== "admin" && group.tutorId !== session.id)) return null;
  return { session, group };
}
