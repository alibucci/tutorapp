import { KIND_ASSESSMENT, assessSkill } from "./evidence";
import { conceptOf, conceptOfSkill } from "./taxonomy";
import type { ExerciseKind, MemoryState, PracticeLevel, Skill, SkillEvidence, SkillMistake, SkillStatus } from "./types";

/**
 * The learner's long-term memory: their skills, with the evidence behind each,
 * the mistakes that keep coming back, and when each is due to be practised
 * again. Pure functions only - the store and the model live elsewhere - so
 * every rule here can be tested on its own.
 *
 * Two kinds of evidence, kept apart on purpose:
 * - a lesson: the status the tutor accepted (skills.ts). Only this moves a
 *   skill between "needs work", "coming along" and "solid";
 * - homework: first-attempt rounds right out of rounds marked. This only
 *   moves when the skill comes back for review. One game is not proof a
 *   skill is missing, nor that it is mastered.
 */

export const EVIDENCE_KEPT = 30;
const MISTAKES_KEPT = 12;
/** Days between reviews, growing as the child keeps getting it right. */
export const REVIEW_DAYS = [2, 4, 7, 14, 30, 60];
/** Fewer marked rounds than this say nothing either way. */
const ENOUGH_ROUNDS = 2;

const DAY = 86_400_000;

// ---------------------------------------------------------------------------
// Names and ids
// ---------------------------------------------------------------------------

/**
 * A skill name reduced to what it means, for spotting the same skill written
 * two ways: "Past tense: went, saw" and "past tense" are one key. Examples
 * after a colon or in brackets are not part of the name.
 */
export function skillKey(name: string): string {
  return name
    .toLowerCase()
    .replace(/\(.*?\)/g, " ")
    .split(":")[0]
    .replace(/[^a-z0-9À-ɏЀ-ӿ一-鿿]+/g, " ")
    .replace(/\b(the|a|an|using|use|correct|correctly)\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function hash(text: string): string {
  let h = 2166136261;
  for (const ch of text) h = Math.imul(h ^ ch.charCodeAt(0), 16777619) >>> 0;
  return h.toString(36).slice(0, 5);
}

/**
 * The id a skill is given the first time it is read. Made from what it was
 * then, so reading an old record twice gives the same id both times.
 */
export function newSkillId(topic: string, firstSeen: string): string {
  const slug = skillKey(topic).replace(/ /g, "-").slice(0, 32) || "skill";
  return `${slug}-${hash(`${topic}|${firstSeen}`)}`;
}

/** Every skill with an id. Safe to call on every read. */
export function withIds(skills: Skill[]): Skill[] {
  return skills.map((s) => (s.id ? s : { ...s, id: newSkillId(s.topic, s.firstSeen) }));
}

/**
 * The skill a name or id refers to: by id, by name, by an old name, by
 * meaning, then by concept - "simple past" finds the skill called "Past
 * simple" (taxonomy.ts).
 */
export function findSkill(skills: Skill[], ref: string): Skill | undefined {
  if (!ref) return undefined;
  const byId = skills.find((s) => s.id === ref);
  if (byId) return byId;
  const exact = skills.find((s) => s.topic === ref || s.aliases?.includes(ref));
  if (exact) return exact;
  const key = skillKey(ref);
  if (!key) return undefined;
  const byKey = skills.find((s) => skillKey(s.topic) === key || s.aliases?.some((a) => skillKey(a) === key));
  if (byKey) return byKey;
  const concept = conceptOf(ref);
  return concept && skills.find((s) => conceptOfSkill(s)?.id === concept.id);
}

// ---------------------------------------------------------------------------
// Where a skill stands
// ---------------------------------------------------------------------------

/** First-attempt share of the homework evidence, newest `last` entries. */
function recentShare(skill: Skill, last = 2): { right: number; total: number } | null {
  const practice = (skill.evidence ?? []).filter((e) => e.source !== "lesson" && (e.total ?? 0) > 0).slice(-last);
  const total = practice.reduce((n, e) => n + (e.total ?? 0), 0);
  if (total < ENOUGH_ROUNDS) return null;
  return { right: practice.reduce((n, e) => n + (e.right ?? 0), 0), total };
}

/**
 * Where the skill stands for practice. The tutor's status leads; homework can
 * only say a solid skill needs going over again, and the calendar says when.
 */
export function memoryState(skill: Skill, now = new Date().toISOString()): MemoryState {
  const evidence = skill.evidence ?? [];
  if (!skill.lessonIds.length && !evidence.length) return "not_assessed";
  if (skill.status === "struggling") return "learning";
  const recent = recentShare(skill);
  const slipping = recent !== null && recent.right / recent.total < 0.5;
  const due = Boolean(skill.reviewAt && skill.reviewAt <= now);
  if (skill.status === "solid") return slipping || due ? "needs_review" : "retained";
  return slipping && due ? "needs_review" : "improving";
}

// ---------------------------------------------------------------------------
// Recording evidence
// ---------------------------------------------------------------------------

const addDays = (iso: string, days: number) => new Date(new Date(iso).getTime() + days * DAY).toISOString();

/** First review after a lesson: soon for a skill still being learnt. */
function firstReview(status: SkillStatus, at: string): { step: number; reviewAt: string } {
  const step = status === "solid" ? 2 : status === "improving" ? 1 : 0;
  return { step, reviewAt: addDays(at, REVIEW_DAYS[step]) };
}

/** A lesson's accepted status, as evidence. Called when the tutor applies the changes. */
export function recordLesson(skill: Skill, lessonId: string, status: SkillStatus, at: string, note?: string): Skill {
  const evidence = [...(skill.evidence ?? []).filter((e) => !(e.source === "lesson" && e.lessonId === lessonId))];
  // The tutor's observation of a lesson that dealt with the skill: taught,
  // whatever it showed. Whether it showed ability is read later (evidence.ts).
  evidence.push({ at, source: "lesson", lessonId, status, ...(note && { note }), assessment: "observation", progression: "taught" });
  // A lesson resets the review clock only when it changed the picture, or
  // when nothing was scheduled yet.
  const schedule = !skill.reviewAt || skill.status !== status ? firstReview(status, at) : {};
  return { ...skill, evidence: evidence.slice(-EVIDENCE_KEPT), ...schedule };
}

/**
 * The tutor corrects a skill's status on the student page, outside any
 * lesson. It is kept as the tutor's newest observation - the results already
 * recorded stay exactly as they were - so the states are worked out again
 * with the correction leading, the same way a lesson's word leads.
 */
export function recordCorrection(skill: Skill, status: SkillStatus, at: string, by: string, note?: string): Skill {
  const evidence = [
    ...(skill.evidence ?? []),
    { at, source: "tutor" as const, lessonId: "", status, by, ...(note && { note }), assessment: "observation" as const },
  ];
  const schedule = skill.status !== status ? firstReview(status, at) : {};
  return { ...skill, status, evidence: evidence.slice(-EVIDENCE_KEPT), ...schedule };
}

export type Practice = {
  at: string;
  lessonId: string;
  source: "homework" | "review";
  /** First attempt only: a replay from memory says nothing new. */
  right: number;
  total: number;
  mistakes: Omit<SkillMistake, "at" | "lessonId" | "kind">[];
  /** The game played: with lessonId, one activity. Absent from older callers. */
  kind?: ExerciseKind;
  /** Rounds not marked - skipped, or nothing heard. Kept, never counted. */
  skipped?: number;
  /** The other skills this same game is recorded on (recordGame). */
  sharedWith?: string[];
};

/**
 * A homework or review game that practised this skill. The review clock moves
 * only on enough marked rounds: well done pushes the next review further out,
 * badly done brings it back soon, in between keeps the same gap.
 *
 * One game is one activity: recorded again, it replaces itself. Two games in
 * the same homework are two activities and both are kept.
 */
/**
 * Every game of a homework kept as its own evidence (F02), rather than the
 * homework's last game replacing the earlier ones on a skill. Off while the
 * practice pilot runs (founders' decision, 1 Dec 2026): the pilot's mistake
 * and repeat counts were made the old way and must stay comparable. Turn it
 * on when the pilot ends.
 */
export const EVERY_GAME = false;

export function recordPractice(skill: Skill, p: Practice, everyGame = EVERY_GAME): Skill {
  // One activity is one lesson's homework while EVERY_GAME is off, one game kind of it once on.
  const same = (e: { lessonId: string; kind?: ExerciseKind }) => e.lessonId === p.lessonId && (!everyGame || e.kind === p.kind);
  const evidence: SkillEvidence[] = [
    ...(skill.evidence ?? []).filter((e) => !(e.source !== "lesson" && same(e))),
    {
      at: p.at,
      source: p.source,
      lessonId: p.lessonId,
      right: p.right,
      total: p.total,
      ...(p.kind && { kind: p.kind, assessment: KIND_ASSESSMENT[p.kind] }),
      ...(p.skipped && { skipped: p.skipped }),
      // Played at home: nobody saw whether someone helped.
      assistance: "unknown",
      ...(p.sharedWith?.length && { sharedWith: p.sharedWith }),
    },
  ];
  const mistakes = [
    ...(skill.mistakes ?? []).filter((m) => !same(m)),
    ...p.mistakes.map((m) => ({ ...m, at: p.at, lessonId: p.lessonId, ...(p.kind && { kind: p.kind }) })),
  ].slice(-MISTAKES_KEPT);

  let step = skill.step ?? 0;
  let reviewAt = skill.reviewAt;
  if (p.total >= ENOUGH_ROUNDS) {
    const share = p.right / p.total;
    if (share >= 0.8) step = Math.min(step + 1, REVIEW_DAYS.length - 1);
    else if (share < 0.5) step = 0;
    reviewAt = addDays(p.at, REVIEW_DAYS[step]);
  }
  return {
    ...skill,
    evidence: evidence.slice(-EVIDENCE_KEPT),
    mistakes,
    lastPracticed: p.at,
    step,
    ...(reviewAt && { reviewAt }),
  };
}

// ---------------------------------------------------------------------------
// Merging duplicates
// ---------------------------------------------------------------------------

const RANK: Record<SkillStatus, number> = { struggling: 0, improving: 1, solid: 2 };

/**
 * Several skills that are really one, folded into `keep`. Nothing is lost:
 * the other names become aliases, every lesson, piece of evidence and mistake
 * is kept, and the status is the most recent one the tutor accepted.
 */
export function mergeSkills(skills: Skill[], keepId: string, mergeIds: string[], rename?: { topic?: string; parent?: string; area?: Skill["area"] }): Skill[] {
  const all = withIds(skills);
  const keep = all.find((s) => s.id === keepId);
  const merged = all.filter((s) => mergeIds.includes(s.id!) && s.id !== keepId);
  if (!keep || !merged.length) return all;
  const group = [keep, ...merged];
  const latest = [...group].sort((a, b) => b.lastSeen.localeCompare(a.lastSeen))[0];
  const byTime = <T extends { at: string }>(xs: T[]) => xs.sort((a, b) => a.at.localeCompare(b.at));
  const topic = rename?.topic?.trim() || keep.topic;
  const aliases = [...new Set(group.flatMap((s) => [s.topic, ...(s.aliases ?? [])]))].filter((a) => a !== topic);
  const reviews = group.map((s) => s.reviewAt).filter((r): r is string => Boolean(r)).sort();
  const next: Skill = {
    ...keep,
    topic,
    status: latest.status,
    note: latest.note,
    practice: latest.practice ?? keep.practice,
    firstSeen: group.map((s) => s.firstSeen).sort()[0],
    lastSeen: latest.lastSeen,
    lessonIds: [...new Set(group.flatMap((s) => s.lessonIds))],
    aliases,
    evidence: byTime(group.flatMap((s) => s.evidence ?? [])).slice(-EVIDENCE_KEPT),
    mistakes: byTime(group.flatMap((s) => s.mistakes ?? [])).slice(-MISTAKES_KEPT),
    // What the tutor took out of any of them stays on record with its reason.
    ...(group.some((s) => s.removed?.length) && { removed: byTime(group.flatMap((s) => s.removed ?? [])) }),
    ...(rename?.parent !== undefined && { parent: rename.parent || undefined }),
    ...(rename?.area && { area: rename.area }),
    // The soonest review wins: one of them was due.
    ...(reviews[0] && { reviewAt: reviews[0] }),
    step: Math.min(...group.map((s) => s.step ?? 0)),
  };
  const lastPracticed = group.map((s) => s.lastPracticed).filter(Boolean).sort().at(-1);
  if (lastPracticed) next.lastPracticed = lastPracticed;
  return sortSkills(all.filter((s) => !mergeIds.includes(s.id!) || s.id === keepId).map((s) => (s.id === keepId ? next : s)));
}

/** Needs work first, then the most recent - what the child's screen is for. */
export function sortSkills(skills: Skill[]): Skill[] {
  return [...skills].sort((a, b) => RANK[a.status] - RANK[b.status] || b.lastSeen.localeCompare(a.lastSeen));
}

// ---------------------------------------------------------------------------
// What to practise
// ---------------------------------------------------------------------------

/** Skills due for review now, the longest overdue first. */
export function dueSkills(skills: Skill[], now = new Date().toISOString()): Skill[] {
  return skills
    .filter((s) => memoryState(s, now) !== "not_assessed" && s.reviewAt && s.reviewAt <= now)
    .sort((a, b) => (a.reviewAt ?? "").localeCompare(b.reviewAt ?? ""));
}

/**
 * Mistakes that came back in more than one homework: the ones worth a lesson
 * warm-up. One the tutor called a slip, or a technical fault, is not a
 * pattern and is left out - it stays in the history all the same.
 */
export function recurringMistakes(skill: Skill): SkillMistake[] {
  const real = (skill.mistakes ?? []).filter((m) => m.type !== "slip" && m.type !== "technical");
  const lessons = new Set(real.map((m) => m.lessonId));
  return lessons.size > 1 ? real : [];
}

// ---------------------------------------------------------------------------
// From a finished game to the skills it practised
// ---------------------------------------------------------------------------

/**
 * The skills a game practised: the ones it was built for, or - for games made
 * before games named their skills - the skill its topic is.
 */
export function skillsOfGame(skills: Skill[], skillIds: string[] | undefined, topic: string): Skill[] {
  const named = (skillIds ?? []).map((id) => skills.find((s) => s.id === id)).filter((s): s is Skill => Boolean(s));
  if (named.length) return named;
  const byTopic = findSkill(skills, topic);
  return byTopic ? [byTopic] : [];
}

/** Every skill a game practised, with that game recorded on it. */
export function recordGame(skills: Skill[], skillIds: string[] | undefined, topic: string, p: Practice): Skill[] {
  const all = withIds(skills);
  const hit = new Set(skillsOfGame(all, skillIds, topic).map((s) => s.id));
  if (!hit.size) return skills;
  // One game on several skills: one attempt on each, and each entry names
  // the others so nobody adds them up as separate attempts.
  return all.map((s) =>
    hit.has(s.id) ? recordPractice(s, { ...p, sharedWith: [...hit].filter((id): id is string => Boolean(id) && id !== s.id) }) : s,
  );
}

// ---------------------------------------------------------------------------
// What a Smart Review practises
// ---------------------------------------------------------------------------

/**
 * Its part in the review: what still needs work, what to keep fresh, and what
 * the child knows - used somewhere new. Roughly half, a third and the rest.
 */
export type ReviewRole = "weak" | "consolidate" | "apply";
/**
 * `level` is how the review asks for it (F12-T02): recognition (pick from
 * options), recall (produce it with nothing to pick from) or application
 * (use it in their own words). Read from what the evidence says the learner
 * has already shown (evidence.ts), so practice moves on instead of repeating
 * the same kind of answer.
 */
export type ReviewPick = { skill: Skill; role: ReviewRole; level: PracticeLevel; why: string };

/** How many skills fit into a review of this length. */
export function reviewSize(minutes: number): number {
  return minutes <= 5 ? 2 : minutes <= 10 ? 3 : 4;
}

const ROLE_OF: Record<MemoryState, ReviewRole | null> = {
  not_assessed: null,
  learning: "weak",
  needs_review: "weak",
  improving: "consolidate",
  retained: "apply",
};

const SHORT = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });

const LEVEL_ORDER: PracticeLevel[] = ["recognition", "recall", "application"];

/**
 * A skill's part and level in a review, from the memory and the evidence.
 *
 * - "Use it somewhere new" only for a strength the evidence backs now: shown
 *   unaided, not contested by later games, not old. A tutor's "solid" with
 *   nothing behind it, help, contradiction or age makes it "keep it fresh"
 *   instead - retention is never taken on trust.
 * - Weak: at the level already shown (recognition when nothing is), never
 *   harder than recall. Keep it fresh: one level up from the highest shown;
 *   held back from "use it", it is checked from memory (recall) first.
 *   Use it: application.
 */
export function reviewPlan(skill: Skill, now: string): { role: ReviewRole; level: PracticeLevel; notes: string[] } {
  const a = assessSkill(skill, now);
  const notes: string[] = [];
  const usual: ReviewRole = ROLE_OF[memoryState(skill, now)] ?? "consolidate";
  let role = usual;
  if (a.mixed) notes.push("the tutor's word and the newest games disagree: checking");
  if (role === "apply") {
    if (a.state !== "demonstrated_strength") {
      role = "consolidate";
      notes.push("not yet shown unaided: kept fresh before using it somewhere new");
    } else if (a.uncertain) {
      role = "consolidate";
      notes.push("the evidence is old: checking before using it somewhere new");
    } else if (a.mixed) role = "consolidate";
  }
  const highest = LEVEL_ORDER.filter((l) => a.shown.includes(l)).at(-1);
  const up = (l: PracticeLevel | undefined) => (l ? LEVEL_ORDER[Math.min(LEVEL_ORDER.indexOf(l) + 1, 2)] : "recognition");
  const level: PracticeLevel =
    role === "apply"
      ? "application"
      : role === "weak"
        ? highest === "application" ? "recall" : (highest ?? "recognition")
        : // Held back from "use it": checked from memory first, not in their own words yet.
          usual === "apply" ? "recall" : up(highest);
  return { role, level, notes };
}

const LEVEL_WORD: Record<PracticeLevel, string> = {
  recognition: "by picking from options",
  recall: "from memory, nothing to pick from",
  application: "in their own words",
};

/** Why this skill, in a line the tutor can check against the evidence. */
export function whyPicked(skill: Skill, now: string): string {
  const parts: string[] = [];
  const last = (skill.evidence ?? []).filter((e) => e.source !== "lesson" && (e.total ?? 0) > 0).at(-1);
  if (last) parts.push(`${last.right}/${last.total} first go on ${SHORT.format(new Date(last.at))}`);
  else parts.push("not practised in homework yet");
  if (skill.reviewAt && skill.reviewAt <= now) parts.push("review due");
  const again = recurringMistakes(skill).length;
  if (again) parts.push(`${again} mistakes that keep coming back`);
  const plan = reviewPlan(skill, now);
  parts.push(...plan.notes, `practised ${LEVEL_WORD[plan.level]}`);
  return `${MEMORY_STATE_WORD[memoryState(skill, now)]}; ${parts.join("; ")}`;
}

const MEMORY_STATE_WORD: Record<MemoryState, string> = {
  not_assessed: "not assessed",
  learning: "still learning",
  needs_review: "needs review",
  improving: "improving",
  retained: "retained",
};

/**
 * The skills a review practises. Weak ones first (the overdue, then the ones
 * with the most mistakes), then improving ones due back, then solid ones to
 * use somewhere new. When a part is short - no weak skills at all, say - the
 * others fill it: there is always something worth going over. The tutor's own
 * choice, when given, is taken as it is.
 */
export function pickForReview(
  skills: Skill[],
  opts: { minutes: number; only?: string[]; now?: string; exclude?: Iterable<string> },
): ReviewPick[] {
  const now = opts.now ?? new Date().toISOString();
  const skip = new Set(opts.exclude ?? []);
  const all = withIds(skills);
  if (opts.only?.length) {
    return opts.only
      .map((id) => all.find((s) => s.id === id))
      .filter((s): s is Skill => Boolean(s))
      .map((s) => {
        const { role, level } = reviewPlan(s, now);
        return { skill: s, role, level, why: whyPicked(s, now) };
      });
  }
  const n = reviewSize(opts.minutes);
  const overdue = (s: Skill) => (s.reviewAt && s.reviewAt <= now ? 0 : 1);
  const stale = (s: Skill) => s.lastPracticed ?? s.lastSeen;
  const plans = new Map(all.map((s) => [s.id!, reviewPlan(s, now)]));
  const pool = (role: ReviewRole) =>
    all
      .filter((s) => !skip.has(s.id!) && memoryState(s, now) !== "not_assessed" && plans.get(s.id!)!.role === role)
      .sort(
        (a, b) =>
          overdue(a) - overdue(b) ||
          (role === "weak" ? (b.mistakes?.length ?? 0) - (a.mistakes?.length ?? 0) : 0) ||
          stale(a).localeCompare(stale(b)),
      );
  const pools: Record<ReviewRole, Skill[]> = { weak: pool("weak"), consolidate: pool("consolidate"), apply: pool("apply") };
  const want: Record<ReviewRole, number> = { weak: Math.ceil(n * 0.5), consolidate: Math.round(n * 0.3), apply: 0 };
  want.apply = Math.max(0, n - want.weak - want.consolidate);

  const picks: ReviewPick[] = [];
  const take = (role: ReviewRole, count: number, as: ReviewRole = role) => {
    for (const s of pools[role]) {
      if (count <= 0 || picks.length >= n) break;
      if (picks.some((p) => p.skill.id === s.id)) continue;
      // Filling a short part with another kind of skill keeps that skill's own level.
      picks.push({ skill: s, role: as, level: plans.get(s.id!)!.level, why: whyPicked(s, now) });
      count--;
    }
  };
  take("weak", want.weak);
  take("consolidate", want.consolidate);
  take("apply", want.apply);
  // Short somewhere: fill from the rest, in the same order of need.
  for (const role of ["weak", "consolidate", "apply"] as const) take(role, n - picks.length);
  const order: Record<ReviewRole, number> = { weak: 0, consolidate: 1, apply: 2 };
  return picks.sort((a, b) => order[a.role] - order[b.role]);
}
