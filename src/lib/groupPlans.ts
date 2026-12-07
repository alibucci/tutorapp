import type { Session } from "./auth";
import { placeOf, pitchOf } from "./differentiation";
import {
  groupHistory,
  memberAt,
  membershipAfter,
  membershipOf,
  tookPart,
  type GroupHistoryEntry,
  type Membership,
} from "./groupContext";
import { learnerEvidence, participationOf, type EvidenceRecord, type Participation } from "./learningEvidence";
import { withIds } from "./memory";
import { cardObjectives, teachingOrder } from "./planObjectives";
import type {
  EnglishLevel,
  Lesson,
  LessonPlan,
  LevelPlace,
  PlanCardStatus,
  PlanGoal,
  PlanMilestone,
  PlanObjective,
  Student,
  StudentGroup,
} from "./types";

/**
 * A group's learning plan (F08-T05), over the plan engine F08-T02/T03/T04
 * already built. A group plan is an ordinary LessonPlan with `groupId`
 * instead of `studentId`, so the same goals, milestones, objectives and
 * evidence rules apply. This file adds, pure and store-free:
 *
 * - one shared roadmap for the group (planObjectives.ts's teaching order);
 * - each child's state and support/challenge/check/homework recommendation,
 *   from that child's own evidence only (learningEvidence.ts), with F03 and
 *   F11 named as the places to act;
 * - membership over time (groupContext.ts): a new member inherits the
 *   roadmap, not the group's past; a member who left or was archived keeps
 *   their history and stays on the roster;
 * - the privacy door: only the group's own tutor (or the admin) reads it.
 *
 * Group evidence never moves a child's state, coverage is never mastery, and
 * an absence or an unlabelled group line is "nothing recorded", never a
 * weakness or an achievement.
 */

// ---------------------------------------------------------------------------
// The one shared roadmap
// ---------------------------------------------------------------------------

export type RoadmapCard = {
  cardId: string;
  topic: string;
  status: PlanCardStatus;
  /** Only live objectives remain named here. */
  objectiveIds: string[];
  /** Those objectives' texts, for a view that does not join again. */
  objectives: string[];
};

/**
 * What the group works towards together. One of these per group plan: every
 * child in the view reads this same roadmap - nothing here is per child.
 */
export type GroupRoadmap = {
  groupId: string;
  planId: string;
  /** The group's own words for what it works towards, if the tutor wrote any. */
  sharedObjectives?: string;
  goals: PlanGoal[];
  milestones: PlanMilestone[];
  /** The live objectives, prerequisites first (planObjectives.ts). */
  objectives: PlanObjective[];
  /** The live board, in order; a card moved away is history. */
  sequence: RoadmapCard[];
};

const live = <T extends { retiredAt?: string }>(rows: T[] | undefined): T[] => (rows ?? []).filter((r) => !r.retiredAt);

/**
 * The group's shared roadmap: its plan's live structure in teaching order,
 * plus the cards that are still on the board. Null when the plan is not this
 * group's - one group's plan is never read as another's.
 */
export function sharedRoadmap(
  group: Pick<StudentGroup, "id" | "objectives">,
  plan: Pick<LessonPlan, "id" | "groupId" | "goals" | "milestones" | "objectives" | "cards">,
): GroupRoadmap | null {
  if (plan.groupId !== group.id) return null;
  const milestones = live(plan.milestones);
  const planObjectives = live(plan.objectives);
  const objectives = teachingOrder({ milestones, objectives: planObjectives });
  const liveIds = new Set(objectives.map((o) => o.id));
  const sequence = plan.cards
    .filter((c) => c.status !== "moved")
    .map((card) => ({
      cardId: card.id,
      topic: card.topic,
      status: card.status,
      objectiveIds: (card.objectiveIds ?? []).filter((id) => liveIds.has(id)),
      objectives: cardObjectives(card, { objectives: planObjectives }).map((o) => o.text),
    }));
  const shared = group.objectives?.trim();
  return {
    groupId: group.id,
    planId: plan.id,
    ...(shared && { sharedObjectives: shared }),
    goals: live(plan.goals),
    milestones,
    objectives,
    sequence,
  };
}

// ---------------------------------------------------------------------------
// Each child's own state and recommendation
// ---------------------------------------------------------------------------

export const RECOMMENDATION_KINDS = ["support", "challenge", "check", "homework"] as const;
export type RecommendationKind = (typeof RECOMMENDATION_KINDS)[number];

/**
 * One thing to do for one child, from that child's own evidence. It names no
 * other child and carries only that child's records as its refs.
 */
export type GroupRecommendation = {
  studentId: string;
  kind: RecommendationKind;
  /** The child's own topic, when the recommendation is about one. */
  topic?: string;
  /** Why, in plain words, with the counts it was read from - never a percentage. */
  why: string;
  /** What the tutor does, and where the existing feature already does it. */
  action: string;
  /** That child's own evidence records behind it. Empty when it is level or absence alone. */
  refs: string[];
};

const ACTION: Record<RecommendationKind, string> = {
  support:
    "Inside the shared lesson, scaffold this child's part (F03 differentiation): a sentence frame, a model first, or the easier version of the same task.",
  challenge:
    "Inside the shared lesson, give this child the extension or harder version of the same task. The shared core is not lowered for them.",
  check:
    "Plan an early check of what this child can do before treating anything as known. Attendance and group work do not show it.",
  homework:
    "Set individual practice on this topic (F11), built from this child's own record - not a repeat of the group lesson.",
};

/** Where a member was not recorded in a group lesson that happened while they were in it. */
export type GroupAbsence = { groupLessonId: string; at: string };

export type ChildEvidence = {
  student: Pick<Student, "id" | "profile" | "skills">;
  /** This child's records, individual and group, as learningEvidence.ts reads them. */
  evidence: EvidenceRecord[];
  participation?: Participation[];
  absences?: GroupAbsence[];
  /** The level the shared sequence is pitched at, so place can be read (F03). */
  pitch?: EnglishLevel;
};

const ratioOf = (r: EvidenceRecord): number | undefined =>
  typeof r.right === "number" && r.total ? r.right / r.total : undefined;

/** "Still learning", or a result most of which was not right first time. */
const isWeak = (r: EvidenceRecord): boolean => r.status === "struggling" || (ratioOf(r) ?? 1) < 0.5;

/** "Retained", or nearly everything right first time. */
const isStrong = (r: EvidenceRecord): boolean => r.status === "solid" || (ratioOf(r) ?? 0) >= 0.8;

function resultWords(r: EvidenceRecord): string {
  if (r.status) return `the tutor marked it ${r.status}`;
  if (typeof r.right === "number" && r.total) return `${r.right} of ${r.total} right first time`;
  return "their own record";
}

const sentence = (text: string) => `${text.charAt(0).toUpperCase()}${text.slice(1)}`;

function topicsOf(student: Pick<Student, "skills">): Map<string, string> {
  return new Map(withIds(student.skills ?? []).map((s) => [s.id!, s.topic]));
}

function topicOf(r: EvidenceRecord, topics: Map<string, string>): string | undefined {
  for (const id of r.skillIds) {
    const topic = topics.get(id);
    if (topic?.trim()) return topic.trim();
  }
  return undefined;
}

const weakest = (records: EvidenceRecord[]): EvidenceRecord =>
  [...records].sort((a, b) => (ratioOf(a) ?? 0) - (ratioOf(b) ?? 0) || a.id.localeCompare(b.id))[0];

const ORDER: Record<RecommendationKind, number> = { support: 0, challenge: 1, check: 2, homework: 3 };

function checkWhy(input: { own: EvidenceRecord[]; unsettled: EvidenceRecord[]; participation: Participation[]; absences: GroupAbsence[] }): string {
  const notRecorded = input.participation.filter((p) => p.how === "no_record").length;
  if (!input.own.length && input.absences.length) {
    return `Not recorded in ${input.absences.length} group lesson${input.absences.length === 1 ? "" : "s"} that happened while they were in the group, and nothing of their own is recorded. An absence says nothing about what they can or cannot do.`;
  }
  if (notRecorded) {
    return `In ${notRecorded} group lesson${notRecorded === 1 ? "" : "s"} as recorded, nothing was labelled as theirs. The group's shared work is not this child's, so nothing here says what they can do.`;
  }
  if (input.unsettled.length) {
    return `Their own evidence is ${input.unsettled.map((r) => r.reliability).filter((v, i, a) => a.indexOf(v) === i).join(", ")}: kept for the tutor, not counted either way.`;
  }
  if (!input.own.length) {
    return "Nothing of this child's own is recorded yet. Only the group's shared work exists, and that is not theirs. Plan a check.";
  }
  return "Their own evidence is neither clearly weak nor clearly strong. Check before deciding which way to go.";
}

/**
 * A child's recommendations, from that child's own evidence only. The
 * priority is in one place: no reliable evidence -> check; weak -> support
 * and homework; solid -> challenge; otherwise place against the shared pitch
 * (below -> support, above -> challenge, at/unknown -> check). Homework is
 * F11's individual practice, raised only for a weak topic. The child's own
 * evidence outranks their level, so a below-level child doing well is
 * stretched rather than held back.
 */
export function recommendationsFor(input: ChildEvidence): GroupRecommendation[] {
  const id = input.student.id;
  const place = placeOf(input.student.profile?.level, input.pitch);
  const own = input.evidence.filter((r) => r.attribution === "individual" && r.studentId === id);
  // The F02/F08 rule, not a second one: only these may move a state.
  const moving = own.filter((r) => r.movesState);
  const weak = moving.filter(isWeak);
  const strong = moving.filter(isStrong);
  const unsettled = own.filter((r) => r.reliability !== "reliable");
  const participation = input.participation ?? [];
  const absences = input.absences ?? [];
  const topics = topicsOf(input.student);
  const out: GroupRecommendation[] = [];

  if (!moving.length) {
    out.push({
      studentId: id,
      kind: "check",
      why: checkWhy({ own, unsettled, participation, absences }),
      action: ACTION.check,
      refs: unsettled.map((r) => r.id),
    });
  } else if (weak.length) {
    const first = weakest(weak);
    const topic = topicOf(first, topics);
    out.push({
      studentId: id,
      kind: "support",
      ...(topic && { topic }),
      why: `${sentence(resultWords(first))}${topic ? ` on "${topic}"` : ""}. That is this child's own record, so the shared lesson needs support for them here.`,
      action: ACTION.support,
      refs: weak.map((r) => r.id),
    });
  } else if (strong.length) {
    const newest = [...strong].sort((a, b) => b.at.localeCompare(a.at))[0];
    const topic = topicOf(newest, topics);
    out.push({
      studentId: id,
      kind: "challenge",
      ...(topic && { topic }),
      why: `${sentence(resultWords(newest))}${topic ? ` on "${topic}"` : ""}. This child is ready for more than the shared core in this lesson.`,
      action: ACTION.challenge,
      refs: strong.map((r) => r.id),
    });
  } else if (place === "below") {
    out.push({
      studentId: id,
      kind: "support",
      why: `Their level is below the level the shared sequence is pitched at, and their own evidence is not yet clear enough to say more.`,
      action: ACTION.support,
      refs: [],
    });
  } else if (place === "above") {
    out.push({
      studentId: id,
      kind: "challenge",
      why: `Their level is above the level the shared sequence is pitched at, and their own evidence is not yet clear enough to say more.`,
      action: ACTION.challenge,
      refs: [],
    });
  } else {
    out.push({
      studentId: id,
      kind: "check",
      why: checkWhy({ own, unsettled, participation, absences }),
      action: ACTION.check,
      refs: unsettled.map((r) => r.id),
    });
  }

  // F11's individual practice starts from a weak topic, never from a group one.
  if (weak.length) {
    const first = weakest(weak);
    const topic = topicOf(first, topics);
    out.push({
      studentId: id,
      kind: "homework",
      ...(topic && { topic }),
      why: `${sentence(resultWords(first))}${topic ? ` on "${topic}"` : ""}. Practice at home is the work here, not another run through the group lesson.`,
      action: ACTION.homework,
      refs: weak.map((r) => r.id),
    });
  }

  // Unreliable records stay visible as a question, never as a result.
  if (unsettled.length && !out.some((r) => r.kind === "check")) {
    out.push({
      studentId: id,
      kind: "check",
      why: `${unsettled.length} of their own record${unsettled.length === 1 ? " is" : "s are"} not reliable enough to count. Keep the question open rather than reading it as progress.`,
      action: ACTION.check,
      refs: unsettled.map((r) => r.id),
    });
  }

  return out.sort((a, b) => ORDER[a.kind] - ORDER[b.kind] || (a.topic ?? "").localeCompare(b.topic ?? ""));
}

// ---------------------------------------------------------------------------
// Membership over time
// ---------------------------------------------------------------------------

export type RosterEntry = {
  studentId: string;
  from: string;
  to?: string;
  /** In the group now. A closed span of a child who is still a member is not. */
  present: boolean;
  /** The child's own record is archived. They stay on the roster and in history. */
  archived: boolean;
};

/**
 * Everyone who has been in the group, oldest first, including children who
 * left or were archived. They are never silently dropped: the roster keeps
 * their span, and `present` says who is in it now.
 */
export function groupRoster(
  group: Pick<StudentGroup, "studentIds" | "membership" | "createdAt">,
  students: Pick<Student, "id" | "archivedAt">[] = [],
): RosterEntry[] {
  const archived = new Set(students.filter((s) => s.archivedAt).map((s) => s.id));
  const entries = membershipOf(group).map((m) => ({ ...m }));
  for (const studentId of group.studentIds) {
    if (!entries.some((e) => e.studentId === studentId && !e.to)) entries.push({ studentId, from: group.createdAt });
  }
  return entries
    .map((m) => ({
      studentId: m.studentId,
      from: m.from,
      ...(m.to && { to: m.to }),
      present: Boolean(!m.to && group.studentIds.includes(m.studentId)),
      archived: archived.has(m.studentId),
    }))
    .sort((a, b) => a.from.localeCompare(b.from) || a.studentId.localeCompare(b.studentId));
}

export type MembershipChange = {
  membership: Membership;
  joined: string[];
  left: string[];
  roster: RosterEntry[];
};

/**
 * The group after its members change. groupContext.ts closes who left and
 * opens who joined; this adds what the tutor needs to see:
 * - a new member inherits the shared roadmap (it is the group's, not theirs)
 *   and none of the group's history (a lesson's own participants decide who
 *   was there - groupContext.ts's `tookPart`);
 * - a member who left keeps every lesson they took part in, on their own
 *   record, and stays on the roster with a closed span.
 */
export function reconcileMembership(
  group: Pick<StudentGroup, "studentIds" | "membership" | "createdAt">,
  next: string[],
  students: Pick<Student, "id" | "archivedAt">[] = [],
  now = new Date().toISOString(),
): MembershipChange {
  const was = membershipOf(group);
  const wasOpen = new Set([...group.studentIds, ...was.filter((m) => !m.to).map((m) => m.studentId)]);
  const membership = membershipAfter(group, next, now);
  const joined = next.filter((id) => !wasOpen.has(id));
  const left = [...wasOpen].filter((id) => !next.includes(id));
  return {
    membership,
    joined,
    left,
    roster: groupRoster({ studentIds: next, membership, createdAt: group.createdAt }, students),
  };
}

/**
 * The group lessons one child actually took part in, and what those lessons
 * covered - read from the lesson's own participant list, never from the
 * group's members today. A new member has none of the lessons taught before
 * they joined; a member who left keeps all of theirs.
 */
export function childGroupHistory(
  group: Pick<StudentGroup, "id">,
  groupLessons: Lesson[],
  ownLessons: Lesson[],
  studentId: string,
): GroupHistoryEntry[] {
  const theirs = groupLessons.filter((l) => l.kind === "group" && l.studentGroupId === group.id && tookPart(l, studentId));
  return groupHistory(group, theirs, ownLessons.filter((l) => l.studentId === studentId));
}

// ---------------------------------------------------------------------------
// The whole view, and its privacy door
// ---------------------------------------------------------------------------

export type ChildPlanState = {
  studentId: string;
  /** In the group now (a left or archived child is kept for history, not current work). */
  present: boolean;
  archived: boolean;
  joinedAt?: string;
  leftAt?: string;
  level?: EnglishLevel;
  /** Against the shared pitch, from F03's placeOf. */
  place: LevelPlace;
  recommendations: GroupRecommendation[];
  /** Only this child's own records. */
  evidence: EvidenceRecord[];
  /** Group records they were part of, kept apart and never counted for them. */
  groupEvidence: EvidenceRecord[];
  participation: Participation[];
  /** Group lessons that happened while they were a member but are not recorded as theirs. */
  absences: GroupAbsence[];
  /** The group lessons they actually took part in. */
  groupHistory: GroupHistoryEntry[];
};

export type GroupPlanView = {
  groupId: string;
  /** One roadmap for the group; every child reads this same object's data. */
  roadmap: GroupRoadmap;
  /** The level the shared sequence is pitched at, and how it was chosen (F03). */
  pitch: ReturnType<typeof pitchOf>;
  children: ChildPlanState[];
  /** The group's own evidence, deduplicated: never attributed to one child. */
  groupEvidence: EvidenceRecord[];
};

export type GroupPlanInput = {
  group: Pick<
    StudentGroup,
    "id" | "tutorId" | "name" | "studentIds" | "membership" | "createdAt" | "objectives" | "archivedAt"
  >;
  plan: Pick<LessonPlan, "id" | "groupId" | "goals" | "milestones" | "objectives" | "cards">;
  /** The children to read: current members and any past ones whose history is wanted. */
  students: Pick<Student, "id" | "tutorId" | "profile" | "skills" | "archivedAt">[];
  /** Lessons the caller loaded; group lessons are matched by this group. */
  lessons?: Lesson[];
};

/**
 * One group's plan as it reads: the shared roadmap, the pitch, and each
 * child's own state. Pure: the caller loads the records and this reads them.
 *
 * The children kept are only the group's own (roster members whose tutor
 * owns the group); a child handed in from another group or another tutor is
 * dropped rather than leaking into this view. Null when the plan is not this
 * group's.
 *
 * An archived group is still readable: archiving stops new lessons, it does
 * not erase what the group did. A left or archived child stays
 * in the view with `present: false`, so their history is not silently lost.
 */
export function groupPlanView(input: GroupPlanInput): GroupPlanView | null {
  const { group, plan } = input;
  const roadmap = sharedRoadmap(group, plan);
  if (!roadmap) return null;
  const lessons = input.lessons ?? [];
  const groupLessons = lessons.filter((l) => l.kind === "group" && l.studentGroupId === group.id);
  const ownGroupLessonIds = new Set(groupLessons.map((l) => l.id));
  const roster = groupRoster(group, input.students);
  const known = new Set(roster.map((r) => r.studentId));
  const order = new Map(roster.map((r, i) => [r.studentId, i]));
  const members = input.students
    .filter((s) => s.tutorId === group.tutorId && known.has(s.id))
    .sort((a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0) || a.id.localeCompare(b.id));

  const present = members.filter((s) => roster.some((r) => r.studentId === s.id && r.present));
  const pitch = pitchOf(present.map((s) => s.profile?.level));

  const groupById = new Map<string, EvidenceRecord>();
  const children = members.map((student): ChildPlanState => {
    const entry = roster.find((r) => r.studentId === student.id);
    // This child's own lessons: one-to-one, and splits from this group only.
    // A split from another group is not this group's, and stays out.
    const own = lessons.filter(
      (l) =>
        l.studentId === student.id &&
        (l.kind !== "group" || l.studentGroupId === group.id) &&
        (!l.groupId || ownGroupLessonIds.has(l.groupId)),
    );
    const absences = groupLessons
      .filter((l) => memberAt(group, student.id, l.startedAt ?? l.createdAt) && !tookPart(l, student.id))
      .map((l) => ({ groupLessonId: l.id, at: l.startedAt ?? l.createdAt }));
    const participation = participationOf(student.id, own, groupLessons);
    const records = learnerEvidence(student, own, groupLessons);
    const individual = records.filter((r) => r.attribution === "individual");
    const fromGroup = records.filter((r) => r.attribution === "group");
    for (const r of fromGroup) groupById.set(r.id, r);
    return {
      studentId: student.id,
      present: Boolean(entry?.present),
      archived: Boolean(student.archivedAt),
      ...(entry?.from && { joinedAt: entry.from }),
      ...(entry?.to && { leftAt: entry.to }),
      ...(student.profile?.level && { level: student.profile.level }),
      place: placeOf(student.profile?.level, pitch.level),
      recommendations: recommendationsFor({ student, evidence: records, participation, absences, pitch: pitch.level }),
      evidence: individual,
      groupEvidence: fromGroup,
      participation,
      absences,
      groupHistory: childGroupHistory(group, groupLessons, own, student.id),
    };
  });

  return {
    groupId: group.id,
    roadmap,
    pitch,
    children,
    groupEvidence: [...groupById.values()].sort((a, b) => a.at.localeCompare(b.at) || a.id.localeCompare(b.id)),
  };
}

export type GroupReader = Pick<Session, "id" | "role">;

/**
 * Who may read a group: its own tutor, or the admin - the same door
 * access.ts's groupFor uses. Another tutor's group is invisible, archived or
 * not; an archived group (archivedAt set) stays readable to its own tutor.
 */
export function canReadGroup(reader: GroupReader, group: Pick<StudentGroup, "tutorId">): boolean {
  return reader.role === "admin" || group.tutorId === reader.id;
}

export function readableGroups<T extends Pick<StudentGroup, "tutorId">>(reader: GroupReader, groups: T[]): T[] {
  return groups.filter((g) => canReadGroup(reader, g));
}

/** The view, through the privacy door. Null is the only answer for someone else's group. */
export function groupPlanViewFor(reader: GroupReader, input: GroupPlanInput): GroupPlanView | null {
  if (!canReadGroup(reader, input.group)) return null;
  return groupPlanView(input);
}
