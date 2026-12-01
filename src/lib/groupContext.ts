import { GOALS, LEVELS } from "./profile";
import type { Learner } from "./learnerContext";
import { describeMemory } from "./planMemory";
import type { Lesson, StudentGroup } from "./types";

/**
 * A saved group's own context, kept apart from its children's (F01 SI-10,
 * F01-T09).
 *
 * The group has:
 * - shared objectives, typed by the tutor (StudentGroup.objectives);
 * - a history: the group lessons taught to it and what they covered, read
 *   from those lessons (Lesson.studentGroupId) - never copied onto a child;
 * - its membership over time, so a change of members never rewrites the past.
 *
 * Each child keeps their own profile, evidence and memory, on their own
 * record. Nothing here writes to a child. In particular:
 * - what a group lesson holds that nobody was labelled as saying ("unknown"
 *   lines) stays on the group lesson; only a child's own lines, and the
 *   tutor's around them, reach that child's lesson (groupLesson.ts);
 * - a child who leaves keeps everything on their record; a child who joins
 *   gets none of the group's past - who took part in a lesson is that
 *   lesson's own list (`groupStudentIds`), never today's members.
 *
 * Pure, so the tests run it as it is; groups.ts loads the records.
 */

export type Membership = NonNullable<StudentGroup["membership"]>;

/** The group's membership over time. An older group without one: its members, there from the start. */
export function membershipOf(group: Pick<StudentGroup, "studentIds" | "membership" | "createdAt">): Membership {
  return group.membership ?? group.studentIds.map((studentId) => ({ studentId, from: group.createdAt }));
}

/**
 * The membership after the members change: who left is closed with today's
 * date, who joined opens from today. Nobody's past entry is moved or dropped.
 */
export function membershipAfter(
  group: Pick<StudentGroup, "studentIds" | "membership" | "createdAt">,
  next: string[],
  now = new Date().toISOString(),
): Membership {
  const was = membershipOf(group);
  const open = (id: string) => was.some((m) => m.studentId === id && !m.to);
  const out = was.map((m) => (!m.to && !next.includes(m.studentId) ? { ...m, to: now } : m));
  for (const id of next) if (!open(id)) out.push({ studentId: id, from: now });
  return out;
}

/** A learner deleted for good leaves no trace in the group's history either. */
export function membershipWithout(group: Pick<StudentGroup, "studentIds" | "membership" | "createdAt">, studentId: string): Membership {
  return membershipOf(group).filter((m) => m.studentId !== studentId);
}

/** Was this child in the group at that moment? */
export function memberAt(group: Pick<StudentGroup, "studentIds" | "membership" | "createdAt">, studentId: string, at: string): boolean {
  return membershipOf(group).some((m) => m.studentId === studentId && m.from <= at && (!m.to || at < m.to));
}

/** Who took part in a group lesson: that lesson's own list, never the group's members today. */
export function tookPart(lesson: Pick<Lesson, "groupStudentIds">, studentId: string): boolean {
  return (lesson.groupStudentIds ?? []).includes(studentId);
}

// ---------------------------------------------------------------------------
// The group's history
// ---------------------------------------------------------------------------

export type GroupHistoryEntry = {
  lessonId: string;
  at: string;
  title: string;
  /** How many children took part. Who they were is on the lesson, for the tutor. */
  children: number;
  /** What was taught - taught, never "learnt": that is each child's own evidence. */
  covered: string[];
};

/**
 * The lessons taught to this group, oldest first, with what each covered:
 * the plan check's "done" points, and the topics the children's own lessons
 * (split from it) say were covered. Topics only - no child's results,
 * mistakes or words.
 */
export function groupHistory(
  group: Pick<StudentGroup, "id">,
  groupLessons: Lesson[],
  childLessons: Pick<Lesson, "groupId" | "summary">[],
): GroupHistoryEntry[] {
  return groupLessons
    .filter((l) => l.kind === "group" && l.studentGroupId === group.id)
    .map((l) => {
      const fromChildren = childLessons.filter((c) => c.groupId === l.id).flatMap((c) => c.summary?.covered ?? []);
      const covered = [...new Set([...(l.planCheck?.done ?? []), ...fromChildren].map((t) => t.trim()).filter(Boolean))];
      return { lessonId: l.id, at: l.startedAt ?? l.createdAt, title: l.title, children: (l.groupStudentIds ?? []).length, covered };
    })
    .sort((a, b) => a.at.localeCompare(b.at));
}

// ---------------------------------------------------------------------------
// What the planner is told
// ---------------------------------------------------------------------------

/**
 * The group as the planner sees it: what the group shares, and each child's
 * own needs, side by side. Never a name, and never one merged learner: a
 * child's weak point stays that child's line, and the group's history holds
 * no child's results.
 */
export type GroupPlannerContext = {
  objectives?: string;
  /** Topics already taught to this group, newest last. */
  covered: string[];
  /** One per child, in a fixed order, labelled without names. */
  children: { label: string; learner: Learner }[];
};

const COVERED_MAX = 30;

export function groupPlannerContext(
  group: Pick<StudentGroup, "objectives">,
  learners: Learner[],
  history: GroupHistoryEntry[] = [],
): GroupPlannerContext {
  const covered = [...new Set(history.flatMap((h) => h.covered))].slice(-COVERED_MAX);
  return {
    ...(group.objectives?.trim() && { objectives: group.objectives.trim() }),
    covered,
    children: learners.map((learner, i) => ({ label: `Child ${String.fromCharCode(65 + i)}`, learner })),
  };
}

function childLines(label: string, l: Learner): string {
  const level = LEVELS.find((x) => x.id === l.level)?.label;
  const goal = GOALS.find((x) => x.id === l.goal)?.label;
  const head = [
    l.age ? `age ${l.age}` : "age not given",
    level ? `level ${level}` : "level not given",
    goal ? `goal ${goal}` : "",
    l.shortTasks ? "needs short tasks" : "",
  ].filter(Boolean);
  const lines = [`${label}: ${head.join(", ")}.`];
  if (l.interests.trim()) lines.push(`  Into: ${l.interests.trim()}`);
  if (l.preferences?.trim()) lines.push(`  Their programme:\n${l.preferences.trim().replace(/^/gm, "    ")}`);
  const memory = describeMemory([l.memory]);
  if (memory) lines.push(memory.replace(/^/gm, "  "));
  return lines.join("\n");
}

/** The context as a block for the planner's prompt. */
export function describeGroupContext(ctx: GroupPlannerContext): string {
  const lines = [`A group of ${ctx.children.length} children, taught together.`];
  lines.push(
    ctx.objectives
      ? `What the group works towards together (the tutor's words): ${ctx.objectives}`
      : "No shared objectives written for this group.",
  );
  if (ctx.covered.length) lines.push(`Already taught to this group: ${ctx.covered.join("; ")}`);
  lines.push(
    "Each child's own needs follow, one child at a time. Use them for differentiated support inside the shared lesson. A need of one child is that child's only: never treat it as the whole group's, and never merge the children into one learner.",
    ...ctx.children.map((c) => childLines(c.label, c.learner)),
  );
  return lines.join("\n");
}
