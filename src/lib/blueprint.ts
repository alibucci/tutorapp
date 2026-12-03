import { randomUUID } from "crypto";
import { z } from "zod";
import { RawSupport, cleanSupport, supportLines } from "./differentiation";
import { ageGroup, type Learner } from "./learnerContext";
import { CONCEPTS, conceptOf } from "./taxonomy";
import {
  ACTIVITY_TYPES,
  type ActivityType,
  type BlueprintActivity,
  type BlueprintLearner,
  type BlueprintObjective,
  type LessonBlueprint,
  type LessonBrief,
  type PracticeLevel,
  type Slide,
} from "./types";

/**
 * The lesson blueprint (F03 LD-02, LD-05): what one lesson sets out to teach
 * and how, decided before any slide is written. The slides and sheets are
 * then written from it (lessonPlan.ts), and the plan check reads its
 * objectives and activities by id (coverage.ts).
 *
 * The model proposes; this file holds it to the rules code can check: ids
 * unique and stable across rebuilds, every activity tied to an objective,
 * every objective with an activity, the core activities fitting the lesson's
 * minutes, extensions marked. What it cannot fix it says, in plain words, in
 * `issues` for the tutor - never silently.
 *
 * A blueprint is planned content. Nothing here is evidence that anything was
 * taught or learnt. Pure (no store, no model), so the tests run it as it is.
 */

// ---------------------------------------------------------------------------
// What the model is asked for
// ---------------------------------------------------------------------------

const LEVELS = ["recognition", "recall", "application"] as const;

/** The longest topic a card takes (planShared.ts TOPIC_MAX): the plan echoes it back. */
export const BLUEPRINT_TOPIC_MAX = 120;

/**
 * Text cut to `max` characters at a word boundary, the cut marked with "…".
 * Wording a little over a limit is kept rather than failing the whole plan
 * (F04-T06, H019): one long goal used to throw the lesson plan away.
 */
export function clip(text: string | undefined, max: number): string {
  const t = (text ?? "").trim().replace(/\s+/g, " ");
  if (t.length <= max) return t;
  const room = t.slice(0, max - 1);
  const space = room.lastIndexOf(" ");
  return `${(space > max * 0.6 ? room.slice(0, space) : room).replace(/[\s,;:.\-–—]+$/, "")}…`;
}

/** A string field the model may overrun: shown to it with its limit, cut to it when read. */
function fits(max: number, min = 0) {
  return z.preprocess((v) => (typeof v === "string" ? clip(v, max) : v), z.string().min(min).max(max));
}

/** Clipped text marks: anything ending in "…" was cut to fit (clip). */
export function wasClipped(text: string | undefined): boolean {
  return Boolean(text?.endsWith("…"));
}

const RawObjective = z.object({
  id: z
    .string()
    .max(40)
    .catch("")
    .describe('The earlier id when this objective stays from the earlier version; a new one gets "n1", "n2"...'),
  text: fits(200, 5).describe("What the learners will be able to do by the end, concrete and checkable"),
  skill: fits(60).catch("").describe('The skill it builds, by name: "Past simple"'),
  concept: z.string().max(60).catch("").describe("The id of a listed concept when the skill is one of them, else empty"),
  review: z.boolean().catch(false).describe("Going back over something from the practice record, not new learning"),
});

const RawActivity = z.object({
  id: z.string().max(40).catch("").describe('The earlier id when this activity stays; a new one gets "a1", "a2"...'),
  type: z.enum(ACTIVITY_TYPES).catch("independent_practice"),
  title: fits(80, 2),
  minutes: z.number().catch(0).describe("Whole minutes, explaining, answers and feedback included"),
  objectives: z.array(z.string().max(40)).catch([]).describe("The ids of the objectives it serves"),
  instructions: fits(900, 5).describe("For the tutor: what to do and say"),
  materials: z
    .preprocess((v) => (Array.isArray(v) ? v.slice(0, 6) : v), z.array(fits(60)).max(6))
    .catch([])
    .describe('What it needs: "slides", "word cards", "a ball"'),
  differentiation: fits(400).catch("").describe("Support for whoever needs it and a step up for whoever is ready"),
  check: fits(240).catch("").describe("How the tutor sees it was understood, or empty"),
  practice: z.enum(LEVELS).nullable().catch(null).describe("recognition, recall or application, or null"),
  optional: z.boolean().catch(false).describe("An extension, only if there is time"),
  ifShort: fits(160).catch("").describe("How to shorten or skip it if time runs short"),
  // A broken entry is dropped on its own, not the whole list with it.
  support: z
    .array(RawSupport.nullable().catch(null))
    .catch([])
    .optional()
    .describe("Groups only: per-learner support inside this activity, by letter; leave out for one learner"),
});

export { RawActivity };
export type RawActivityT = z.infer<typeof RawActivity>;

/** A list the model may make too long: the first `max` are kept. */
function upTo<T extends z.ZodType>(item: T, max: number, min = 0) {
  return z.preprocess((v) => (Array.isArray(v) ? v.slice(0, max) : v), z.array(item).min(min).max(max));
}

export const BlueprintSchema = z.object({
  topic: fits(BLUEPRINT_TOPIC_MAX, 2),
  // A "word" too long to be one is dropped, not cut: half a phrase teaches nothing.
  words: z.preprocess(
    (v) => (Array.isArray(v) ? v.filter((w) => typeof w !== "string" || w.trim().length <= 24).slice(0, 6) : v),
    z.array(z.string().trim().min(1).max(24)).min(3).max(6),
  ),
  goal: fits(140, 5),
  approach: fits(240).catch("").describe("One line: why this way of teaching suits these learners"),
  objectives: upTo(RawObjective, 6, 1),
  skills: upTo(fits(60), 6).catch([]),
  prerequisites: upTo(fits(120), 5).catch([]),
  activities: upTo(RawActivity, 14, 1),
});

export type RawBlueprint = z.infer<typeof BlueprintSchema>;

// ---------------------------------------------------------------------------
// Timing (LD-05)
// ---------------------------------------------------------------------------

/** Changing from one activity to the next: settling, handing out, a word of instruction. */
export const TRANSITION_MINUTES = 0.5;
/** Shorter than this is not an activity, just a moment of one. */
const MIN_ACTIVITY = 2;
const MAX_ACTIVITY = 30;
/** Planned this far under the lesson, the tutor is told how much time is free. */
const UNDER_SHARE = 0.75;
const MAX_EXTENSIONS = 3;

/** The minutes a lesson has for its core activities, after the changes between them. */
export function activityBudget(minutes: number, coreCount: number): number {
  return Math.max(MIN_ACTIVITY, Math.floor(minutes - TRANSITION_MINUTES * Math.max(0, coreCount - 1)));
}

/** The planned length of the core activities, changes included. Extensions are not counted. */
export function plannedMinutes(activities: Pick<BlueprintActivity, "minutes" | "optional">[]): number {
  const core = activities.filter((a) => !a.optional);
  return core.reduce((n, a) => n + a.minutes, 0) + TRANSITION_MINUTES * Math.max(0, core.length - 1);
}

/** A model's estimate as whole minutes, or a default when it gave none that makes sense. */
function wholeMinutes(m: number): number {
  if (!Number.isFinite(m) || m <= 0) return 5;
  return Math.min(MAX_ACTIVITY, Math.max(1, Math.round(m)));
}

/**
 * The core activities fitted to the lesson. Too long: every core activity is
 * cut in proportion (none below MIN_ACTIVITY), and the minutes the rounding
 * left over go to the longest. Still too long - too many activities for the
 * time - is said, not hidden. Much too short is said too: the estimates are
 * the model's guidance, and stretching them would only pretend.
 */
export function fitTiming<T extends Pick<BlueprintActivity, "minutes" | "optional" | "title">>(
  activities: T[],
  minutes: number,
): { activities: T[]; issues: string[] } {
  const issues: string[] = [];
  let out = activities.map((a) => ({ ...a, minutes: wholeMinutes(a.minutes) }));
  if (out.length && out.every((a) => a.optional)) {
    // Nothing left to teach in the time: the extensions are the lesson.
    out = out.map((a) => ({ ...a, optional: false }));
  }
  // A few extensions are a choice for the tutor; many are a second lesson.
  let extensions = 0;
  out = out.filter((a) => !a.optional || ++extensions <= MAX_EXTENSIONS);

  const core = out.filter((a) => !a.optional);
  const budget = activityBudget(minutes, core.length);
  const sum = core.reduce((n, a) => n + a.minutes, 0);
  if (sum > budget) {
    const scaled = new Map(core.map((a) => [a, Math.max(MIN_ACTIVITY, Math.floor((a.minutes * budget) / sum))]));
    let total = [...scaled.values()].reduce((n, m) => n + m, 0);
    // Rounding down leaves a minute or two: to the longest first.
    const longest = [...core].sort((a, b) => b.minutes - a.minutes);
    for (let i = 0; total < budget && longest.length; i = (i + 1) % longest.length) {
      scaled.set(longest[i], scaled.get(longest[i])! + 1);
      total++;
    }
    out = out.map((a) => (scaled.has(a) ? { ...a, minutes: scaled.get(a)! } : a));
    if (total > budget) {
      issues.push(
        `Planned ${Math.ceil(plannedMinutes(out))} minutes for a ${minutes}-minute lesson: too many activities for the time. Use "if short" to cut.`,
      );
    } else {
      issues.push(`The activities were planned at ${sum} minutes; cut in proportion to fit ${minutes} minutes.`);
    }
  } else if (sum < budget * UNDER_SHARE) {
    const free = Math.floor(minutes - plannedMinutes(out));
    issues.push(
      out.some((a) => a.optional)
        ? `About ${free} minutes are free: the extensions can fill them.`
        : `About ${free} minutes are free: there is room for more practice.`,
    );
  }
  return { activities: out, issues };
}

// ---------------------------------------------------------------------------
// Ids that stay put (LD-02, LD-07)
// ---------------------------------------------------------------------------

const norm = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

export type NewId = (kind: "o" | "a") => string;
const randomId: NewId = (kind) => `${kind}-${randomUUID().slice(0, 8)}`;

type Prior = { id: string; key: string; concept?: string };

/**
 * The id an item keeps. The earlier id the model said it is, when there was
 * such an id and nothing has taken it yet; else the earlier item with the
 * same words, or the only earlier one on the same listed concept; else a new
 * id, never one used before - an old objective's id never comes to mean
 * something else.
 */
function settleId(
  claimed: string,
  item: { key: string; concept?: string },
  prior: Prior[],
  taken: Set<string>,
  kind: "o" | "a",
  newId: NewId,
): string {
  const free = prior.filter((p) => !taken.has(p.id));
  // Reworded but on the same listed concept counts only when one earlier item had it.
  const sameConcept = item.concept ? free.filter((p) => p.concept === item.concept) : [];
  const match =
    free.find((p) => p.id === claimed) ??
    free.find((p) => p.key === item.key) ??
    (sameConcept.length === 1 ? sameConcept[0] : undefined);
  let id = match?.id;
  while (!id || taken.has(id)) id = newId(kind);
  taken.add(id);
  return id;
}

// ---------------------------------------------------------------------------
// Cleaning a blueprint
// ---------------------------------------------------------------------------

const list = (items: string[], max: number, len: number) =>
  [...new Set(items.map((i) => clip(i, len)).filter(Boolean))].slice(0, max);

const OBJECTIVES_MAX = 5;

export type CleanOptions = {
  minutes: number;
  /** The version this replaces, if any: its ids are kept for what stays. */
  previous?: LessonBlueprint;
  /** Some learner's record shows a skill picked out but not yet produced. */
  needsProduction?: boolean;
  /** No practice record was sent: nothing in it can be review of the record. */
  noRecord?: boolean;
  wish?: string;
  now?: string;
  newId?: NewId;
  /** A group's learner letters (differentiation.ts); absent for one learner. */
  learners?: BlueprintLearner[];
  pitch?: LessonBlueprint["pitch"];
};

/**
 * The model's blueprint as it may be stored. Throws only when nothing usable
 * is left (no objective with an activity): the build then fails and the
 * card keeps what it had.
 */
export function cleanBlueprint(raw: RawBlueprint, opts: CleanOptions): LessonBlueprint {
  const newId = opts.newId ?? randomId;
  const issues: string[] = [];
  const prev = opts.previous;

  // Objectives: trimmed, no repeats, a concept only when it is on the list.
  const taken = new Set<string>();
  const priorObjectives: Prior[] = (prev?.objectives ?? []).map((o) => ({ id: o.id, key: norm(o.text), concept: o.concept }));
  const byRaw = new Map<string, string>();
  const objectives: BlueprintObjective[] = [];
  for (const o of raw.objectives) {
    const text = clip(o.text, 200);
    if (!text || objectives.some((x) => norm(x.text) === norm(text))) continue;
    if (objectives.length >= OBJECTIVES_MAX) break;
    const skill = clip(o.skill, 60);
    // The model's concept id when it is a real one; else the skill's name on the list; else none.
    const concept = CONCEPTS.find((c) => c.id === o.concept.trim()) ?? (skill ? conceptOf(skill) : undefined);
    const id = settleId(o.id.trim(), { key: norm(text), concept: concept?.id }, priorObjectives, taken, "o", newId);
    if (o.id.trim() && !byRaw.has(o.id.trim())) byRaw.set(o.id.trim(), id);
    objectives.push({
      id,
      text,
      ...(skill && { skill }),
      ...(concept && { concept: concept.id, domain: concept.domain }),
      ...(o.review && !opts.noRecord && { review: true }),
    });
  }

  // Activities: tied to objectives that exist, or dropped.
  const priorActivities: Prior[] = (prev?.activities ?? []).map((a) => ({ id: a.id, key: norm(a.title) }));
  const known = new Set(objectives.map((o) => o.id));
  const drafts: BlueprintActivity[] = [];
  for (const a of raw.activities) {
    const title = clip(a.title, 80);
    const instructions = clip(a.instructions, 900);
    if (!title || !instructions) continue;
    let refs = [...new Set(a.objectives.map((r) => byRaw.get(r.trim()) ?? r.trim()).filter((r) => known.has(r)))];
    // One objective in the lesson: anything in it serves that one.
    if (!refs.length && objectives.length === 1) refs = [objectives[0].id];
    if (!refs.length) {
      issues.push(`"${title}" was left out: it did not serve any of the lesson's objectives.`);
      continue;
    }
    const id = settleId(a.id.trim(), { key: norm(title) }, priorActivities, taken, "a", newId);
    const differentiation = clip(a.differentiation, 400);
    const check = clip(a.check, 240);
    const ifShort = clip(a.ifShort, 160);
    const support = cleanSupport(a.support?.filter((x) => x !== null), opts.learners);
    drafts.push({
      id,
      type: (ACTIVITY_TYPES as readonly string[]).includes(a.type) ? (a.type as ActivityType) : "independent_practice",
      title,
      minutes: a.minutes,
      objectives: refs,
      instructions,
      materials: list(a.materials, 6, 60),
      ...(differentiation && { differentiation }),
      ...(check && { check }),
      ...(a.practice && { practice: a.practice as PracticeLevel }),
      ...(a.optional && { optional: true }),
      ...(ifShort && { ifShort }),
      ...(support.length && { support }),
    });
  }

  const fitted = fitTiming(drafts, opts.minutes);
  const activities = fitted.activities;

  // Every objective needs a core activity; one only in an extension is said.
  const kept: BlueprintObjective[] = [];
  for (const o of objectives) {
    const serving = activities.filter((a) => a.objectives.includes(o.id));
    if (!serving.length) {
      issues.push(`The objective "${o.text}" was left out: no activity worked on it.`);
      continue;
    }
    if (serving.every((a) => a.optional)) issues.push(`"${o.text}" is only in an extension: it may not be reached.`);
    if (!serving.some((a) => a.check)) issues.push(`No check of understanding for "${o.text}": ask a question that shows it.`);
    kept.push(o);
  }
  if (!kept.length || !activities.some((a) => !a.optional)) {
    throw new Error("The lesson plan came back without objectives and activities that fit together. Try again.");
  }
  const keptIds = new Set(kept.map((o) => o.id));
  const tied = activities.map((a) => ({ ...a, objectives: a.objectives.filter((r) => keptIds.has(r)) }));

  // Picked out but not yet produced: the lesson should ask for production (LD-04, T03).
  if (opts.needsProduction && !tied.some((a) => !a.optional && (a.practice === "recall" || a.practice === "application"))) {
    issues.push("The practice record shows words or forms picked out but not yet produced, and no activity asks the learners to produce them.");
  }

  const approach = clip(raw.approach, 240);
  return {
    version: (prev?.version ?? 0) + 1,
    minutes: opts.minutes,
    approach,
    objectives: kept,
    skills: list(raw.skills.length ? raw.skills : kept.map((o) => o.skill ?? ""), 6, 60),
    prerequisites: list(raw.prerequisites, 5, 120),
    activities: tied,
    ...((fitted.issues.length || issues.length) && { issues: [...fitted.issues, ...issues] }),
    madeAt: opts.now ?? new Date().toISOString(),
    ...(opts.wish && { wish: clip(opts.wish, 400) }),
    ...(opts.learners?.length && { learners: opts.learners }),
    ...(opts.pitch && { pitch: opts.pitch }),
  };
}

// ---------------------------------------------------------------------------
// Versions
// ---------------------------------------------------------------------------

const HISTORY_MAX = 3;

/**
 * The history after `replaced` gives way to a new version: the newest few,
 * and every approved one however old - an approved outline is the tutor's
 * decision, never dropped by a rebuild.
 */
export function keepHistory(history: LessonBlueprint[] | undefined, replaced: LessonBlueprint | undefined): LessonBlueprint[] | undefined {
  const all = [...(history ?? []), ...(replaced ? [replaced] : [])];
  if (!all.length) return undefined;
  const recent = new Set(all.slice(-HISTORY_MAX));
  return all.filter((b) => recent.has(b) || b.approvedAt);
}

// ---------------------------------------------------------------------------
// What the rest of the build reads from it
// ---------------------------------------------------------------------------

/**
 * The review lines a card shows (PlanCard.review), from the blueprint's
 * review objectives: where it is worked in, and what.
 */
export function reviewLines(bp: LessonBlueprint): string[] {
  return bp.objectives
    .filter((o) => o.review)
    .map((o) => {
      const first = bp.activities.find((a) => a.objectives.includes(o.id));
      return first ? `${first.title}: ${o.text}` : o.text;
    });
}

/**
 * Whether any learner's record shows something recognised but not yet
 * produced: weak or coming along, shown only at recognition.
 */
export function needsProduction(learners: Pick<Learner, "memory">[]): boolean {
  return learners.some((l) =>
    [...(l.memory?.weak ?? []), ...(l.memory?.along ?? [])].some(
      (p) => p.shown?.includes("recognition") && !p.shown.includes("recall") && !p.shown.includes("application"),
    ),
  );
}

/** The most slides a lesson of this length is given: about one per two and a half minutes. */
export function slidesMax(minutes: number): number {
  return Math.min(24, Math.round(minutes / 2.5) + 2);
}

/** The blueprint as the materials step reads it: the design to write slides for. */
export function describeBlueprint(bp: LessonBlueprint): string {
  const objectives = bp.objectives.map((o) => `${o.id}: ${o.text}${o.review ? " (review)" : ""}`);
  const activities = bp.activities.map((a) =>
    [
      `${a.id} [${a.type}${a.optional ? ", extension - only if there is time" : ""}] ${a.title}, ${a.minutes} min, for ${a.objectives.join(", ")}`,
      `  Tutor: ${a.instructions}`,
      a.differentiation ? `  Differentiation: ${a.differentiation}` : "",
      a.check ? `  Check: ${a.check}` : "",
      ...supportLines(a.support).map((l) => `  ${l}`),
      a.materials.length ? `  Needs: ${a.materials.join(", ")}` : "",
    ]
      .filter(Boolean)
      .join("\n"),
  );
  return [
    `THE LESSON'S DESIGN (${bp.minutes} minutes)`,
    bp.approach ? `Approach: ${bp.approach}` : "",
    `Objectives:\n${objectives.join("\n")}`,
    `Activities, in order:\n${activities.join("\n")}`,
  ]
    .filter(Boolean)
    .join("\n\n");
}

/**
 * The earlier version, for a rebuild: its ids, so what stays keeps them.
 * Only what the model needs to recognise an item.
 */
export function describePrevious(bp: LessonBlueprint): string {
  return [
    "The earlier version of this lesson's design. Keep an objective's or an activity's id when it stays (reworded is fine); a new one gets a new id:",
    ...bp.objectives.map((o) => `- objective ${o.id}: ${o.text}`),
    ...bp.activities.map((a) => `- activity ${a.id}: ${a.title}`),
  ].join("\n");
}

/** The concepts on the taxonomy list, for the model to file objectives under. */
export function describeConcepts(): string {
  return `Concepts on the list (id - name); use an id only when the skill is exactly that:\n${CONCEPTS.map((c) => `${c.id} - ${c.name}`).join("\n")}`;
}

/**
 * Who the lesson is for in one line of stage, for choosing how to teach:
 * the youngest decides for a group, as everywhere in the planner. Unknown
 * age is said as unknown.
 */
export function stageLine(learners: Pick<Learner, "age">[]): string {
  const ages = learners.map((l) => l.age).filter((a): a is number => typeof a === "number");
  if (!ages.length) return "Age group: not given - choose activities that work for a young learner and would not embarrass an older one.";
  const youngest = Math.min(...ages);
  const group = ageGroup(youngest);
  const word = group === "child" ? (youngest <= 7 ? "young children" : "children") : group === "teen" ? "teenagers" : "adults";
  return `Age group: ${word}${ages.length > 1 && ageGroup(Math.max(...ages)) !== group ? " (the group's ages vary; choose what works for the youngest without talking down to the oldest)" : ""}.`;
}

// ---------------------------------------------------------------------------
// The customized way in (F03-T05, LD-01): what the tutor sets for one lesson
// ---------------------------------------------------------------------------

export const BRIEF_MINUTES = { min: 15, max: 120 } as const;

/**
 * The tutor's brief as it may be stored: trimmed, cut to length, empty parts
 * left out. Undefined when nothing is left (a quick lesson); null when
 * something cannot be right.
 */
export function cleanBrief(input: unknown): LessonBrief | undefined | null {
  if (input === undefined || input === null) return undefined;
  if (typeof input !== "object" || Array.isArray(input)) return null;
  const raw = input as Record<string, unknown>;
  const out: LessonBrief = {};
  if (raw.objectives !== undefined) {
    if (!Array.isArray(raw.objectives) || raw.objectives.some((o) => typeof o !== "string")) return null;
    const objectives = list(raw.objectives as string[], OBJECTIVES_MAX, 160);
    if (objectives.length) out.objectives = objectives;
  }
  if (raw.minutes !== undefined && raw.minutes !== null && raw.minutes !== "") {
    const m = Number(raw.minutes);
    if (!Number.isInteger(m) || m < BRIEF_MINUTES.min || m > BRIEF_MINUTES.max) return null;
    out.minutes = m;
  }
  for (const key of ["activities", "instructions"] as const) {
    if (raw[key] === undefined) continue;
    if (typeof raw[key] !== "string") return null;
    const text = clip(raw[key] as string, 400);
    if (text) out[key] = text;
  }
  return Object.keys(out).length ? out : undefined;
}

// ---------------------------------------------------------------------------
// Outline review (F03-T05, LD-07): the tutor sees, edits and approves
// ---------------------------------------------------------------------------

/**
 * An approved outline is what the materials are written from, as it is. It
 * is designed again only when the tutor asks for something new (a wish) or
 * plans it again on purpose - never because the plan's length changed: the
 * lesson checks say so instead (lessonCheck.ts).
 */
export function keepApproved(bp: LessonBlueprint | undefined, wish: string | undefined): bp is LessonBlueprint {
  return Boolean(bp?.approvedAt && !wish);
}

/** The tutor's outline from the editor. Ids the outline does not have mark new items. */
export type OutlineEdit = {
  approach?: string;
  objectives: { id?: string; text: string }[];
  activities: {
    id?: string;
    title: string;
    type?: ActivityType;
    minutes: number;
    instructions: string;
    /** Ids of objectives in this edit: existing ones, or the editor's ids for new ones. */
    objectives: string[];
    optional?: boolean;
    differentiation?: string;
    check?: string;
  }[];
};

const EDIT_MINUTES_MAX = 90;

/** A blueprint without its approval and the build's notes: what any change does. */
function unapproved(bp: LessonBlueprint): LessonBlueprint {
  const out = { ...bp };
  delete out.approvedAt;
  delete out.issues;
  return out;
}

/**
 * The outline after the tutor's edit. What the tutor did not touch is kept as
 * it was, field by field, ids included: an objective reworded keeps its id,
 * so the plan check and later lessons still find it. New items get new ids,
 * never one used before. Minutes are the tutor's and are not fitted: a plan
 * that no longer fits is said by the checks, not changed behind them.
 *
 * Any edit is a new version and needs approving again: what was approved is
 * no longer what is there. The caller keeps the version it replaces in the
 * history (keepHistory).
 */
export function editOutline(
  bp: LessonBlueprint,
  edit: OutlineEdit,
  opts: { now?: string; newId?: NewId } = {},
): LessonBlueprint {
  const newId = opts.newId ?? randomId;
  // A new item never takes an id this outline has; new ids are random, so
  // one from an older version does not come back either.
  const used = new Set([...bp.objectives.map((o) => o.id), ...bp.activities.map((a) => a.id)]);
  const fresh = (kind: "o" | "a") => {
    let id = newId(kind);
    while (used.has(id)) id = newId(kind);
    used.add(id);
    return id;
  };

  const ids = new Map<string, string>();
  const objectives: BlueprintObjective[] = [];
  for (const o of edit.objectives) {
    const text = clip(o.text, 200);
    if (!text || objectives.length >= OBJECTIVES_MAX) continue;
    const old = bp.objectives.find((x) => x.id === o.id && !objectives.some((y) => y.id === x.id));
    const id = old?.id ?? fresh("o");
    if (o.id) ids.set(o.id, id);
    objectives.push(old ? { ...old, text } : { id, text });
  }
  const known = new Set(objectives.map((o) => o.id));

  const activities: BlueprintActivity[] = [];
  for (const a of edit.activities) {
    const title = clip(a.title, 80);
    if (!title) continue;
    const old = bp.activities.find((x) => x.id === a.id && !activities.some((y) => y.id === x.id));
    let refs = [...new Set(a.objectives.map((r) => ids.get(r) ?? r).filter((r) => known.has(r)))];
    if (!refs.length && objectives.length === 1) refs = [objectives[0].id];
    const minutes = Number.isFinite(a.minutes)
      ? Math.min(EDIT_MINUTES_MAX, Math.max(1, Math.round(a.minutes)))
      : (old?.minutes ?? 5);
    const differentiation = a.differentiation === undefined ? old?.differentiation : clip(a.differentiation, 400);
    const check = a.check === undefined ? old?.check : clip(a.check, 240);
    const type = a.type && (ACTIVITY_TYPES as readonly string[]).includes(a.type) ? a.type : (old?.type ?? "independent_practice");
    const next: BlueprintActivity = {
      ...old,
      id: old?.id ?? fresh("a"),
      type,
      title,
      minutes,
      objectives: refs,
      instructions: clip(a.instructions, 900) || old?.instructions || title,
      materials: old?.materials ?? [],
    };
    // Cleared in the editor means cleared, not kept from before.
    delete next.differentiation;
    delete next.check;
    delete next.optional;
    activities.push({
      ...next,
      ...(differentiation && { differentiation }),
      ...(check && { check }),
      ...(a.optional && { optional: true }),
    });
  }

  const approach = edit.approach === undefined ? bp.approach : clip(edit.approach, 240);
  return {
    ...unapproved(bp),
    version: bp.version + 1,
    approach,
    objectives,
    activities,
    editedAt: opts.now ?? new Date().toISOString(),
  };
}

/**
 * One activity designed again (LD-07: regenerate the part that needs it).
 * Only that activity changes, and it keeps its id and place; every other
 * activity and every objective stays exactly as it was. It keeps serving the
 * objectives it served unless the new design names others that exist. Its
 * minutes are not fitted against the rest, which may be approved: a plan
 * that no longer fits is said by the checks.
 *
 * A new version that needs approving again, like any other change.
 */
export function replaceActivity(
  bp: LessonBlueprint,
  activityId: string,
  raw: RawActivityT,
  opts: { now?: string } = {},
): LessonBlueprint {
  const at = bp.activities.findIndex((a) => a.id === activityId);
  if (at < 0) throw new Error("No such activity in the plan.");
  const old = bp.activities[at];
  const title = clip(raw.title, 60);
  const instructions = clip(raw.instructions, 600);
  if (!title || !instructions) throw new Error("The activity came back empty. Try again.");
  const known = new Set(bp.objectives.map((o) => o.id));
  const refs = [...new Set(raw.objectives.map((r) => r.trim()).filter((r) => known.has(r)))];
  const differentiation = clip(raw.differentiation, 300);
  const check = clip(raw.check, 240);
  const ifShort = clip(raw.ifShort, 160);
  const support = cleanSupport(raw.support?.filter((x) => x !== null), bp.learners);
  const next: BlueprintActivity = {
    id: old.id,
    type: (ACTIVITY_TYPES as readonly string[]).includes(raw.type) ? (raw.type as ActivityType) : old.type,
    title,
    minutes: wholeMinutes(raw.minutes),
    objectives: refs.length ? refs : old.objectives,
    instructions,
    materials: list(raw.materials, 6, 60),
    ...(differentiation && { differentiation }),
    ...(check && { check }),
    ...(raw.practice && { practice: raw.practice as PracticeLevel }),
    // An extension stays an extension and a core activity core: the
    // lesson's shape is the tutor's, not this one activity's.
    ...(old.optional && { optional: true }),
    ...(ifShort && { ifShort }),
    ...(support.length && { support }),
  };
  return {
    ...unapproved(bp),
    version: bp.version + 1,
    activities: bp.activities.map((a, i) => (i === at ? next : a)),
    editedAt: opts.now ?? new Date().toISOString(),
  };
}

/**
 * The slides with one activity's slides written again. The activity's old
 * slides go, except any the tutor changed by hand, which stay where they
 * are; the new ones take the place of the first old one. An activity that
 * had no slides gets them after the slides of the activities before it in
 * the outline. Every other slide stays exactly as it was.
 */
export function spliceActivitySlides(slides: Slide[], bp: LessonBlueprint, activityId: string, fresh: Slide[]): Slide[] {
  const mine = (s: Slide) => s.activityId === activityId && !s.editedAt;
  const first = slides.findIndex(mine);
  const rest = slides.filter((s) => !mine(s));
  let at: number;
  if (first >= 0) {
    at = slides.slice(0, first).filter((s) => !mine(s)).length;
  } else {
    const order = new Map(bp.activities.map((a, i) => [a.id, i]));
    const own = order.get(activityId) ?? Infinity;
    // After the last slide of an activity that comes earlier in the outline.
    let last = -1;
    rest.forEach((s, i) => {
      const n = s.activityId ? order.get(s.activityId) : undefined;
      if (n !== undefined && n < own) last = i;
    });
    at = last + 1;
  }
  return [...rest.slice(0, at), ...fresh, ...rest.slice(at)];
}
