import { activityOf, assessSkill, assessmentOf, classifiedMistakes, isObservation } from "./evidence";
import { memoryState, recurringMistakes, withIds } from "./memory";
import type {
  AssessmentType,
  LearningState,
  MemoryChange,
  MemoryChangeSource,
  MemoryState,
  MistakeType,
  Skill,
  SkillArea,
  SkillEvidence,
  SkillStatus,
  Student,
} from "./types";

/**
 * The learner's academic memory as F01 shows it to the tutor (F01 SI-05,
 * F01-T06). Nothing here works anything out on its own: the states and the
 * mistake types come from evidence.ts (F02's rules), review timing from
 * memory.ts. This file only arranges what is there, three things kept apart:
 *
 * - evidence: what happened, each piece with its source and date, as stored;
 * - interpretation: what the rules read from it now (state, why, mistakes);
 * - recommendation: what to do next (the practice line, the review date).
 *
 * plus the corrections: results taken out with their reason, and the
 * change log for the skill.
 *
 * Each consumer asks for its own slice rather than the whole history:
 * - lesson planner: planMemory.ts childMemory (anonymous, capped);
 * - before-lesson brief: brief.ts briefFacts;
 * - Smart Review: memory.ts pickForReview / whyPicked;
 * - homework: exercises.ts reads the skills not yet solid;
 * - the tutor's student page: memoryForTutor and skillMemory below.
 */

export type EvidenceView = {
  at: string;
  source: SkillEvidence["source"];
  /** "Lesson", "Homework · build", "Smart Review · choose", "Your correction". */
  label: string;
  /** What it recorded, in words: "3 of 4 right first go, 1 skipped", "Needs work". */
  result: string;
  assessment: AssessmentType;
  /** The tutor's or the model's reason, as stored. */
  note?: string;
  lessonId: string;
  /** Enough to point back at this one entry (memoryPolicy.ts EvidenceRef). */
  ref: { at: string; source: SkillEvidence["source"]; lessonId: string; kind?: SkillEvidence["kind"] };
  /** This activity was also recorded on other skills: one attempt, not several. */
  shared: boolean;
};

export type MistakeView = {
  at: string;
  lessonId: string;
  asked: string;
  answered: string;
  correct?: string;
  type: MistakeType;
  /** Whether a person said what it was, or the rules read it. */
  typedBy: "tutor" | "rules";
};

export type SkillMemory = {
  id: string;
  topic: string;
  area?: SkillArea;
  parent?: string;
  /** What happened, newest first. */
  evidence: EvidenceView[];
  mistakes: MistakeView[];
  /** What the rules read from it now. */
  interpretation: {
    state: LearningState;
    why: string;
    rulesVersion: number;
    shown: string[];
    retained: boolean;
    uncertain: boolean;
    /** Smart Review's view (memory.ts), kept for the timing it drives. */
    memory: MemoryState;
    /** The status the tutor last accepted or set. */
    status: SkillStatus;
  };
  /** What to do next. */
  recommendation: { note: string; practice?: string; reviewAt?: string; due: boolean };
  /** Results taken out, with why, newest first. */
  removed: { at: string; by: string; reason: string; what: string }[];
  /** This skill's entries in the change log, newest first. */
  changes: { at: string; source: MemoryChangeSource; summary: string; reason?: string }[];
};

const KIND_WORD: Partial<Record<NonNullable<SkillEvidence["kind"]>, string>> = {};

function labelOf(e: SkillEvidence): string {
  if (e.source === "tutor") return "Your correction";
  if (e.source === "lesson") return "Lesson";
  const where = e.source === "review" ? "Smart Review" : "Homework";
  return e.kind ? `${where} · ${KIND_WORD[e.kind] ?? e.kind}` : where;
}

const STATUS_WORD: Record<SkillStatus, string> = { struggling: "Needs work", improving: "Coming along", solid: "Solid" };

function resultOf(e: SkillEvidence): string {
  if (isObservation(e)) return e.status ? STATUS_WORD[e.status] : "noted";
  const parts = [`${e.right ?? 0} of ${e.total ?? 0} right first go`];
  if (e.skipped) parts.push(`${e.skipped} skipped`);
  return parts.join(", ");
}

/** One skill, laid out for the tutor. */
export function skillMemory(skill: Skill, log: MemoryChange[] = [], now = new Date().toISOString()): SkillMemory {
  const id = skill.id ?? withIds([skill])[0].id!;
  const a = assessSkill(skill, now);
  const evidence = [...(skill.evidence ?? [])]
    .sort((x, y) => y.at.localeCompare(x.at))
    .map((e) => ({
      at: e.at,
      source: e.source,
      label: labelOf(e),
      result: resultOf(e),
      assessment: assessmentOf(e),
      ...(e.note && { note: e.note }),
      lessonId: e.lessonId,
      ref: { at: e.at, source: e.source, lessonId: e.lessonId, ...(e.kind && { kind: e.kind }) },
      shared: Boolean(e.sharedWith?.length),
    }));
  const mistakes = classifiedMistakes(skill)
    .map((m) => ({
      at: m.at,
      lessonId: m.lessonId,
      asked: m.asked,
      answered: m.answered,
      ...(m.correct && { correct: m.correct }),
      type: m.type,
      typedBy: (skill.mistakes ?? []).find((x) => x.at === m.at && x.asked === m.asked && x.answered === m.answered)?.typedBy
        ? ("tutor" as const)
        : ("rules" as const),
    }))
    .reverse();
  const removed = [...(skill.removed ?? [])].reverse().map((r) => ({
    at: r.at,
    by: r.by,
    reason: r.reason,
    what: r.evidence ? `${labelOf(r.evidence)}: ${resultOf(r.evidence)} (${r.evidence.at.slice(0, 10)})` : "a result",
  }));
  const changes = log
    .filter((c) => c.skillIds?.includes(id))
    .reverse()
    .map((c) => ({ at: c.at, source: c.source, summary: c.summary, ...(c.reason && { reason: c.reason }) }));
  return {
    id,
    topic: skill.topic,
    ...(skill.area && { area: skill.area }),
    ...(skill.parent && { parent: skill.parent }),
    evidence,
    mistakes,
    interpretation: {
      state: a.state,
      why: a.why,
      rulesVersion: a.rulesVersion,
      shown: a.shown,
      retained: a.retained,
      uncertain: a.uncertain,
      memory: memoryState(skill, now),
      status: skill.status,
    },
    recommendation: {
      note: skill.note,
      ...(skill.practice && { practice: skill.practice }),
      ...(skill.reviewAt && { reviewAt: skill.reviewAt }),
      due: Boolean(skill.reviewAt && skill.reviewAt <= now),
    },
    removed,
    changes,
  };
}

// ---------------------------------------------------------------------------
// Progress and regression
// ---------------------------------------------------------------------------

/**
 * Only these three states have a direction. "Insufficient evidence" and
 * "introduced" say how much is known, not how well: moving out of them is
 * learning something new, not progress, and moving into them never happens.
 */
const RANK: Partial<Record<LearningState, number>> = { needs_practice: 0, developing: 1, demonstrated_strength: 2 };

/**
 * The skill as it stood at `since`: the same record with only the evidence
 * from before then, read by the same rules. Not a second engine - the very
 * same assessSkill, given less.
 */
function asOf(skill: Skill, since: string): Skill {
  return {
    ...skill,
    lastSeen: skill.lastSeen < since ? skill.lastSeen : since,
    evidence: (skill.evidence ?? []).filter((e) => e.at <= since),
    mistakes: (skill.mistakes ?? []).filter((m) => m.at <= since),
  };
}

export type Movement = { id: string; topic: string; from: LearningState; to: LearningState; direction: "up" | "down" };

/** Skills whose state moved since `since`, by the rules as they are now. */
export function movementSince(skills: Skill[], since: string, now = new Date().toISOString()): Movement[] {
  const out: Movement[] = [];
  for (const s of withIds(skills)) {
    if (s.firstSeen > since) continue;
    const from = assessSkill(asOf(s, since), since).state;
    const to = assessSkill(s, now).state;
    const a = RANK[from];
    const b = RANK[to];
    if (a === undefined || b === undefined || a === b) continue;
    out.push({ id: s.id!, topic: s.topic, from, to, direction: b > a ? "up" : "down" });
  }
  return out;
}

// ---------------------------------------------------------------------------
// The tutor's view
// ---------------------------------------------------------------------------

export type TutorMemory = {
  /** Shown consistently, unaided. */
  strengths: string[];
  /** Evidence shows difficulty. Never "no evidence": that is not a weakness. */
  needs: string[];
  /** Mistakes that keep coming back, with the right form, newest first. */
  recurring: { topic: string; answered: string; correct?: string }[];
  /** Moved since a month ago. */
  movement: Movement[];
  skills: SkillMemory[];
};

const MONTH = 30 * 86_400_000;

/** The whole memory for the tutor's student page. The tutor only: it carries mistakes and reasons. */
export function memoryForTutor(student: Pick<Student, "skills" | "memoryLog">, now = new Date().toISOString()): TutorMemory {
  const skills = withIds(student.skills);
  const views = skills.map((s) => skillMemory(s, student.memoryLog, now));
  const since = new Date(Date.parse(now) - MONTH).toISOString();
  return {
    strengths: views.filter((v) => v.interpretation.state === "demonstrated_strength").map((v) => v.topic),
    needs: views.filter((v) => v.interpretation.state === "needs_practice").map((v) => v.topic),
    recurring: skills
      .flatMap((s) => recurringMistakes(s).map((m) => ({ topic: s.topic, at: m.at, answered: m.answered, ...(m.correct && { correct: m.correct }) })))
      .sort((a, b) => b.at.localeCompare(a.at))
      .slice(0, 5)
      .map(({ at: _at, ...rest }) => rest),
    movement: movementSince(skills, since, now),
    skills: views,
  };
}

/** Whether two activities are the same one (for the page's "also on" hint). */
export const sameActivity = (a: SkillEvidence, b: SkillEvidence) => activityOf(a) === activityOf(b);
