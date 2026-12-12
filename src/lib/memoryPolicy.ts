import { z } from "zod";
import type { Session } from "./auth";
import { KIND_ASSESSMENT, activityOf } from "./evidence";
import { attributionOf } from "./learningEvidence";
import { EVIDENCE_KEPT, findSkill, mergeSkills, recordCorrection, recordGame, sortSkills, withIds, type Practice } from "./memory";
import { applySkillChanges } from "./skills";
import { stampProfile } from "./profile";
import { SUGGESTION_LABEL, onProfile, profileAfterAccept, staleReason } from "./suggestions";
import {
  ALL_EXERCISE_KINDS,
  SKILL_AREAS,
  type Assistance,
  type ExerciseKind,
  type Lesson,
  type MemoryChange,
  type MemoryChangeSource,
  type MistakeType,
  type Skill,
  type SkillChange,
  type SkillEvidence,
  type SkillStatus,
  type Student,
  type StudentProfile,
} from "./types";

/**
 * Who may change a learner's memory and profile, and how each change is
 * recorded (F01 SI-08, F01-T07). One module, on the server: every route that
 * writes skills, evidence, the profile or the schedule asks here first, so a
 * page that skips a button, or a model that writes "the tutor approved this",
 * still cannot make a protected change.
 *
 * Two kinds of change:
 * - automatic: facts the app itself observed about one learner - a homework
 *   or Smart Review game marked on the server, or a live lesson check marked
 *   on the server and answered by the child the tutor named (F05-T05). These need no approval: asking
 *   the tutor to confirm every result would be the routine burden SI-08 rules
 *   out. The five learning states (evidence.ts) are never stored at all; they
 *   are worked out from the evidence each time, so they follow automatically.
 * - tutor: anything that is an interpretation or a lasting decision - a
 *   lesson's skill changes (the model proposes, the tutor accepts), a
 *   corrected status, a mistake called a slip, a result taken out, a merge,
 *   the profile (level, goals, programme), the schedule, a major plan change.
 *
 * Authority comes from the signed-in session only (tutorActor), never from a
 * request body or a model's text. A model is never an actor: what it says is
 * a suggestion until a tutor accepts it, and an actor marked "inference" -
 * something the app worked out while a tutor happened to be signed in - is
 * refused for every protected write.
 *
 * Every change that goes through is written to the student's change log
 * (Student.memoryLog) under the same lock as the change itself, with where it
 * came from, who, when, and the values before and after. Corrections never
 * delete a result: they move it aside with the reason (Skill.removed), or add
 * the tutor's newer word on top (memory.ts recordCorrection).
 */

// ---------------------------------------------------------------------------
// The policy
// ---------------------------------------------------------------------------

export const WRITE_POLICY = {
  /** A homework or Smart Review game, first play, marked on the server, one learner. */
  practice_result: "automatic",
  /**
   * A live lesson's check, marked on the server, answered by the one child the
   * tutor named while it happened (F05 LI-06). The class's answers, or nobody
   * named, never come here. Recorded again whenever the tutor corrects the
   * answers it is made from (live.ts), so a struck-out answer stops counting.
   */
  live_result: "automatic",
  /** A homework finished. Recorded on the lesson (homework results), not here. */
  activity_completed: "automatic",
  /** What of the plan a lesson reached. Recorded on the lesson (planCheck); "unclear" waits for the tutor. */
  coverage_confirmed: "automatic",
  /** The model's proposed changes from a lesson, accepted by the tutor. */
  lesson_changes: "tutor",
  skill_correction: "tutor",
  mistake_type: "tutor",
  evidence_removal: "tutor",
  skill_merge: "tutor",
  lesson_undo: "tutor",
  /** Age, level, goal, background, the learning programme and its mandatory lines. */
  profile: "tutor",
  schedule: "tutor",
  /** A major Learning Plan revision (F08). Declared here so the plan routes ask the same question. */
  plan_major: "tutor",
  /**
   * A suggestion from the queue (suggestions.ts) accepted, as it is or edited.
   * Only a tutor accepting it ("accepted"), and only while it is pending.
   */
  suggestion: "tutor",
} as const satisfies Record<string, "automatic" | "tutor">;

export type WriteKind = keyof typeof WRITE_POLICY;

/** What a tutor's change is, for the log. */
const TUTOR_SOURCE: Record<WriteKind, MemoryChangeSource> = {
  practice_result: "automatic",
  live_result: "automatic",
  activity_completed: "automatic",
  coverage_confirmed: "automatic",
  lesson_changes: "accepted_suggestion",
  skill_correction: "correction",
  mistake_type: "correction",
  evidence_removal: "correction",
  skill_merge: "correction",
  lesson_undo: "undo",
  profile: "tutor_edit",
  schedule: "tutor_edit",
  plan_major: "tutor_edit",
  suggestion: "accepted_suggestion",
};

/**
 * Who is making a change.
 * - tutor: a signed-in tutor or the administrator. `via` says how: "direct"
 *   (typed it), "accepted" (accepted a suggestion), or "inference" (the app
 *   worked it out on the tutor's behalf - never enough for a protected write).
 * - system: the app's own code, such as homework marking.
 * - model: a language model. Refused for every write.
 */
export type Actor =
  | { kind: "tutor"; id: string; role: Session["role"]; via: "direct" | "accepted" | "inference" }
  | { kind: "system"; what: string }
  | { kind: "model"; what: string };

/** The actor for a request, from its session - the only place tutor authority comes from. */
export function tutorActor(session: Pick<Session, "id" | "role">, via: "direct" | "accepted" = "direct"): Actor {
  return { kind: "tutor", id: session.id, role: session.role, via };
}

export function actorName(actor: Actor): string {
  return actor.kind === "tutor" ? `${actor.role}:${actor.id}` : `${actor.kind}:${actor.what}`;
}

export type Authority = { ok: true; source: MemoryChangeSource; by: string } | { ok: false; reason: string };

/** May this actor make this kind of change? Nothing else decides it. */
export function authorize(kind: WriteKind, actor: Actor): Authority {
  if (actor.kind === "model") {
    return { ok: false, reason: "A model's output is a suggestion, never a change: the tutor has to accept it." };
  }
  const by = actorName(actor);
  if (WRITE_POLICY[kind] === "automatic") return { ok: true, source: "automatic", by };
  if (actor.kind !== "tutor") return { ok: false, reason: "Only the tutor can make this change." };
  if (actor.via === "inference") {
    return { ok: false, reason: "Worked out by the app, not decided by the tutor: it can only be a suggestion." };
  }
  // A suggestion becomes a change only by the tutor accepting it: a route
  // that writes the profile directly is a profile edit, not this.
  if (kind === "suggestion" && actor.via !== "accepted") {
    return { ok: false, reason: "A suggestion changes the profile only when the tutor accepts it." };
  }
  return { ok: true, source: TUTOR_SOURCE[kind], by };
}

// ---------------------------------------------------------------------------
// Request shapes: what a client may send, and nothing more
// ---------------------------------------------------------------------------

/**
 * One accepted lesson change as the browser sends it back. The model wrote
 * it, so it is checked like any input: skill fields only, at sensible
 * lengths. Anything else in it - a "level", a "goal" - is dropped.
 */
export const SkillChangeIn = z
  .object({
    skillId: z.string().max(80).optional(),
    topic: z.string().trim().min(1).max(120),
    area: z.enum(SKILL_AREAS).optional(),
    parent: z.string().max(120).optional(),
    from: z.enum(["struggling", "improving", "solid"]).optional(),
    to: z.enum(["struggling", "improving", "solid"]),
    note: z.string().max(400),
    practice: z.string().max(400).optional(),
    reason: z.string().max(1000),
  })
  .strip();

export const SkillChangesIn = z.object({ changes: z.array(SkillChangeIn).max(30) });

/** Points at one piece of evidence on a skill, by what it records. */
export const EvidenceRefIn = z.object({
  at: z.string().max(40),
  source: z.enum(["lesson", "homework", "review", "tutor", "live"]),
  lessonId: z.string().max(80),
  kind: z.custom<ExerciseKind>((v) => typeof v === "string" && ALL_EXERCISE_KINDS.includes(v as ExerciseKind)).optional(),
});
export type EvidenceRef = z.infer<typeof EvidenceRefIn>;

/** Points at one mistake on a skill. */
export const MistakeRefIn = z.object({
  at: z.string().max(40),
  lessonId: z.string().max(80),
  asked: z.string().max(800),
  answered: z.string().max(800),
});
export type MistakeRef = z.infer<typeof MistakeRefIn>;

const Reason = z.string().trim().min(3).max(300);

/** The corrections a tutor can make from the student page. */
export const CorrectionIn = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("status"),
    skillId: z.string().max(80),
    status: z.enum(["struggling", "improving", "solid"]).optional(),
    note: z.string().trim().min(1).max(400).optional(),
    practice: z.string().trim().max(400).optional(),
    reason: z.string().trim().max(300).optional(),
  }),
  z.object({
    action: z.literal("mistake"),
    skillId: z.string().max(80),
    mistake: MistakeRefIn,
    type: z.enum(["knowledge_gap", "slip", "technical", "unclear"]).nullable(),
    reason: z.string().trim().max(300).optional(),
  }),
  z.object({ action: z.literal("remove"), skillId: z.string().max(80), evidence: EvidenceRefIn, reason: Reason }),
]);

export const UndoIn = z.object({ reason: Reason });

/** The model's merge groups as the tutor ticked them. */
export const MergeGroupsIn = z.object({
  groups: z
    .array(
      z.object({
        keep: z.string().max(80),
        merge: z.array(z.string().max(80)).min(1).max(20),
        name: z.string().max(80).optional(),
        area: z.enum(SKILL_AREAS).optional(),
        parent: z.string().max(80).optional(),
      }),
    )
    .max(30),
});

// ---------------------------------------------------------------------------
// The writes
// ---------------------------------------------------------------------------

export type MemoryWrite =
  | {
      kind: "practice_result";
      /** The homework it came from: its owner is the only learner it may touch. */
      lesson: Pick<Lesson, "id" | "studentId" | "kind">;
      skillIds?: string[];
      topic: string;
      practice: Practice;
    }
  | {
      kind: "live_result";
      /** The child the tutor named. Only their own record may take it. */
      studentId: string;
      /** The check on the plan card: one activity, whatever its version. */
      ref: NonNullable<SkillEvidence["live"]>;
      exerciseKind: ExerciseKind;
      topic: string;
      /**
       * Where to record it, in order: the exercise's own skill ids, then the
       * skill names and taxonomy concepts of the objectives it checks. Only
       * skills the learner already has: none is ever made up. The topic is
       * the last resort, as for homework (memory.ts skillsOfGame).
       */
      skillRefs: string[];
      /**
       * The first answer to each round, now (live.ts liveEvidenceOf). Null when
       * nothing countable is left - every answer struck out or given to another
       * child - and the entry made earlier comes off the skills.
       */
      result: { at: string; right: number; total: number; assistance: Assistance } | null;
    }
  | {
      kind: "lesson_changes";
      lessonId: string;
      changes: SkillChange[];
      /**
       * The lesson itself, when the caller has it, so its attribution can be
       * checked (SI-10, F02-T04): only the learner's own lesson may change
       * their skills - never a group's shared lesson before it is split, never
       * another child's. A caller without it is read as before.
       */
      lesson?: Pick<Lesson, "studentId" | "kind"> & Partial<Pick<Lesson, "id" | "groupStudentIds">>;
    }
  | { kind: "skill_correction"; skillId: string; status?: SkillStatus; note?: string; practice?: string; reason?: string }
  | { kind: "mistake_type"; skillId: string; mistake: MistakeRef; type: MistakeType | null; reason?: string }
  | { kind: "evidence_removal"; skillId: string; evidence: EvidenceRef; reason: string }
  | { kind: "skill_merge"; groups: z.infer<typeof MergeGroupsIn>["groups"] }
  | { kind: "lesson_undo"; lessonId: string; reason: string }
  /** The route works out the new profile from the record under the lock; this logs what moved. */
  | { kind: "profile"; change: (current: Student) => Partial<Student> }
  | { kind: "schedule"; change: (current: Student) => Partial<Student> | null }
  /** Accept a pending suggestion; `value` is the tutor's edited version. */
  | { kind: "suggestion"; suggestionId: string; value?: string };

export type WriteResult =
  | { outcome: "applied"; patch: Partial<Student>; change?: MemoryChange }
  | { outcome: "ignored" | "refused"; patch: null; reason: string };

type Done = { patch: Partial<Student>; log: Omit<MemoryChange, "id" | "at" | "studentId" | "source" | "write" | "by"> | null };
type Step = Done | { ignored: string } | { refused: string };

/**
 * Apply one write to a student as they are now. Pure: call it inside
 * updateStudent's change function, so the check, the change and its log
 * entry all happen under the student's lock, against the current record.
 */
export function applyMemoryWrite(student: Student, write: MemoryWrite, actor: Actor, now = new Date().toISOString()): WriteResult {
  const authority = authorize(write.kind, actor);
  if (!authority.ok) return { outcome: "refused", patch: null, reason: authority.reason };
  const by = authority.by;

  const step = run(student, write, by, now, actor.kind === "tutor" ? actor.id : by);
  if ("refused" in step) return { outcome: "refused", patch: null, reason: step.refused };
  if ("ignored" in step) return { outcome: "ignored", patch: null, reason: step.ignored };
  if (!step.log) return { outcome: "applied", patch: step.patch };

  const change: MemoryChange = {
    id: globalThis.crypto.randomUUID(),
    at: now,
    studentId: student.id,
    source: authority.source,
    write: write.kind,
    by,
    ...step.log,
  };
  // The undo marks earlier entries in the log itself: start from its version.
  const log = step.patch.memoryLog ?? student.memoryLog ?? [];
  return { outcome: "applied", patch: { ...step.patch, memoryLog: appendLog(log, change) }, change };
}

/** `account` is the signed-in account's id, for the profile's "changed by" stamp. */
function run(student: Student, write: MemoryWrite, by: string, now: string, account: string): Step {
  switch (write.kind) {
    case "practice_result":
      return practiceResult(student, write);
    case "live_result":
      return liveResult(student, write);
    case "lesson_changes":
      return lessonChanges(student, write, now);
    case "skill_correction":
      return skillCorrection(student, write, by, now);
    case "mistake_type":
      return mistakeTypeChange(student, write, by, now);
    case "evidence_removal":
      return evidenceRemoval(student, write, by, now);
    case "skill_merge":
      return skillMerge(student, write);
    case "lesson_undo":
      return lessonUndo(student, write, by, now);
    case "profile":
      return profileChange(student, write.change(student));
    case "schedule":
      return scheduleChange(student, write.change(student));
    case "suggestion":
      return acceptSuggestion(student, write, account, now);
  }
}

// --- the change log ----------------------------------------------------------

/**
 * Entries kept per student. Over the cap, the oldest automatic entries go
 * first: their facts stay in the skills' own evidence, while a tutor's
 * decisions and corrections exist only here. How long any of it is kept is
 * F01-T12's retention rule.
 */
export const LOG_KEPT = 500;

function appendLog(log: MemoryChange[], entry: MemoryChange): MemoryChange[] {
  const next = [...log, entry];
  while (next.length > LOG_KEPT) {
    const oldestAutomatic = next.findIndex((c) => c.source === "automatic");
    next.splice(oldestAutomatic >= 0 ? oldestAutomatic : 0, 1);
  }
  return next;
}

const active = (student: Student) => (student.memoryLog ?? []).filter((c) => !c.undoneAt);

function hash(text: string): string {
  let h = 2166136261;
  for (const ch of text) h = Math.imul(h ^ ch.charCodeAt(0), 16777619) >>> 0;
  return h.toString(36);
}

// --- automatic: a game's result --------------------------------------------------

function practiceResult(student: Student, w: Extract<MemoryWrite, { kind: "practice_result" }>): Step {
  // Only the learner the homework belongs to, and never a shared group lesson:
  // an unattributed result stays with the group (SI-10, LE-06). The same rule
  // every reader uses (learningEvidence.ts attributionOf).
  if (attributionOf(w.lesson, student.id) !== "individual") {
    return { refused: "This result is not attributed to this learner." };
  }
  const p = w.practice;
  const key = `practice:${w.lesson.id}:${p.kind ?? ""}:${p.source}`;
  const activity = activityOf({ at: p.at, source: p.source, lessonId: w.lesson.id, kind: p.kind });
  // The same game arriving twice - a double submit, a retried request - is
  // one result. So is one the tutor already took out: it does not come back.
  const seen =
    active(student).some((c) => c.key === key) ||
    student.skills.some(
      (s) =>
        (s.evidence ?? []).some((e) => e.source !== "lesson" && activityOf(e) === activity) ||
        (s.removed ?? []).some((r) => r.evidence && activityOf(r.evidence) === activity),
    );
  if (seen) return { ignored: "This result is already recorded." };

  const skills = recordGame(student.skills, w.skillIds, w.topic, { ...p, lessonId: w.lesson.id });
  if (skills === student.skills) return { ignored: "The game practised no tracked skill." };
  const hit = skills.filter((s) => (s.evidence ?? []).some((e) => activityOf(e) === activity)).map((s) => s.id!);
  return {
    patch: { skills },
    log: {
      key,
      lessonId: w.lesson.id,
      skillIds: hit,
      summary: `${p.right} of ${p.total} right first go (${p.source === "review" ? "Smart Review" : "homework"}${p.kind ? `, ${p.kind}` : ""})`,
    },
  };
}

// --- automatic: a live lesson's check -------------------------------------------

/**
 * A live check's result on the learner's skills (F05-T05).
 *
 * One entry per check per child, worked out again from the answers on the
 * card every time something changes - a new answer, a struck-out one, one
 * given to another child - so it is idempotent (the same answers give the
 * same entry, and the same entry is "already recorded") and correctable
 * without anything being deleted: the answers themselves stay on the card,
 * struck out, and every change to the entry is in the log with what it was.
 *
 * Not touched: the review clock and the mistakes list. A lesson's check is
 * evidence for the states (evidence.ts); when to practise again stays with
 * homework and the tutor. One the tutor took out on the student page
 * (Skill.removed) is never put back.
 */
function liveResult(student: Student, w: Extract<MemoryWrite, { kind: "live_result" }>): Step {
  // Only the child the tutor named, never a class answer (LI-06, LE-06).
  if (w.studentId !== student.id) return { refused: "This result is not attributed to this learner." };
  const all = withIds(student.skills);
  const activity = activityOf({ at: "", source: "live", lessonId: "", live: w.ref });
  const isThis = (e: SkillEvidence) => e.source === "live" && activityOf(e) === activity;
  if (all.some((s) => (s.removed ?? []).some((r) => r.evidence && isThis(r.evidence)))) {
    return { ignored: "The tutor took this result out." };
  }

  const holding = all.filter((s) => (s.evidence ?? []).some(isThis));
  if (!w.result || w.result.total < 1) {
    if (!holding.length) return { ignored: "Nothing to record." };
    const before = holding.flatMap((s) => (s.evidence ?? []).filter(isThis));
    return {
      patch: { skills: all.map((s) => (holding.includes(s) ? { ...s, evidence: (s.evidence ?? []).filter((e) => !isThis(e)) } : s)) },
      log: {
        key: `${activity}:none`,
        skillIds: holding.map((s) => s.id!),
        reason: "The answers it was made from were struck out or given to another child.",
        summary: `Live lesson check no longer counted (${w.exerciseKind})`,
        before: { evidence: before[0] ?? null },
      },
    };
  }

  const matched = new Set<string>();
  for (const ref of w.skillRefs) {
    const s = findSkill(all, ref);
    if (s) matched.add(s.id!);
  }
  if (!matched.size) {
    const s = findSkill(all, w.topic);
    if (s) matched.add(s.id!);
  }
  // Skills that hold it already keep being updated, even if a rename means
  // the refs no longer find them.
  for (const s of holding) matched.add(s.id!);
  if (!matched.size) return { ignored: "The check practised no tracked skill." };

  const r = w.result;
  const entry = (skillId: string): SkillEvidence => {
    const others = [...matched].filter((id) => id !== skillId);
    return {
      at: r.at,
      source: "live",
      // Kept empty on purpose: homework games are matched by lessonId
      // (memory.ts recordPractice), and a check in the lesson the homework
      // came from must never replace that homework's result. `live` says
      // where this came from.
      lessonId: "",
      right: r.right,
      total: r.total,
      kind: w.exerciseKind,
      assessment: KIND_ASSESSMENT[w.exerciseKind],
      assistance: r.assistance,
      ...(others.length && { sharedWith: others }),
      live: w.ref,
    };
  };
  let changed = false;
  const skills = all.map((s) => {
    if (!matched.has(s.id!)) return s;
    const next = entry(s.id!);
    const current = (s.evidence ?? []).filter(isThis);
    if (current.length === 1 && same(current[0], next)) return s;
    changed = true;
    return { ...s, evidence: [...(s.evidence ?? []).filter((e) => !isThis(e)), next].slice(-EVIDENCE_KEPT) };
  });
  if (!changed) return { ignored: "This result is already recorded." };
  const previous = holding.flatMap((s) => (s.evidence ?? []).filter(isThis))[0];
  const help = r.assistance === "assisted" ? ", with help" : r.assistance === "independent" ? ", on their own" : "";
  return {
    patch: { skills },
    log: {
      key: `${activity}:${hash(JSON.stringify([r, [...matched].sort()]))}`,
      skillIds: [...matched],
      summary: `${r.right} of ${r.total} right first go (live lesson, ${w.exerciseKind}${help})`,
      ...(previous && { before: { evidence: previous } }),
    },
  };
}

// --- accepted suggestion: a lesson's skill changes ------------------------------

/** The parts of a skill an accepted lesson changes, and so the parts an undo puts back. */
const SNAP_FIELDS = ["topic", "status", "note", "practice", "area", "parent", "reviewAt", "step"] as const;
type Snap = Partial<Pick<Skill, (typeof SNAP_FIELDS)[number]>>;

function snap(s: Skill): Snap {
  const out: Snap = {};
  for (const f of SNAP_FIELDS) if (s[f] !== undefined) (out as Record<string, unknown>)[f] = s[f];
  return out;
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

function lessonChanges(student: Student, w: Extract<MemoryWrite, { kind: "lesson_changes" }>, now: string): Step {
  // What was said in a group's shared lesson is the group's until it is split
  // per child; another child's lesson is never this child's evidence.
  // One rule with the evidence intake (learningEvidence.ts attributionOf).
  if (
    w.lesson &&
    ((w.lesson.id !== undefined && w.lesson.id !== w.lessonId) || attributionOf(w.lesson, student.id) !== "individual")
  ) {
    return { refused: "This lesson is not this learner's alone: split the group lesson first." };
  }
  if (!w.changes.length) return { ignored: "Nothing ticked." };
  // The same changes accepted twice (a double click) are one acceptance.
  const key = `lesson:${w.lessonId}:${hash(JSON.stringify(w.changes))}`;
  if (active(student).some((c) => c.key === key)) return { ignored: "These changes are already applied." };

  const all = withIds(student.skills);
  const ids = new Set(all.map((s) => s.id));
  const before: Record<string, Snap | null> = {};
  for (const c of w.changes) {
    const s = findSkill(all, c.skillId ?? "") ?? findSkill(all, c.topic);
    if (s && !(s.id! in before)) before[s.id!] = snap(s);
  }
  const skills = applySkillChanges(all, w.changes, w.lessonId, now);
  for (const s of skills) if (!ids.has(s.id)) before[s.id!] = null;
  const after: Record<string, Snap> = {};
  for (const s of skills) if (s.id! in before) after[s.id!] = snap(s);

  const made = Object.values(before).filter((b) => b === null).length;
  return {
    patch: { skills },
    log: {
      key,
      lessonId: w.lessonId,
      skillIds: Object.keys(before),
      summary: `Lesson changes accepted: ${w.changes.length} ${w.changes.length === 1 ? "topic" : "topics"}${made ? `, ${made} new` : ""}`,
      before,
      after,
    },
  };
}

/**
 * Take back a lesson's accepted changes: wrong child, wrong lesson.
 *
 * - The lesson's observation leaves the evidence and is kept, with the
 *   reason, under `removed`; the lesson leaves the skill's lesson list.
 * - Each field the lesson set goes back to what it was before - but only
 *   where it still holds what the lesson set. A field someone changed since
 *   is newer than the undo, and is left alone.
 * - A skill the lesson made, with nothing else behind it, goes; a copy is in
 *   the log. One that homework has practised since stays, with its results.
 *
 * Lessons applied before the log existed have no "before": their evidence is
 * taken out the same way, but the status stays for the tutor to correct.
 */
function lessonUndo(student: Student, w: Extract<MemoryWrite, { kind: "lesson_undo" }>, by: string, now: string): Step {
  const entries = (student.memoryLog ?? []).filter((c) => c.write === "lesson_changes" && c.lessonId === w.lessonId && !c.undoneAt);
  const before: Record<string, Snap | null> = {};
  const after: Record<string, Snap> = {};
  for (const e of entries) {
    for (const [id, b] of Object.entries(e.before ?? {})) if (!(id in before)) before[id] = b as Snap | null;
    for (const [id, a] of Object.entries(e.after ?? {})) after[id] = a as Snap;
  }

  const gone: Skill[] = [];
  const restored: Record<string, Snap> = {};
  let touched = false;
  const skills = withIds(student.skills).flatMap((s) => {
    const own = (s.evidence ?? []).filter((e) => e.source === "lesson" && e.lessonId === w.lessonId);
    if (!own.length && !s.lessonIds.includes(w.lessonId) && !(s.id! in before)) return [s];
    touched = true;
    let next: Skill = {
      ...s,
      evidence: (s.evidence ?? []).filter((e) => !own.includes(e)),
      lessonIds: s.lessonIds.filter((id) => id !== w.lessonId),
      ...(own.length && { removed: [...(s.removed ?? []), ...own.map((e) => ({ at: now, by, reason: w.reason, evidence: e }))] }),
    };
    const was = before[s.id!];
    const set = after[s.id!];
    if (was && set) {
      const back: Snap = {};
      for (const f of SNAP_FIELDS) {
        if (!same(next[f], set[f])) continue;
        (back as Record<string, unknown>)[f] = was[f];
        next = { ...next, [f]: was[f] };
        if (was[f] === undefined) delete (next as Record<string, unknown>)[f];
      }
      if (Object.keys(back).length) restored[s.id!] = back;
    }
    // Taken off only when nothing else is behind it and it may be this
    // lesson's own: made by it, or from before the log, which cannot say. A
    // skill that was there before the lesson stays.
    const mayBeOwn = was === null || !(s.id! in before);
    if (mayBeOwn && !next.lessonIds.length && !(next.evidence ?? []).length) {
      gone.push(s);
      return [];
    }
    return [next];
  });
  if (!touched && !entries.length) return { ignored: "Nothing from this lesson is on the list." };

  const undone = new Set(entries.map((e) => e.id));
  return {
    patch: {
      skills: sortSkills(skills),
      memoryLog: (student.memoryLog ?? []).map((c) => (undone.has(c.id) ? { ...c, undoneAt: now } : c)),
    },
    log: {
      lessonId: w.lessonId,
      reason: w.reason,
      skillIds: [...new Set([...Object.keys(before), ...Object.keys(restored), ...gone.map((s) => s.id!)])],
      summary: `Lesson changes undone${gone.length ? `; ${gone.length} ${gone.length === 1 ? "topic" : "topics"} it made taken off` : ""}`,
      // What the undo replaced, and the whole of any skill it took off.
      before: { ...Object.fromEntries(Object.keys(restored).map((id) => [id, after[id]])), ...(gone.length && { removedSkills: gone }) },
      after: restored,
    },
  };
}

// --- corrections -------------------------------------------------------------

function onSkill(student: Student, skillId: string, fix: (s: Skill) => Skill | string): { skills: Skill[]; was: Skill; now: Skill } | string {
  const all = withIds(student.skills);
  const was = all.find((s) => s.id === skillId);
  if (!was) return "No such topic.";
  const next = fix(was);
  if (typeof next === "string") return next;
  return { skills: all.map((s) => (s.id === skillId ? next : s)), was, now: next };
}

function skillCorrection(student: Student, w: Extract<MemoryWrite, { kind: "skill_correction" }>, by: string, now: string): Step {
  const done = onSkill(student, w.skillId, (s) => {
    let next = s;
    if (w.status && w.status !== s.status) next = recordCorrection(next, w.status, now, by, w.reason);
    if (w.note !== undefined && w.note !== s.note) next = { ...next, note: w.note };
    if (w.practice !== undefined && w.practice !== (s.practice ?? "")) {
      next = { ...next, practice: w.practice || undefined };
      if (!w.practice) delete next.practice;
    }
    return next === s ? "Nothing changed." : next;
  });
  if (typeof done === "string") return { ignored: done };
  const fields = (["status", "note", "practice"] as const).filter((f) => done.was[f] !== done.now[f]);
  return {
    patch: { skills: done.skills },
    log: {
      skillIds: [w.skillId],
      ...(w.reason && { reason: w.reason }),
      summary: `${done.now.topic}: ${fields.join(", ")} corrected`,
      before: Object.fromEntries(fields.map((f) => [f, done.was[f]])),
      after: Object.fromEntries(fields.map((f) => [f, done.now[f]])),
    },
  };
}

const isMistake = (ref: MistakeRef) => (m: { at: string; lessonId: string; asked: string; answered: string }) =>
  m.at === ref.at && m.lessonId === ref.lessonId && m.asked === ref.asked && m.answered === ref.answered;

function mistakeTypeChange(student: Student, w: Extract<MemoryWrite, { kind: "mistake_type" }>, by: string, now: string): Step {
  let from: MistakeType | undefined;
  const done = onSkill(student, w.skillId, (s) => {
    const at = (s.mistakes ?? []).findIndex(isMistake(w.mistake));
    if (at < 0) return "No such mistake.";
    const m = s.mistakes![at];
    from = m.type;
    if ((m.type ?? null) === w.type) return "Nothing changed.";
    // The answer stays as it was given: only what it is taken to mean changes.
    const next = { ...m, typedBy: { at: now, by, ...(w.reason && { reason: w.reason }) } };
    if (w.type) next.type = w.type;
    else delete next.type;
    return { ...s, mistakes: s.mistakes!.map((x, i) => (i === at ? next : x)) };
  });
  if (typeof done === "string") return { ignored: done };
  return {
    patch: { skills: done.skills },
    log: {
      skillIds: [w.skillId],
      lessonId: w.mistake.lessonId,
      ...(w.reason && { reason: w.reason }),
      summary: `${done.now.topic}: a mistake marked ${w.type ? w.type.replace("_", " ") : "for the rules to read again"}`,
      before: { type: from ?? null },
      after: { type: w.type },
    },
  };
}

const isEvidence = (ref: EvidenceRef) => (e: SkillEvidence) =>
  e.at === ref.at && e.source === ref.source && e.lessonId === ref.lessonId && (e.kind ?? undefined) === (ref.kind ?? undefined);

/**
 * A result that should never have counted: the wrong child played, a game
 * that did not test this skill. It is moved aside with the reason, never
 * deleted, together with the mistakes from the same game, and the states
 * are worked out again without it.
 */
function evidenceRemoval(student: Student, w: Extract<MemoryWrite, { kind: "evidence_removal" }>, by: string, now: string): Step {
  let taken: SkillEvidence | undefined;
  const done = onSkill(student, w.skillId, (s) => {
    taken = (s.evidence ?? []).find(isEvidence(w.evidence));
    if (!taken) return "Already taken out.";
    const e = taken;
    // A live check writes no mistakes (memoryPolicy liveResult): none go with it.
    const fromGame = (m: { lessonId: string; kind?: ExerciseKind }) =>
      e.source !== "lesson" && e.source !== "tutor" && e.source !== "live" && m.lessonId === e.lessonId && m.kind === e.kind;
    const mistakes = (s.mistakes ?? []).filter(fromGame);
    const next: Skill = {
      ...s,
      evidence: (s.evidence ?? []).filter((x) => x !== e),
      mistakes: (s.mistakes ?? []).filter((m) => !fromGame(m)),
      removed: [...(s.removed ?? []), { at: now, by, reason: w.reason, evidence: e, ...(mistakes.length && { mistakes }) }],
    };
    // A lesson's word taken out takes the lesson with it, or the old-record
    // reading (evidence.ts) would bring the status back as if nothing happened.
    if (e.source === "lesson") next.lessonIds = s.lessonIds.filter((id) => id !== e.lessonId);
    return next;
  });
  if (typeof done === "string") return { ignored: done };
  const e = taken!;
  const what = e.source === "lesson" || e.source === "tutor" ? `the tutor's ${e.status ?? ""} note` : `${e.right ?? 0} of ${e.total ?? 0} (${e.source})`;
  return {
    patch: { skills: done.skills },
    log: {
      skillIds: [w.skillId],
      lessonId: e.lessonId || undefined,
      reason: w.reason,
      summary: `${done.now.topic}: result taken out - ${what.replace(/\s+/g, " ")}`,
      before: { evidence: e },
    },
  };
}

function skillMerge(student: Student, w: Extract<MemoryWrite, { kind: "skill_merge" }>): Step {
  const all = withIds(student.skills);
  const skills = w.groups.reduce((acc, g) => mergeSkills(acc, g.keep, g.merge, { topic: g.name, area: g.area, parent: g.parent }), all);
  if (skills.length === all.length && same(skills, all)) return { ignored: "Nothing to merge." };
  const ids = w.groups.flatMap((g) => [g.keep, ...g.merge]);
  const topic = (list: Skill[], id: string) => list.find((s) => s.id === id)?.topic;
  return {
    patch: { skills },
    log: {
      skillIds: ids,
      summary: `Merged ${w.groups.length} ${w.groups.length === 1 ? "group" : "groups"} of topics`,
      // Names only: every result of the merged skills is kept on the one that stays.
      before: Object.fromEntries(ids.map((id) => [id, topic(all, id) ?? null])),
      after: Object.fromEntries(w.groups.map((g) => [g.keep, topic(skills, g.keep) ?? null])),
    },
  };
}

// --- the tutor's own edits ------------------------------------------------------

/**
 * Profile fields whose values go in the log. Everything else is the tutor's
 * free text about a child: the log says it changed, and does not copy it.
 */
const PROFILE_VALUES = new Set(["age", "level", "goal", "shortTasks", "look", "learning.difficulty", "learning.approval"]);

function flatProfile(p: StudentProfile | undefined): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(p ?? {})) {
    if (k === "changed") continue;
    if (k === "learning" && v && typeof v === "object") {
      for (const [lk, lv] of Object.entries(v)) out[`learning.${lk}`] = lv;
    } else out[k] = v;
  }
  return out;
}

/** The usual lessons without their date stamp: a save that moved nothing is not a change. */
const timetable = (t: Student["lessonTimes"]) => (t ? { slots: t.slots, minutes: t.minutes } : null);

function profileChange(student: Student, patch: Partial<Student>): Step {
  const before: Record<string, unknown> = {};
  const after: Record<string, unknown> = {};
  const text: string[] = [];
  if (patch.name !== undefined && patch.name !== student.name) text.push("name");
  if ("lessonTimes" in patch && !same(timetable(student.lessonTimes), timetable(patch.lessonTimes))) text.push("lesson times");
  if ("profile" in patch) {
    const a = flatProfile(student.profile);
    const b = flatProfile(patch.profile);
    for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
      if (same(a[k], b[k])) continue;
      if (PROFILE_VALUES.has(k)) {
        before[k] = a[k] ?? null;
        after[k] = b[k] ?? null;
      } else text.push(k);
    }
  }
  const moved = [...Object.keys(after), ...text];
  if (!moved.length) return { patch, log: null };
  return {
    patch,
    log: {
      summary: `Profile: ${moved.join(", ")} changed`,
      before,
      after: { ...after, ...(text.length && { text }) },
    },
  };
}

/** The settings a tutor chooses. The queue's own bookkeeping (lastSlot, log) is not a change of theirs. */
const SCHEDULE_FIELDS = ["enabled", "reviewDays", "lessonDays", "time", "timezone", "minutes", "maxPerWeek", "mode"] as const;

function scheduleChange(student: Student, patch: Partial<Student> | null): Step {
  if (!patch) return { ignored: "Nothing changed." };
  const was = student.schedule;
  const now = patch.schedule;
  const before: Record<string, unknown> = {};
  const after: Record<string, unknown> = {};
  for (const f of SCHEDULE_FIELDS) {
    if (same(was?.[f], now?.[f])) continue;
    before[f] = was?.[f] ?? null;
    after[f] = now?.[f] ?? null;
  }
  if (Boolean(was?.pausedAt) !== Boolean(now?.pausedAt)) {
    before.paused = Boolean(was?.pausedAt);
    after.paused = Boolean(now?.pausedAt);
  }
  if (!Object.keys(after).length) return { patch, log: null };
  return { patch, log: { summary: `Schedule: ${Object.keys(after).join(", ")} changed`, before, after } };
}

// --- accepted suggestion: a possible change to the profile ------------------------

/**
 * The tutor accepts a suggestion (suggestions.ts), as proposed or edited.
 * Checked against the record as it is now: only a pending suggestion, and
 * not one the profile has moved past since it was raised. One already
 * accepted (a double click) is ignored rather than refused.
 */
function acceptSuggestion(student: Student, w: Extract<MemoryWrite, { kind: "suggestion" }>, account: string, now: string): Step {
  const list = student.suggestions ?? [];
  const s = list.find((x) => x.id === w.suggestionId);
  if (!s) return { refused: "No such suggestion." };
  if (s.state === "accepted") return { ignored: "Already accepted." };
  if (s.state !== "pending") return { refused: "Only a pending suggestion can be accepted. Bring it back first." };
  const stale = staleReason(student, s);
  if (stale) return { refused: stale };
  const next = profileAfterAccept(student.profile, s, w.value);
  if ("error" in next) return { refused: next.error };

  const suggestions = list.map((x) =>
    x.id === s.id ? { ...x, state: "accepted" as const, resolved: { at: now, by: account, value: next.value }, updatedAt: now } : x,
  );
  // Already on the profile (the tutor typed it meanwhile): settled, nothing else moves.
  if (onProfile(student.profile, s.kind, next.value)) return { patch: { suggestions }, log: null };

  const level = s.kind === "level";
  const lessonId = s.evidence.find((e) => e.lessonId)?.lessonId;
  return {
    patch: { suggestions, profile: stampProfile(next.profile, account, now) },
    log: {
      key: `suggestion:${s.id}`,
      ...(lessonId && { lessonId }),
      skillIds: s.evidence.flatMap((e) => (e.skillId ? [e.skillId] : [])),
      summary: `Suggestion accepted${next.value !== s.proposed ? " (edited)" : ""}: ${SUGGESTION_LABEL[s.kind].toLowerCase()}`,
      reason: s.reason,
      // A level is a value the log keeps; free text is named, not copied, as in a profile edit.
      before: level ? { level: student.profile?.level ?? null } : {},
      after: level ? { level: next.value } : { text: [next.field] },
    },
  };
}
