import type { Session } from "./auth";
import { deletionCounts, lessonDeletion, studentDeletion, withoutLessons, type StudentDeletion } from "./deletion";
import { membershipWithout } from "./groupContext";
import { deleteResourcesScopedTo } from "./resources";
import {
  deleteReport,
  getLesson,
  getReport,
  listAllGroups,
  listAllPlans,
  listGroupLessons,
  listLessons,
  listReports,
  logDeletion,
  removeCopilotConversationsOf,
  removeLessonImages,
  removeLessonRecord,
  removePlanImages,
  removePlanRecord,
  removePlanRevisions,
  removeStudentRecord,
  removeAvatarPhotos,
  saveReport,
  updateGroup,
  updateLesson,
  updatePlan,
  updateStudent,
} from "./store";
import { forgetLessons } from "./slideRevisions";
import type { Lesson, Student } from "./types";

/**
 * Permanent deletion, carried out (the selection is deletion.ts). Only the
 * routes call this, after their own checks: the tutor owns the child (or it
 * is the superadmin), and the request carries the confirmation.
 *
 * Each record is removed under its own lock. The log line says what kind of
 * thing went, its id, which account did it and how many records - never a
 * name or any text.
 */

function who(session: Session): string {
  return `${session.role}:${session.id}`;
}

async function unlinkReports(r: { remove: string[]; unlink: { id: string; lessonIds: string[] }[] }) {
  await Promise.all(r.remove.map((id) => deleteReport(id)));
  for (const u of r.unlink) {
    const report = await getReport(u.id);
    if (report) await saveReport({ ...report, lessonIds: u.lessonIds });
  }
}

async function unlinkCards(cards: { planId: string; cardIds: string[] }[]) {
  for (const { planId, cardIds } of cards) {
    await updatePlan(planId, (plan) => ({
      cards: plan.cards.map((c) => (cardIds.includes(c.id) ? { ...c, lessonId: undefined } : c)),
    }));
  }
}

/** One lesson and what was made from it. Returns the counts it logged. */
export async function deleteLessonForever(lesson: Lesson, session: Session): Promise<Record<string, number>> {
  const groupLesson = lesson.groupId ? await getLesson(lesson.groupId) : null;
  const plan = lessonDeletion(lesson, {
    groupLesson,
    reports: await listReports(lesson.studentId),
    plans: await listAllPlans(),
  });

  // The record first: from here on no page or job can reach it.
  await removeLessonRecord(lesson.id);
  const images = await removeLessonImages(lesson.id);
  if (plan.groupLesson) {
    const keep = plan.groupLesson.groupLessonIds;
    await updateLesson(plan.groupLesson.id, () => ({ groupLessonIds: keep }));
  }
  await updateStudent(lesson.studentId, (s) => withoutLessons(s, new Set([lesson.id])));
  await unlinkReports(plan.reports);
  await unlinkCards(plan.planCards);
  // Taught versions of plan lessons (F06-T04) forget it too.
  await forgetLessons(
    (await listAllPlans()).map((p) => p.id),
    new Set([lesson.id]),
  );

  const counts = {
    lessons: 1,
    images,
    reportsRemoved: plan.reports.remove.length,
    reportsUnlinked: plan.reports.unlink.length,
    planCards: plan.planCards.reduce((n, p) => n + p.cardIds.length, 0),
  };
  await logDeletion({ what: "lesson", id: lesson.id, by: who(session), counts });
  console.log(`[delete] lesson ${lesson.id} by ${who(session)}`, counts);
  return counts;
}

/** A learner and everything made from them. Returns the counts it logged. */
export async function deleteStudentForever(student: Student, session: Session): Promise<Record<string, number>> {
  const plan: StudentDeletion = studentDeletion(student, {
    lessons: await listLessons(),
    groupLessons: await listGroupLessons(),
    reports: await listReports(student.id),
    plans: await listAllPlans(),
    groups: await listAllGroups(),
  });

  // The record first: the family's sign-in, links and open sessions all
  // check it, so every way in closes at once, and background jobs that look
  // the learner up find nobody.
  await removeStudentRecord(student.id);
  // Their photo, if one was ever kept (F01-T14): gone with them.
  await removeAvatarPhotos(student.id);

  let images = 0;
  for (const id of plan.lessonIds) {
    await removeLessonRecord(id);
    images += await removeLessonImages(id);
  }
  for (const change of plan.groupLessons) {
    if (change.remove) {
      await removeLessonRecord(change.id);
      images += await removeLessonImages(change.id);
    } else {
      const patch = change.patch;
      await updateLesson(change.id, () => patch);
    }
  }
  await Promise.all(plan.reportIds.map((id) => deleteReport(id)));
  let versions = 0;
  for (const id of plan.planIds) {
    await removePlanRecord(id);
    images += await removePlanImages(id);
    // Kept versions of its lessons (F06-T04).
    versions += await removePlanRevisions(id);
  }
  await unlinkCards(plan.planCards);
  // Taught versions in other plans (a group's) forget the child's lessons.
  const goneLessons = new Set([...plan.lessonIds, ...plan.groupLessons.filter((c) => c.remove).map((c) => c.id)]);
  await forgetLessons(
    (await listAllPlans()).map((p) => p.id),
    goneLessons,
  );
  for (const id of plan.groupIds) {
    // Deleted for good: out of the group's history too, not only its members.
    await updateGroup(id, (g) => ({
      studentIds: g.studentIds.filter((s) => s !== student.id),
      ...(g.membership && { membership: membershipWithout(g, student.id) }),
    }));
  }

  // Files the tutor kept for this child only (F09): file, text and attachments go too.
  const resources = await deleteResourcesScopedTo({ kind: "student", id: student.id });

  // The tutor's Copilot chats about this child: they quote the child's lessons.
  const conversations = await removeCopilotConversationsOf(student.id);

  const counts = { ...deletionCounts(plan), images, resources, versions, conversations };
  await logDeletion({ what: "student", id: student.id, by: who(session), counts });
  console.log(`[delete] student ${student.id} by ${who(session)}`, counts);
  return counts;
}
