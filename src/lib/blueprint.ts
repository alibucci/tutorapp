import { randomUUID } from "crypto";
import { z } from "zod";
import { ageGroup, type Learner } from "./learnerContext";
import { CONCEPTS, conceptOf } from "./taxonomy";
import {
  ACTIVITY_TYPES,
  type ActivityType,
  type BlueprintActivity,
  type BlueprintObjective,
  type LessonBlueprint,
  type PracticeLevel,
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

const RawObjective = z.object({
  id: z
    .string()
    .max(40)
    .catch("")
    .describe('The earlier id when this objective stays from the earlier version; a new one gets "n1", "n2"...'),
  text: z.string().min(5).max(160).describe("What the learners will be able to do by the end, concrete and checkable"),
  skill: z.string().max(60).catch("").describe('The skill it builds, by name: "Past simple"'),
  concept: z.string().max(60).catch("").describe("The id of a listed concept when the skill is one of them, else empty"),
  review: z.boolean().catch(false).describe("Going back over something from the practice record, not new learning"),
});

const RawActivity = z.object({
  id: z.string().max(40).catch("").describe('The earlier id when this activity stays; a new one gets "a1", "a2"...'),
  type: z.enum(ACTIVITY_TYPES).catch("independent_practice"),
  title: z.string().min(2).max(60),
  minutes: z.number().catch(0).describe("Whole minutes, explaining, answers and feedback included"),
  objectives: z.array(z.string().max(40)).catch([]).describe("The ids of the objectives it serves"),
  instructions: z.string().min(5).max(600).describe("For the tutor: what to do and say"),
  materials: z.array(z.string().max(60)).max(6).catch([]).describe('What it needs: "slides", "word cards", "a ball"'),
  differentiation: z.string().max(300).catch("").describe("Support for whoever needs it and a step up for whoever is ready"),
  check: z.string().max(240).catch("").describe("How the tutor sees it was understood, or empty"),
  practice: z.enum(LEVELS).nullable().catch(null).describe("recognition, recall or application, or null"),
  optional: z.boolean().catch(false).describe("An extension, only if there is time"),
  ifShort: z.string().max(160).catch("").describe("How to shorten or skip it if time runs short"),
});

export const BlueprintSchema = z.object({
  topic: z.string().min(2).max(60),
  words: z.array(z.string().trim().min(1).max(24)).min(3).max(6),
  goal: z.string().min(5).max(140),
  approach: z.string().max(240).catch("").describe("One line: why this way of teaching suits these learners"),
  objectives: z.array(RawObjective).min(1).max(6),
  skills: z.array(z.string().max(60)).max(6).catch([]),
  prerequisites: z.array(z.string().max(120)).max(5).catch([]),
  activities: z.array(RawActivity).min(1).max(14),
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

function clip(text: string | undefined, max: number): string {
  const t = (text ?? "").trim().replace(/\s+/g, " ");
  return t.length > max ? `${t.slice(0, max - 1).trimEnd()}…` : t;
}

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
    const text = clip(o.text, 160);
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
    const title = clip(a.title, 60);
    const instructions = clip(a.instructions, 600);
    if (!title || !instructions) continue;
    let refs = [...new Set(a.objectives.map((r) => byRaw.get(r.trim()) ?? r.trim()).filter((r) => known.has(r)))];
    // One objective in the lesson: anything in it serves that one.
    if (!refs.length && objectives.length === 1) refs = [objectives[0].id];
    if (!refs.length) {
      issues.push(`"${title}" was left out: it did not serve any of the lesson's objectives.`);
      continue;
    }
    const id = settleId(a.id.trim(), { key: norm(title) }, priorActivities, taken, "a", newId);
    const differentiation = clip(a.differentiation, 300);
    const check = clip(a.check, 240);
    const ifShort = clip(a.ifShort, 160);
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

const TYPE_WORD: Record<ActivityType, string> = {
  explanation: "Explanation",
  guided_discovery: "Guided discovery",
  demonstration: "Demonstration",
  conversation: "Conversation",
  storytelling: "Storytelling",
  role_play: "Role-play",
  game: "Game",
  problem_solving: "Problem-solving",
  discussion: "Discussion",
  independent_practice: "Practice on their own",
  review: "Review",
};

export function activityTypeLabel(type: ActivityType): string {
  return TYPE_WORD[type] ?? type;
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
