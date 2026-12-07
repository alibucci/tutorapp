import { agencyReadDoor, type Denied } from "./agency";
import type {
  AgencyOverview,
  AgencyTotals,
  AssignmentOversight,
  CountMetric,
  MissingMetric,
  OversightStatus,
  TutorOversightRow,
  UpcomingLessons,
} from "./agencyOversightView";
import { assignmentOf } from "./assignment";
import type { Session } from "./auth";
import { objectiveProgress } from "./objectiveProgress";
import { isOpenPlan } from "./plans";
import {
  listAllGroups,
  listAllPlans,
  listGroupLessons,
  listLessons,
  listStudents,
  listTutors,
} from "./store";
import type { Lesson, LessonPlan, Student, StudentGroup, Tutor } from "./types";

/**
 * Agency oversight (F17-T03): counts, statuses and freshness for one agency,
 * aggregate only.
 *
 * ARCH-F17 and the T03 spec ask for an operational reading of one tenant -
 * how many learners, groups, upcoming lessons, assignments and plan objectives
 * its tutors have - without a ranking, a per-child drill-down or a new
 * analytics engine. Every number here is counted from records that already
 * exist; nothing is inferred from attendance, no model is called, and no child
 * name or private note is read into the payload.
 *
 * The access door is exactly F17-T02's agencyReadDoor: the superadmin sees any
 * agency, an agency admin only their own, a member gets 403, and another
 * tenant gets 404. The feature flag is checked inside that same door, so this
 * helper is inert while AGENCY_TENANTS is unset.
 *
 * Honest limits, said out loud rather than guessed:
 * - lesson dates are not stored in a calendar. A plan card's `plannedDate` is
 *   the only date a lesson can carry, so the next-seven-days count covers only
 *   dated planned cards; undated planned cards are counted separately.
 * - assignments have no due date and no tutor-review marker yet (F13/F16), so
 *   due, overdue and reviewed are "not available", not zero.
 * - "met" objectives are objectiveProgress.ts's hard reading (a checked lesson
 *   that reached every point), never something inferred from a finished lesson.
 */

const DAY = 86_400_000;
/** The upcoming-lessons window, in days from today. */
export const OVERSIGHT_UPCOMING_DAYS = 7;
/** Records touched within this window are "recent"; older ones are "quiet". */
const RECENT_MS = 7 * DAY;

export type AgencyOverviewResult = { overview: AgencyOverview } | Denied;

const MISSING = {
  due: "the records carry no homework due date",
  overdue: "no deadline is recorded, so nothing can be counted overdue",
  reviewed: "no tutor-review marker is recorded",
} as const;

function missingMetric(reason: string): CountMetric {
  return { value: null, available: false, note: `not available: ${reason}` };
}

const UNAVAILABLE: MissingMetric[] = [
  { key: "assignments.due", label: "Assignments due", reason: `not available: ${MISSING.due}.` },
  { key: "assignments.overdue", label: "Assignments overdue", reason: `not available: ${MISSING.overdue}.` },
  { key: "assignments.reviewed", label: "Assignments reviewed", reason: `not available: ${MISSING.reviewed}.` },
];

function emptyAssignments(): AssignmentOversight {
  return {
    handedIn: 0,
    due: missingMetric(MISSING.due),
    overdue: missingMetric(MISSING.overdue),
    reviewed: missingMetric(MISSING.reviewed),
  };
}

const sum = (values: number[]): number => values.reduce((n, value) => n + value, 0);

/** The newest valid timestamp, or null when none of them is a date. */
function latestStamp(...values: (string | null | undefined)[]): string | null {
  let best: string | null = null;
  let bestAt = -Infinity;
  for (const value of values) {
    if (!value) continue;
    const at = Date.parse(value);
    if (!Number.isFinite(at) || at <= bestAt) continue;
    best = value;
    bestAt = at;
  }
  return best;
}

/** The last thing that happened on this lesson, tutor or learner side. Timestamps only. */
function lessonStamp(lesson: Lesson): string | null {
  return latestStamp(
    lesson.createdAt,
    lesson.startedAt,
    lesson.endedAt,
    lesson.debriefAt,
    lesson.homework?.sentAt,
    lesson.homework?.answers?.submittedAt,
    ...(lesson.homework?.results ?? []).map((result) => result.finishedAt),
  );
}

/** The last tutor-side change a student record carries, without reading any content. */
function studentStamp(student: Student): string | null {
  return latestStamp(student.createdAt, student.brief?.at, ...(student.memoryLog ?? []).map((change) => change.at));
}

function statusFor(lastActivityAt: string | null, now: number): OversightStatus {
  if (!lastActivityAt) return "no_records";
  return now - Date.parse(lastActivityAt) <= RECENT_MS ? "recent" : "quiet";
}

/** "YYYY-MM-DD" in UTC, the same shape a plan card's plannedDate uses. */
function dayKey(at: number): string {
  return new Date(at).toISOString().slice(0, 10);
}

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Planned cards in the next seven days, from the active plans only. A card
 * with no date is real planned work, but it cannot be placed in the window;
 * it is reported separately and never guessed in.
 */
function upcomingFor(activePlans: LessonPlan[], now: number): UpcomingLessons {
  const from = dayKey(now);
  const to = dayKey(now + OVERSIGHT_UPCOMING_DAYS * DAY);
  let dated = 0;
  let undatedPlanned = 0;
  for (const plan of activePlans) {
    for (const card of plan.cards ?? []) {
      if (card.status !== "planned") continue;
      if (!card.plannedDate || !DATE_ONLY.test(card.plannedDate)) {
        undatedPlanned += 1;
        continue;
      }
      if (card.plannedDate >= from && card.plannedDate < to) dated += 1;
    }
  }
  const note = undatedPlanned
    ? `only planned cards with a planned date are placed in the next ${OVERSIGHT_UPCOMING_DAYS} days; ${undatedPlanned} planned ${
        undatedPlanned === 1 ? "card has" : "cards have"
      } no date and ${undatedPlanned === 1 ? "is" : "are"} not counted`
    : `planned cards dated in the next ${OVERSIGHT_UPCOMING_DAYS} days`;
  return { value: dated, available: true, partial: undatedPlanned > 0, note, undatedPlanned };
}

type TutorData = {
  activeStudents: Student[];
  archivedStudents: Student[];
  groups: StudentGroup[];
  plans: LessonPlan[];
  lessons: Lesson[];
  groupLessons: Lesson[];
};

function summarize(tutor: Tutor, data: TutorData, now: number): TutorOversightRow {
  const activePlans = data.plans.filter(isOpenPlan);
  const progressLessons = [...data.lessons, ...data.groupLessons];
  let objectivesMet = 0;
  let objectivesTotal = 0;
  for (const plan of activePlans) {
    for (const objective of objectiveProgress(plan, progressLessons)) {
      if (objective.status === "history") continue;
      objectivesTotal += 1;
      if (objective.status === "met") objectivesMet += 1;
    }
  }

  const assignments = emptyAssignments();
  // assignmentOf already leaves out group lessons; it only reads the homework
  // and review fields each record keeps. "completed" is the handed-in state.
  assignments.handedIn = data.lessons.filter((lesson) => assignmentOf(lesson)?.status === "completed").length;

  const lastActivityAt = latestStamp(
    ...data.activeStudents.map(studentStamp),
    ...data.archivedStudents.map(studentStamp),
    ...data.groups.map((group) => group.createdAt),
    ...data.plans.map((plan) => plan.createdAt),
    ...data.lessons.map(lessonStamp),
    ...data.groupLessons.map(lessonStamp),
  );

  return {
    tutorId: tutor.id,
    tutorName: tutor.name,
    status: statusFor(lastActivityAt, now),
    activeLearners: data.activeStudents.length,
    archivedLearners: data.archivedStudents.length,
    groups: data.groups.filter((group) => !group.archivedAt).length,
    archivedGroups: data.groups.filter((group) => Boolean(group.archivedAt)).length,
    upcomingLessons: upcomingFor(activePlans, now),
    assignments,
    plans: { active: activePlans.length, objectivesMet, objectivesTotal },
    lessonRecords: { individual: data.lessons.length, group: data.groupLessons.length },
    lastActivityAt,
  };
}

function groupByTutor<T extends { tutorId: string }>(items: T[]): Map<string, T[]> {
  const grouped = new Map<string, T[]>();
  for (const item of items) {
    const list = grouped.get(item.tutorId);
    if (list) list.push(item);
    else grouped.set(item.tutorId, [item]);
  }
  return grouped;
}

/**
 * One agency's aggregate oversight, behind F17-T02's read door.
 *
 * `now` is injectable so the freshness window and the seven-day plan window
 * can be held still in a test. Every list is read once and filtered to this
 * agency's tutors, so no other tenant's records are ever counted.
 */
export async function agencyOverview(
  session: Session,
  agencyId: string,
  now = Date.now(),
): Promise<AgencyOverviewResult> {
  const door = await agencyReadDoor(session, agencyId);
  if (!("ok" in door)) return door;

  const [allTutors, activeStudents, archivedStudents, allGroups, allPlans, individualLessons, groupLessons] = await Promise.all([
    listTutors(),
    listStudents(),
    listStudents(undefined, "archived"),
    listAllGroups(),
    listAllPlans(),
    listLessons(),
    listGroupLessons(),
  ]);

  const tutors = allTutors.filter((tutor) => tutor.agencyId === agencyId);
  const tutorIds = new Set(tutors.map((tutor) => tutor.id));
  const activeAgency = activeStudents.filter((student) => tutorIds.has(student.tutorId));
  const archivedAgency = archivedStudents.filter((student) => tutorIds.has(student.tutorId));
  const students = [...activeAgency, ...archivedAgency];
  const studentTutor = new Map(students.map((student) => [student.id, student.tutorId]));

  const individualByTutor = new Map<string, Lesson[]>();
  for (const lesson of individualLessons) {
    const tutorId = studentTutor.get(lesson.studentId);
    if (!tutorId) continue;
    const list = individualByTutor.get(tutorId);
    if (list) list.push(lesson);
    else individualByTutor.set(tutorId, [lesson]);
  }

  // A group lesson is filed under its first child; all its participants are
  // that tutor's children, so the first match names the owning tutor.
  const groupLessonsByTutor = new Map<string, Lesson[]>();
  for (const lesson of groupLessons) {
    const tutorId =
      studentTutor.get(lesson.studentId) ??
      (lesson.groupStudentIds ?? []).map((id) => studentTutor.get(id)).find(Boolean);
    if (!tutorId) continue;
    const list = groupLessonsByTutor.get(tutorId);
    if (list) list.push(lesson);
    else groupLessonsByTutor.set(tutorId, [lesson]);
  }

  const activeByTutor = groupByTutor(activeAgency);
  const archivedByTutor = groupByTutor(archivedAgency);
  const groupsByTutor = groupByTutor(allGroups.filter((group) => tutorIds.has(group.tutorId)));
  const plansByTutor = groupByTutor(allPlans.filter((plan) => tutorIds.has(plan.tutorId)));

  const rows = tutors
    .map((tutor) =>
      summarize(
        tutor,
        {
          activeStudents: activeByTutor.get(tutor.id) ?? [],
          archivedStudents: archivedByTutor.get(tutor.id) ?? [],
          groups: groupsByTutor.get(tutor.id) ?? [],
          plans: plansByTutor.get(tutor.id) ?? [],
          lessons: individualByTutor.get(tutor.id) ?? [],
          groupLessons: groupLessonsByTutor.get(tutor.id) ?? [],
        },
        now,
      ),
    )
    .sort((a, b) => a.tutorName.localeCompare(b.tutorName) || a.tutorId.localeCompare(b.tutorId));

  const handedIn = sum(rows.map((row) => row.assignments.handedIn));
  const upcomingValue = sum(rows.map((row) => row.upcomingLessons.value ?? 0));
  const undatedPlanned = sum(rows.map((row) => row.upcomingLessons.undatedPlanned));
  const assignmentTotals = emptyAssignments();
  assignmentTotals.handedIn = handedIn;

  const totals: AgencyTotals = {
    tutors: rows.length,
    activeLearners: sum(rows.map((row) => row.activeLearners)),
    archivedLearners: sum(rows.map((row) => row.archivedLearners)),
    groups: sum(rows.map((row) => row.groups)),
    archivedGroups: sum(rows.map((row) => row.archivedGroups)),
    upcomingLessons: {
      value: upcomingValue,
      available: true,
      partial: undatedPlanned > 0,
      note: undatedPlanned
        ? `only planned cards with a planned date are placed in the next ${OVERSIGHT_UPCOMING_DAYS} days; ${undatedPlanned} planned ${
            undatedPlanned === 1 ? "card has" : "cards have"
          } no date and ${undatedPlanned === 1 ? "is" : "are"} not counted`
        : `planned cards dated in the next ${OVERSIGHT_UPCOMING_DAYS} days`,
      undatedPlanned,
    },
    assignments: assignmentTotals,
    plans: {
      active: sum(rows.map((row) => row.plans.active)),
      objectivesMet: sum(rows.map((row) => row.plans.objectivesMet)),
      objectivesTotal: sum(rows.map((row) => row.plans.objectivesTotal)),
    },
    lessonRecords: {
      individual: sum(rows.map((row) => row.lessonRecords.individual)),
      group: sum(rows.map((row) => row.lessonRecords.group)),
    },
    lastActivityAt: latestStamp(...rows.map((row) => row.lastActivityAt)),
  };

  return {
    overview: {
      agency: {
        id: door.agency.id,
        name: door.agency.name,
        ...(door.agency.archivedAt ? { archivedAt: door.agency.archivedAt } : {}),
      },
      generatedAt: new Date(now).toISOString(),
      upcomingWindowDays: OVERSIGHT_UPCOMING_DAYS,
      totals,
      tutors: rows,
      unavailable: UNAVAILABLE.map((metric) => ({ ...metric })),
    },
  };
}
