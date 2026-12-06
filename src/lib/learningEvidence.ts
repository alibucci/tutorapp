import { KIND_ASSESSMENT, activityOf, assessmentOf, assistanceOf, isObservation } from "./evidence";
import { resultScore } from "./homework";
import { findSkill, withIds } from "./memory";
import type {
  AssessmentType,
  Assistance,
  EvidenceReliability,
  ExerciseKind,
  Lesson,
  Progression,
  SkillEvidence,
  SkillStatus,
  Student,
} from "./types";

/**
 * Every source of learning evidence, in one shape, with who it belongs to
 * (F02 LE-01, LE-06; F02-T04).
 *
 * The sources today:
 * - the tutor's observation of a lesson (skills.ts, after the tutor accepts);
 * - the tutor's correction on the student page (memoryPolicy.ts);
 * - homework and Smart Review games, marked on the server (homework results);
 * - plan coverage: what of the plan a lesson reached (planCheck.ts).
 * - live lesson checks a child answered and the tutor named them for (F05-T05,
 *   live.ts), kept on the skills as source "live".
 * Debrief extraction (F10) is not built yet; it comes in through this same
 * record when it is.
 *
 * One rule decides what may change a child's learning states (admit, below):
 * the evidence is that child's own, it is about performance, and it is
 * reliable. Everything else is still kept and shown - a group's coverage, an
 * unclear check, a missing observation - but it never moves a state. That is
 * the same rule the write path holds to (memoryPolicy.ts asks attributionOf
 * before it records anything), so what is stored and what is read agree.
 *
 * Pure: the caller hands in the learner, their lessons and the group lessons
 * they were in. Nothing is written here.
 */

/** Where a piece of evidence came from. */
export type EvidenceSource = "observation" | "correction" | "homework" | "review" | "coverage" | "live";

/**
 * Whose it is.
 * - individual: one child's own - their homework, their split lesson, the
 *   tutor's word about them;
 * - group: a whole group's - a group lesson's plan coverage, lines nobody
 *   could put a name to. Never copied onto any one child.
 */
export type Attribution = "individual" | "group";

/**
 * One piece of evidence, normalised. The original stays where it was stored
 * (the skill's evidence, the lesson's results, the plan check): this is a
 * reading of it, so changing the reading never rewrites the record.
 */
export type EvidenceRecord = {
  /** Stable and unique per activity (per activity and skill for a tutor's word): conclusions point here. */
  id: string;
  source: EvidenceSource;
  at: string;
  /** The lesson, homework or review it came from. */
  lessonId: string;
  /** Set when it came from a group lesson, or is that group lesson's own. */
  groupLessonId?: string;
  attribution: Attribution;
  /** Individual: the learner. Absent on group evidence. */
  studentId?: string;
  /** Group: the children in that lesson as it was recorded, never the group as it is now. */
  participants?: string[];
  /** The tracked skills it is about. One activity on three skills is one record with three ids. */
  skillIds: string[];
  /** performance: can show what a learner can do. coverage: only what was taught, never that it was learnt. */
  category: "performance" | "coverage";
  /** Only where it is known (LE-02). Coverage is "taught", or "planned" for a point not reached - never "demonstrated". */
  progression?: Progression;
  assessment?: AssessmentType;
  assistance?: Assistance;
  /** A game: first try, marked rounds only. */
  right?: number;
  total?: number;
  skipped?: number;
  kind?: ExerciseKind;
  /** Times the game was played; only the first counts. */
  attempts?: number;
  /** A tutor's word: the status they gave, per skill. */
  status?: SkillStatus;
  /** Coverage: the plan points, by what the check said. */
  points?: { done: string[]; partial: string[]; missed: string[]; unclear: string[] };
  reliability: EvidenceReliability;
  /** Whether this record may change this learner's states (admit). */
  movesState: boolean;
  /** Why it does or does not. */
  why: string;
};

// ---------------------------------------------------------------------------
// Attribution: the one rule
// ---------------------------------------------------------------------------

/**
 * Whose evidence a lesson is, for this learner.
 * - individual: the learner's own lesson or homework - a one-to-one lesson,
 *   or their own lesson split from a group after the tutor said who said what;
 * - group: a group lesson they were in, as recorded on that lesson;
 * - null: not theirs at all.
 */
export function attributionOf(lesson: Pick<Lesson, "studentId" | "kind" | "groupStudentIds">, studentId: string): Attribution | null {
  if (lesson.kind === "group") return (lesson.groupStudentIds ?? [lesson.studentId]).includes(studentId) ? "group" : null;
  return lesson.studentId === studentId ? "individual" : null;
}

/**
 * Whether a record may change this learner's learning states. The single
 * rule, used by every reader (and, through attributionOf, by the writer):
 * - group evidence never does - attending is not ability, and one child's
 *   answer is not another's;
 * - coverage never does - taught is not demonstrated;
 * - missing, conflicting or uncertain evidence never does - it waits for the tutor.
 */
export function admit(
  record: Pick<EvidenceRecord, "attribution" | "studentId" | "category" | "reliability">,
  studentId: string,
): { moves: boolean; why: string } {
  if (record.attribution !== "individual") return { moves: false, why: "group evidence: kept with the group, never one child's" };
  if (record.studentId !== studentId) return { moves: false, why: "another learner's evidence" };
  if (record.category === "coverage") return { moves: false, why: "coverage: taught, not shown to be learnt" };
  if (record.reliability !== "reliable") return { moves: false, why: `${record.reliability}: kept for the tutor, not counted` };
  return { moves: true, why: "the learner's own result" };
}

/**
 * What a plan check's verdict says about progression. Done or partly done is
 * taught; not reached is still only planned; unclear says nothing. There is
 * deliberately no path to "demonstrated" here.
 */
export function coverageProgression(verdict: "done" | "partial" | "missed" | "unclear"): Extract<Progression, "taught" | "planned"> | null {
  if (verdict === "done" || verdict === "partial") return "taught";
  if (verdict === "missed") return "planned";
  return null;
}

// ---------------------------------------------------------------------------
// The learner's evidence, every source, once each
// ---------------------------------------------------------------------------

const SOURCE_OF: Record<SkillEvidence["source"], EvidenceSource> = {
  lesson: "observation",
  tutor: "correction",
  homework: "homework",
  review: "review",
  live: "live",
};

/** The record id for one skill's evidence entry: a game is one activity, a tutor's word is per skill. */
export function recordIdOf(e: Pick<SkillEvidence, "at" | "source" | "lessonId" | "kind">, skillId: string): string {
  return isObservation(e) ? `${activityOf(e)}|${skillId}` : activityOf(e);
}

/** The id of the legacy reading evidence.ts makes for a skill from before evidence was kept. */
export const legacyRecordId = (skillId: string) => `lesson:legacy|${skillId}`;

const sameResult = (a: SkillEvidence, b: SkillEvidence) => a.right === b.right && a.total === b.total;

/**
 * The learner's evidence from every source, deduplicated:
 * - a game recorded on several skills is one record, not one per skill;
 * - a game is the homework's result and the skills' evidence at once: one
 *   record, with the attempts from the homework and the skills from both;
 * - a group lesson's coverage is one record, whichever child's lessons it
 *   is reached through;
 * - the same entry stored twice counts once.
 *
 * `lessons` are the learner's own (listLessons); `groupLessons` are the group
 * lessons their split lessons came from. Both are optional: with neither, the
 * skills' own evidence is still read.
 */
export function learnerEvidence(
  student: Pick<Student, "id" | "skills">,
  lessons: Lesson[] = [],
  groupLessons: Lesson[] = [],
): EvidenceRecord[] {
  const skills = withIds(student.skills ?? []);
  const out = new Map<string, EvidenceRecord>();
  const own = (lesson: Lesson | undefined) => (lesson ? attributionOf(lesson, student.id) : "individual");
  const byId = new Map([...lessons, ...groupLessons].map((l) => [l.id, l]));

  const put = (r: Omit<EvidenceRecord, "movesState" | "why">) => {
    const verdict = admit(r, student.id);
    out.set(r.id, { ...r, movesState: verdict.moves, why: verdict.why });
  };

  // 1. What the skills hold: tutor's words, corrections and games.
  for (const s of skills) {
    for (const e of s.evidence ?? []) {
      const id = recordIdOf(e, s.id!);
      const lesson = byId.get(e.lessonId);
      // A tutor's word is about the one child; so is a live answer, which is
      // only ever recorded for the child the tutor named (memoryPolicy.ts).
      const attribution = e.source === "tutor" || e.source === "live" ? "individual" : own(lesson);
      const prev = out.get(id);
      if (prev) {
        // The same game on another skill: one attempt, now about both. A
        // different result for the same game cannot both be true.
        const reliability: EvidenceReliability =
          prev.reliability === "reliable" && !sameResult(prev as SkillEvidence, e) ? "conflicting" : prev.reliability;
        put({ ...prev, skillIds: [...new Set([...prev.skillIds, s.id!])], reliability });
        continue;
      }
      const reliability: EvidenceReliability =
        e.reliability ?? (isObservation(e) ? (e.status ? "reliable" : "missing") : (e.total ?? 0) > 0 ? "reliable" : "missing");
      put({
        id,
        source: SOURCE_OF[e.source],
        at: e.at,
        lessonId: e.lessonId,
        ...(lesson?.groupId && { groupLessonId: lesson.groupId }),
        attribution: attribution ?? "group",
        ...(attribution === "individual" && { studentId: student.id }),
        skillIds: [s.id!],
        category: "performance",
        ...(e.progression && { progression: e.progression }),
        assessment: assessmentOf(e),
        assistance: assistanceOf(e),
        ...(e.right !== undefined && { right: e.right }),
        ...(e.total !== undefined && { total: e.total }),
        ...(e.skipped && { skipped: e.skipped }),
        ...(e.kind && { kind: e.kind }),
        ...(e.status && { status: e.status }),
        reliability,
      });
    }
    // A skill from before evidence was kept: the tutor's status, read once (as evidence.ts does).
    if (!(s.evidence ?? []).some((e) => e.source === "lesson") && s.lessonIds.length) {
      put({
        id: legacyRecordId(s.id!),
        source: "observation",
        at: s.lastSeen,
        lessonId: s.lessonIds.at(-1) ?? "",
        attribution: "individual",
        studentId: student.id,
        skillIds: [s.id!],
        category: "performance",
        progression: "taught",
        assessment: "observation",
        assistance: s.status === "solid" ? "independent" : "unknown",
        status: s.status,
        reliability: "reliable",
      });
    }
  }

  // 2. Every game played, from the homework itself: the ones no tracked
  //    skill holds are still results, and the attempts live here.
  for (const lesson of lessons) {
    const attribution = attributionOf(lesson, student.id);
    if (!attribution || !lesson.homework) continue;
    const source = lesson.review ? "review" : "homework";
    for (const r of lesson.homework.results ?? []) {
      if (r.kind === "kindness") continue; // every answer is kind: never a score
      // The first try, marked rounds only: the same reading every page uses.
      const first = resultScore(r, "first");
      const id = activityOf({ at: r.finishedAt, source, lessonId: lesson.id, kind: r.kind });
      // The game itself, by its place when the result names it (F15-T02).
      const exercise =
        r.index !== undefined ? lesson.homework.exercises?.[r.index] : lesson.homework.exercises?.find((x) => x.kind === r.kind);
      const named = (exercise?.skillIds ?? []).filter((sid) => skills.some((s) => s.id === sid));
      const prev = out.get(id);
      if (prev) {
        put({ ...prev, attempts: r.attempts ?? 1, skillIds: [...new Set([...prev.skillIds, ...named])] });
        continue;
      }
      const topic = findSkill(skills, r.topic);
      put({
        id,
        source,
        at: r.finishedAt,
        lessonId: lesson.id,
        attribution,
        ...(attribution === "individual" && { studentId: student.id }),
        skillIds: named.length ? named : topic ? [topic.id!] : [],
        category: "performance",
        assessment: KIND_ASSESSMENT[r.kind],
        assistance: "unknown",
        right: first.right,
        total: first.total,
        ...((r.rounds?.length ?? 0) > first.total && { skipped: (r.rounds?.length ?? 0) - first.total }),
        kind: r.kind,
        attempts: r.attempts ?? 1,
        reliability: first.total > 0 ? "reliable" : "missing",
      });
    }
  }

  // 3. Plan coverage: taught, never demonstrated. A group lesson's is the
  //    group's, one record however many of its children's lessons lead to it.
  const checked = new Map<string, Lesson>();
  for (const lesson of lessons) {
    if (lesson.kind === "group" && attributionOf(lesson, student.id)) checked.set(lesson.id, lesson);
    else if (lesson.groupId) {
      const g = byId.get(lesson.groupId);
      if (g && attributionOf(g, student.id)) checked.set(g.id, g);
    } else if (lesson.planCheck && attributionOf(lesson, student.id)) checked.set(lesson.id, lesson);
  }
  for (const lesson of checked.values()) {
    const check = lesson.planCheck;
    if (!check) continue;
    const attribution = attributionOf(lesson, student.id)!;
    const points = { done: check.done, partial: check.partial, missed: check.missed, unclear: check.unclear ?? [] };
    const about = [...points.done, ...points.partial]
      .map((p) => findSkill(skills, p)?.id)
      .filter((x): x is string => Boolean(x));
    put({
      id: `coverage:${lesson.id}`,
      source: "coverage",
      at: check.at,
      lessonId: lesson.id,
      ...(lesson.kind === "group" && { groupLessonId: lesson.id, participants: lesson.groupStudentIds ?? [lesson.studentId] }),
      attribution,
      ...(attribution === "individual" && { studentId: student.id }),
      skillIds: [...new Set(about)],
      category: "coverage",
      progression: points.done.length || points.partial.length ? "taught" : "planned",
      points,
      // The check itself is a fact; its unclear points are what wait for the tutor.
      reliability: "reliable",
    });
  }

  return [...out.values()].sort((a, b) => a.at.localeCompare(b.at) || a.id.localeCompare(b.id));
}

// ---------------------------------------------------------------------------
// Participation: engagement, never ability
// ---------------------------------------------------------------------------

/**
 * How the learner took part in each group lesson they were in, read only from
 * what those lessons recorded - who was in it then, and what their own split
 * lesson holds - never from the saved group as it is today, so leaving or
 * joining a group later rewrites none of it.
 *
 * - spoke: lines the tutor labelled as theirs;
 * - noted: no lines of their own, but the tutor wrote about them;
 * - no_record: nothing either way. It may mean absent, quiet or a recording
 *   gap; it is never read as a weakness, and their coverage is marked unsure.
 */
export type Participation = { groupLessonId: string; at: string; how: "spoke" | "noted" | "no_record" };

export function participationOf(studentId: string, lessons: Lesson[], groupLessons: Lesson[] = []): Participation[] {
  const groups = new Map([...lessons, ...groupLessons].filter((l) => l.kind === "group").map((l) => [l.id, l]));
  const out: Participation[] = [];
  for (const g of groups.values()) {
    if (attributionOf(g, studentId) !== "group") continue;
    const mine = lessons.find((l) => l.groupId === g.id && l.studentId === studentId);
    const spoke = mine ? mine.transcript.some((s) => s.speaker === "student") : (g.transcript ?? []).some((s) => s.who === studentId);
    const noted = mine ? mine.debrief.some((a) => a.text.trim()) : g.debrief.some((a) => a.promptId.endsWith(`:${studentId}`) && a.text.trim());
    out.push({ groupLessonId: g.id, at: g.startedAt ?? g.createdAt, how: spoke ? "spoke" : noted ? "noted" : "no_record" });
  }
  return out.sort((a, b) => a.at.localeCompare(b.at));
}
