import type {
  AssessmentType,
  Assistance,
  ExerciseKind,
  LearningState,
  MistakeType,
  Skill,
  SkillEvidence,
  SkillMistake,
} from "./types";

/**
 * What a skill's evidence says, by fixed rules (F02 LE-04, LE-05, LE-07).
 *
 * The record keeps what happened (memory.ts writes it); this file reads it.
 * Pure and deterministic: the same evidence under the same RULES_VERSION
 * always gives the same state, and a rule change never rewrites a record -
 * it is just read again. No percentage is ever shown; shares below are only
 * compared with fixed bars.
 *
 * The thresholds are working values chosen to match the bars memory.ts
 * already uses. They are not calibrated: F02 acceptance asks for them to be
 * checked against tutor judgement on a fictional fixture set before release.
 * Change any of them and RULES_VERSION goes up.
 */
export const RULES_VERSION = 1;

/** Fewer marked rounds than this in one game say nothing (as memory.ts). */
const MIN_ROUNDS = 2;
/** A first-go share at or above this is doing it (the bar that pushes review out). */
const SUCCESS_SHARE = 0.8;
/** Below this the game shows difficulty (the bar that brings review back). */
const DIFFICULTY_SHARE = 0.5;
/** Games need to agree at least this often to say anything: one game is not proof. */
const MIN_GAMES = 2;
/** Only the newest games after the tutor's last word count, so newer evidence can resolve older. */
const RECENT_GAMES = 3;
/** Shown again at least this long after it was first shown unaided: retained. */
const RETENTION_DAYS = 7;
/** Newest evidence older than this: the state stands but is marked uncertain, never lowered. */
const STALE_DAYS = 60;

const DAY = 86_400_000;

// ---------------------------------------------------------------------------
// What an activity asks of the learner
// ---------------------------------------------------------------------------

/**
 * Each game kind's level, decided by what is on the screen, not by how it
 * went. Picking from options is recognition; producing it with nothing to
 * pick from is recall; saying something of one's own is application.
 */
export const KIND_ASSESSMENT: Record<ExerciseKind, AssessmentType> = {
  choose: "recognition",
  words: "recognition",
  catch: "recognition",
  questions: "recognition",
  // "Remember the last story" is still multiple choice.
  recall: "recognition",
  // Putting given events in order: everything to choose from is there.
  order: "recognition",
  kindness: "recognition",
  // The words are given, but the sentence has to be built from memory.
  build: "recall",
  // Said aloud from a model line: produced, but not the learner's own.
  repeat: "recall",
  dialogue: "recall",
  // Their own answer to an open question.
  speak: "application",
};

/**
 * The level of one piece of evidence. A lesson is the tutor's observation.
 * An older game with no kind is taken as the weakest level: it can never
 * prove more than it shows.
 */
export function assessmentOf(e: SkillEvidence): AssessmentType {
  if (e.assessment) return e.assessment;
  if (isObservation(e)) return "observation";
  return e.kind ? KIND_ASSESSMENT[e.kind] : "recognition";
}

/**
 * Whether the learner had help. Homework at home is unknown - nobody saw. A
 * lesson the tutor marked solid is independent: "solid" is accepted only
 * when the tutor's words show the student doing it unaided (skills.ts).
 */
export function assistanceOf(e: SkillEvidence): Assistance {
  if (e.assistance && e.assistance !== "unknown") return e.assistance;
  if (isObservation(e) && e.status === "solid") return "independent";
  return "unknown";
}

/**
 * The tutor's own word: a lesson's accepted status, or a status the tutor
 * corrected later on the student page (memoryPolicy.ts). Both are read the
 * same way; a correction is simply the newer observation.
 */
export function isObservation(e: Pick<SkillEvidence, "source">): boolean {
  return e.source === "lesson" || e.source === "tutor";
}

/**
 * One activity, whichever skills it was recorded on: a lesson, one game in one
 * homework, or one check on one lesson card played live (whichever version of
 * it, and however often it is recorded again after a correction).
 */
export function activityOf(e: Pick<SkillEvidence, "at" | "source" | "lessonId" | "kind"> & Partial<Pick<SkillEvidence, "live">>): string {
  if (e.source === "tutor") return `tutor:${e.at}`;
  if (e.source === "live") return `live:${e.live?.cardId ?? e.lessonId}:${e.live?.checkId ?? e.kind ?? ""}`;
  return e.source === "lesson" ? `lesson:${e.lessonId}` : `${e.source}:${e.lessonId}:${e.kind ?? ""}`;
}

// ---------------------------------------------------------------------------
// Mistakes
// ---------------------------------------------------------------------------

const norm = (text: string) => text.toLowerCase().replace(/[^a-z0-9' ]+/g, " ").replace(/\s+/g, " ").trim();

/** What a mistake was about: the right form when known, else the question. */
const itemOf = (m: SkillMistake) => norm(m.correct || m.asked);

/** The activity a mistake came from, matching activityOf for games. */
const mistakeActivity = (m: SkillMistake) => `${m.lessonId}:${m.kind ?? ""}`;

/**
 * Why a mistake was made, where code can tell:
 * - technical: no real answer arrived ("(nothing)" - an option that does not
 *   exist; "(nothing heard)");
 * - knowledge gap: the same item went wrong in two or more activities - not
 *   an accident;
 * - unclear: everything else, spoken answers included, since the recogniser
 *   may have misheard. "Slip" is only ever set by the tutor.
 */
export function mistakeType(skill: Pick<Skill, "mistakes">, m: SkillMistake): MistakeType {
  if (m.type) return m.type;
  if (/^\(nothing( heard)?\)$/.test(m.answered.trim())) return "technical";
  const item = itemOf(m);
  if (item) {
    const where = new Set((skill.mistakes ?? []).filter((x) => itemOf(x) === item).map(mistakeActivity));
    if (where.size > 1) return "knowledge_gap";
  }
  return "unclear";
}

/** Every mistake with its type, newest last: the history is never dropped. */
export function classifiedMistakes(skill: Pick<Skill, "mistakes">): (SkillMistake & { type: MistakeType })[] {
  return (skill.mistakes ?? []).map((m) => ({ ...m, type: mistakeType(skill, m) }));
}

/** Mistakes that keep coming back on the same item: knowledge gaps, by item. */
export function recurringByItem(skill: Pick<Skill, "mistakes">): { item: string; mistakes: SkillMistake[] }[] {
  const out = new Map<string, SkillMistake[]>();
  for (const m of classifiedMistakes(skill)) {
    if (m.type !== "knowledge_gap") continue;
    const key = itemOf(m);
    out.set(key, [...(out.get(key) ?? []), m]);
  }
  return [...out].map(([item, mistakes]) => ({ item, mistakes }));
}

// ---------------------------------------------------------------------------
// Reading the evidence
// ---------------------------------------------------------------------------

type Outcome = "success" | "partial" | "difficulty";

/** One activity, as the rules read it. The record itself is left as it was. */
export type Reading = {
  at: string;
  activity: string;
  source: SkillEvidence["source"];
  assessment: AssessmentType;
  assistance: Assistance;
  /** Null: too little to say either way (a game with under MIN_ROUNDS marked). */
  outcome: Outcome | null;
  /** The tutor's lesson word, or a learner using it unaided in an open task. */
  anchor: boolean;
  /** Uncertain, missing or conflicting (F02-T04): listed, never read for the state. */
  unreliable?: true;
};

function gameOutcome(right: number, total: number, assistance: Assistance): Outcome | null {
  if (total < MIN_ROUNDS) return null;
  const share = right / total;
  // Right with help is partly right: it shows something, not that they can alone.
  if (share >= SUCCESS_SHARE) return assistance === "assisted" ? "partial" : "success";
  return share < DIFFICULTY_SHARE ? "difficulty" : "partial";
}

const LESSON_OUTCOME: Record<NonNullable<SkillEvidence["status"]>, Outcome> = {
  struggling: "difficulty",
  improving: "partial",
  solid: "success",
};

/**
 * The skill's evidence, one reading per activity, oldest first.
 *
 * - The same activity recorded twice counts once (the newest copy).
 * - One activity recorded on several skills counts once on each: a game on
 *   "past simple" and "irregular verbs" is one attempt at each, never two at
 *   either (sharedWith says which others it touched).
 * - A round whose answer never arrived (a technical mistake) is taken out of
 *   the total here, so it is neither right nor wrong. The stored numbers stay.
 * - A skill from before evidence was kept is read as the tutor's status, once.
 */
export function readEvidence(skill: Skill): Reading[] {
  const evidence = skill.evidence ?? [];
  const latest = new Map<string, SkillEvidence>();
  for (const e of evidence) latest.set(activityOf(e), e);

  const technical = new Map<string, number>();
  for (const m of skill.mistakes ?? []) {
    if (mistakeType(skill, m) !== "technical") continue;
    technical.set(mistakeActivity(m), (technical.get(mistakeActivity(m)) ?? 0) + 1);
  }

  const readings: Reading[] = [...latest].map(([activity, e]) => {
    const assessment = assessmentOf(e);
    const assistance = assistanceOf(e);
    // Uncertain, missing or conflicting evidence is kept and listed, but says
    // nothing either way (F02-T04). Older records have no such mark.
    if (e.reliability && e.reliability !== "reliable") {
      return { at: e.at, activity, source: e.source, assessment, assistance, outcome: null, anchor: false, unreliable: true };
    }
    if (isObservation(e)) {
      const outcome = e.status ? LESSON_OUTCOME[e.status] : null;
      return { at: e.at, activity, source: e.source, assessment, assistance, outcome, anchor: outcome !== null };
    }
    const lost = e.kind ? (technical.get(`${e.lessonId}:${e.kind}`) ?? 0) : 0;
    const total = Math.max(0, (e.total ?? 0) - lost);
    const outcome = gameOutcome(e.right ?? 0, total, assistance);
    const anchor = assessment === "application" && assistance === "independent" && outcome !== null;
    return { at: e.at, activity, source: e.source, assessment, assistance, outcome, anchor };
  });

  if (!evidence.some((e) => e.source === "lesson") && skill.lessonIds.length) {
    readings.push({
      at: skill.lastSeen,
      activity: "lesson:legacy",
      source: "lesson",
      assessment: "observation",
      assistance: skill.status === "solid" ? "independent" : "unknown",
      outcome: LESSON_OUTCOME[skill.status],
      anchor: true,
    });
  }
  // Stable order whatever order the record was in: same evidence, same answer.
  return readings.sort((a, b) => a.at.localeCompare(b.at) || a.activity.localeCompare(b.activity));
}

// ---------------------------------------------------------------------------
// The state
// ---------------------------------------------------------------------------

export type Assessment = {
  state: LearningState;
  rulesVersion: number;
  /** Shown unaided, then shown again at least RETENTION_DAYS later. */
  retained: boolean;
  /** The newest evidence is old: it may no longer hold, either way. */
  uncertain: boolean;
  /** "Developing" because the tutor saw it done with help: never read as alone. */
  helped: boolean;
  /**
   * The tutor's newest word and the games after it disagree, enough to move
   * the state. The state says where it landed; this says it is contested, so
   * a reader checks before building on it.
   */
  mixed: boolean;
  /** Levels the learner has succeeded at. The tutor's "solid" is application. */
  shown: Exclude<AssessmentType, "observation">[];
  /** Activities that said something, each counted once. */
  counted: number;
  /** One line for the tutor: why this state. */
  why: string;
};

const LEVELS = ["recognition", "recall", "application"] as const;

/**
 * Where the skill stands, from its evidence alone. In order:
 *
 * 1. Nothing recorded: insufficient evidence.
 * 2. The anchor is the newest tutor observation (or unaided open use). Games
 *    after it can move it one way only when MIN_GAMES of the newest
 *    RECENT_GAMES agree: two good games resolve "needs practice" to
 *    "developing"; two poor ones take "solid" down to "developing" and
 *    "coming along" to "needs practice". The history stays as it was.
 * 3. No anchor, games only: fewer than MIN_GAMES that say something is
 *    "introduced"; MIN_GAMES poor ones is "needs practice"; otherwise
 *    "developing". Games at home never reach "demonstrated strength": they
 *    are recognition or recall, with help unknown.
 *
 * Skipped rounds never count (they are not in `total`), and a homework not
 * played leaves no evidence at all: not doing it is a completion matter,
 * never a weakness. Age never lowers a state; it only sets `uncertain`.
 */
export function assessSkill(skill: Skill, now = new Date().toISOString()): Assessment {
  // Evidence nobody can vouch for is not read at all: not even as "met".
  const readings = readEvidence(skill).filter((r) => !r.unreliable);
  const scored = readings.filter((r) => r.outcome !== null);
  const base = { rulesVersion: RULES_VERSION, counted: scored.length, shown: shownLevels(scored) };
  const newest = readings.at(-1)?.at;
  const uncertain = Boolean(newest && Date.parse(now) - Date.parse(newest) > STALE_DAYS * DAY);
  const done = (state: LearningState, why: string, helped = false, mixed = false): Assessment => ({
    ...base,
    state,
    why,
    uncertain,
    helped,
    mixed,
    retained: state === "demonstrated_strength" && retainedIn(scored),
  });

  if (!readings.length) return done("insufficient_evidence", "nothing recorded yet");

  const anchor = scored.filter((r) => r.anchor).at(-1);
  const after = scored.filter((r) => !r.anchor && (!anchor || r.at > anchor.at)).slice(-RECENT_GAMES);
  const wins = after.filter((r) => r.outcome === "success").length;
  const troubles = after.filter((r) => r.outcome === "difficulty").length;

  if (anchor) {
    const by = isObservation(anchor) ? "the tutor" : "an open task";
    if (anchor.outcome === "success" && anchor.assistance === "independent") {
      return troubles >= MIN_GAMES
        ? done("developing", `shown unaided by ${by}, but ${troubles} later games went poorly`, false, true)
        : done("demonstrated_strength", `shown unaided by ${by}${wins ? `; ${wins} later games agree` : ""}`);
    }
    if (anchor.outcome === "difficulty") {
      return wins >= MIN_GAMES
        ? done("developing", `difficulty seen by ${by}; ${wins} later games went well`, false, true)
        : done("needs_practice", `difficulty seen by ${by}`);
    }
    return troubles >= MIN_GAMES
      ? done("needs_practice", `partly there by ${by}, then ${troubles} games went poorly`, false, true)
      : done(
          "developing",
          anchor.outcome === "success" ? `shown by ${by}, with help` : `partly there by ${by}`,
          anchor.assistance === "assisted",
        );
  }

  if (after.length < MIN_GAMES) return done("introduced", after.length ? "practised once: not enough to say" : "met, not yet assessed");
  if (troubles >= MIN_GAMES) return done("needs_practice", `${troubles} of the last ${after.length} games went poorly`);
  return done("developing", `last ${after.length} games: ${wins} went well, ${troubles} poorly; not yet seen unaided in an open task`);
}

function shownLevels(scored: Reading[]): Assessment["shown"] {
  const won = scored.filter((r) => r.outcome === "success");
  const level = (r: Reading) => (r.assessment === "observation" ? (r.assistance === "independent" ? "application" : null) : r.assessment);
  return LEVELS.filter((l) => won.some((r) => level(r) === l));
}

/**
 * Retention is performance over time, not another kind of game: shown
 * unaided, then shown again - by recall or open use, not by picking from
 * options, and not with help - at least RETENTION_DAYS later.
 */
function retainedIn(scored: Reading[]): boolean {
  const first = scored.find((r) => r.outcome === "success" && r.assistance === "independent");
  if (!first) return false;
  const from = Date.parse(first.at) + RETENTION_DAYS * DAY;
  return scored.some(
    (r) => r.outcome === "success" && r.assessment !== "recognition" && r.assistance !== "assisted" && Date.parse(r.at) >= from,
  );
}

/** The five states, without the detail: for lists and labels. */
export function learningState(skill: Skill, now?: string): LearningState {
  return assessSkill(skill, now).state;
}
