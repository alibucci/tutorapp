import { randomUUID } from "crypto";
import { z } from "zod";
import { describeLearners, type Learner } from "./learnerContext";
import { withProgrammes } from "./lessonPlan";
import { WRITING, complete } from "./llm";
import { describeMemory } from "./planMemory";
import { maskName } from "./redact";
import { EFFORT_LESSONS } from "./planObjectives";
import { describeTeaching, withTeaching, type Teaching } from "./teaching";
import type {
  LessonPlan,
  PlanBrief,
  PlanGoal,
  PlanMilestone,
  PlanObjective,
  PlanProposal,
} from "./types";

/**
 * The plan engine (F08-T02): one way to draft a plan's structure - goals,
 * then milestones, then objectives a tutor can check - whichever way in the
 * tutor chose. The model drafts; everything that can be checked without it
 * is checked here: every link resolves, nothing waits for itself in a loop,
 * the tutor's own steps (or the plan's own book and video steps) are all
 * there and in their order, and the work is set against the time there is.
 * The draft is a proposal: the plan changes only when the tutor approves it,
 * and approving it again changes nothing.
 *
 * Nothing about a child's name reaches the model: learners are described
 * without names (learnerContext.ts), and the tutor's own words are masked.
 * No textbook contents are asked for or invented; a source step is only
 * where a lesson sits. Progress is never stored here - it is read from
 * evidence later (F02), and nothing is promised.
 */

// ---------------------------------------------------------------------------
// What the tutor asks for
// ---------------------------------------------------------------------------

export const BRIEF_LIMITS = { goal: 300, step: 160, steps: 12, perWeek: 7, weeksOff: 26, years: 2 } as const;
export const LESSONS_PER_WEEK_DEFAULT = 2;
/** An ongoing plan is set out this many weeks ahead; later weeks are drafted when they come nearer. */
export const ONGOING_WEEKS = 12;
export { EFFORT_LESSONS };

const DAY_MS = 86_400_000;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

const dayOf = (iso: string) => Date.parse(`${iso.slice(0, 10)}T00:00:00Z`);

/** The tutor's request, checked: a brief, or what is wrong with it in plain words. */
export function cleanBrief(raw: unknown, now: string): PlanBrief | { error: string } {
  if (!raw || typeof raw !== "object") return { error: "Say what the plan is for." };
  const r = raw as Record<string, unknown>;
  if (r.path !== "auto" && r.path !== "tutor" && r.path !== "source") return { error: "Choose how the plan is made." };

  const goal = typeof r.goal === "string" ? r.goal.trim().replace(/\s+/g, " ") : "";
  if (goal.length > BRIEF_LIMITS.goal) return { error: `Keep the goal under ${BRIEF_LIMITS.goal} characters.` };

  let steps: string[] | undefined;
  if (r.path === "tutor") {
    if (!Array.isArray(r.steps)) return { error: "Add your steps, in order." };
    steps = r.steps.map((s) => (typeof s === "string" ? s.trim().replace(/\s+/g, " ") : "")).filter(Boolean);
    if (!steps.length) return { error: "Add your steps, in order." };
    if (steps.length > BRIEF_LIMITS.steps) return { error: `At most ${BRIEF_LIMITS.steps} steps.` };
    if (steps.some((s) => s.length > BRIEF_LIMITS.step)) return { error: `Keep each step under ${BRIEF_LIMITS.step} characters.` };
  }

  const perWeek = r.lessonsPerWeek === undefined ? LESSONS_PER_WEEK_DEFAULT : r.lessonsPerWeek;
  if (typeof perWeek !== "number" || !Number.isInteger(perWeek) || perWeek < 1 || perWeek > BRIEF_LIMITS.perWeek) {
    return { error: `Lessons a week: a whole number from 1 to ${BRIEF_LIMITS.perWeek}.` };
  }

  let until: string | undefined;
  let weeksOff: number | undefined;
  if (r.until !== undefined && r.until !== "") {
    if (typeof r.until !== "string" || !DATE.test(r.until) || Number.isNaN(dayOf(r.until))) {
      return { error: "The end date is not a date." };
    }
    const today = dayOf(now);
    if (dayOf(r.until) <= today) return { error: "The end date has to be after today." };
    if (dayOf(r.until) > today + BRIEF_LIMITS.years * 366 * DAY_MS) return { error: `Pick an end date within ${BRIEF_LIMITS.years} years.` };
    until = r.until;
    if (r.weeksOff !== undefined) {
      const w = r.weeksOff;
      if (typeof w !== "number" || !Number.isInteger(w) || w < 0 || w > BRIEF_LIMITS.weeksOff) {
        return { error: `Weeks off: a whole number from 0 to ${BRIEF_LIMITS.weeksOff}.` };
      }
      if (w > 0) weeksOff = w;
    }
    if (lessonsThatFit({ lessonsPerWeek: perWeek, until, weeksOff }, now) === 0) {
      return { error: "No lessons fit before that date. Move the date or take fewer weeks off." };
    }
  } else if (r.weeksOff) {
    return { error: "Weeks off only count with an end date." };
  }

  return {
    path: r.path,
    ...(goal && { goal }),
    ...(steps && { steps }),
    lessonsPerWeek: perWeek,
    ...(until && { until }),
    ...(weeksOff && { weeksOff }),
  };
}

/** Lessons that fit before the end date: whole weeks left, less the weeks off, times lessons a week. Ongoing: none counted. */
export function lessonsThatFit(brief: Pick<PlanBrief, "lessonsPerWeek" | "until" | "weeksOff">, now: string): number | undefined {
  if (!brief.until) return undefined;
  const weeks = Math.floor((dayOf(brief.until) - dayOf(now)) / (7 * DAY_MS));
  return Math.max(0, (weeks - (brief.weeksOff ?? 0)) * brief.lessonsPerWeek);
}

/** About how many lessons a set of objectives takes. Retired ones do not count. */
export function lessonsNeeded(objectives: Pick<PlanObjective, "estimatedEffort" | "retiredAt">[]): number {
  return objectives.filter((o) => !o.retiredAt).reduce((n, o) => n + EFFORT_LESSONS[o.estimatedEffort ?? "medium"], 0);
}

// ---------------------------------------------------------------------------
// Checking a structure
// ---------------------------------------------------------------------------

export type Structure = { goals: PlanGoal[]; milestones: PlanMilestone[]; objectives: PlanObjective[] };

export type StructureCheck = {
  /** What makes it unusable: a broken link, a loop, a missing step. */
  problems: string[];
  /** What the tutor should know: it does not fit, something was not known. */
  warnings: string[];
  estimate: PlanProposal["estimate"];
};

const label = (row: { id: string; text: string }) => `"${row.text.length > 50 ? `${row.text.slice(0, 49)}…` : row.text}" (${row.id})`;

/** One level's prerequisites: each one in the same set, and no loops. */
function prerequisiteIssues(rows: { id: string; text: string; prerequisiteIds?: string[] }[], level: string): string[] {
  const ids = new Set(rows.map((r) => r.id));
  const out: string[] = [];
  for (const r of rows) {
    for (const p of r.prerequisiteIds ?? []) {
      if (p === r.id) out.push(`${label(r)} waits for itself.`);
      else if (!ids.has(p)) out.push(`${label(r)} waits for ${p}, which is not one of the ${level}.`);
    }
  }
  // A loop: some row can never start.
  const waits = new Map(rows.map((r) => [r.id, (r.prerequisiteIds ?? []).filter((p) => ids.has(p) && p !== r.id)]));
  const done = new Set<string>();
  let moved = true;
  while (moved) {
    moved = false;
    for (const [id, needs] of waits) {
      if (!done.has(id) && needs.every((n) => done.has(n))) {
        done.add(id);
        moved = true;
      }
    }
  }
  const stuck = rows.filter((r) => !done.has(r.id) && (waits.get(r.id) ?? []).length);
  if (stuck.length) out.push(`The ${level} ${stuck.map(label).join(", ")} wait for each other in a loop.`);
  return out;
}

/**
 * Everything about a structure that can be checked without the model.
 * Retired rows are history and are left out. Problems name rows by their
 * text and id, so a model asked to fix its draft knows which ones.
 */
export function checkStructure(s: Structure, brief: PlanBrief, now: string, unknowns: string[] = []): StructureCheck {
  const goals = s.goals.filter((g) => !g.retiredAt);
  const milestones = s.milestones.filter((m) => !m.retiredAt);
  const objectives = s.objectives.filter((o) => !o.retiredAt);
  const problems: string[] = [];

  if (!goals.length) problems.push("There is no goal.");
  const ids = [...goals, ...milestones, ...objectives].map((r) => r.id);
  const twice = ids.filter((id, i) => ids.indexOf(id) !== i);
  if (twice.length) problems.push(`These ids are used twice: ${[...new Set(twice)].join(", ")}.`);

  const goalIds = new Set(goals.map((g) => g.id));
  const milestoneIds = new Set(milestones.map((m) => m.id));
  for (const m of milestones) {
    if (!goalIds.has(m.goalId)) problems.push(`Milestone ${label(m)} belongs to ${m.goalId}, which is not a goal.`);
  }
  for (const o of objectives) {
    if (!milestoneIds.has(o.milestoneId)) problems.push(`Objective ${label(o)} belongs to ${o.milestoneId}, which is not a milestone.`);
    if (!o.successCriteria?.trim()) problems.push(`Objective ${label(o)} has no way to check it.`);
  }
  for (const g of goals) {
    if (!milestones.some((m) => m.goalId === g.id)) problems.push(`Goal ${label(g)} has no milestones.`);
  }
  for (const m of milestones) {
    if (!objectives.some((o) => o.milestoneId === m.id)) problems.push(`Milestone ${label(m)} has no objectives.`);
  }
  problems.push(...prerequisiteIssues(milestones, "milestones"), ...prerequisiteIssues(objectives, "objectives"));

  // The tutor's own steps, or the plan's source steps: every one carried out,
  // in the tutor's order.
  const labelled = brief.path === "tutor" ? brief.steps : brief.path === "source" ? brief.sourceSteps?.map((s) => s.label) : undefined;
  if (brief.path === "source" && !brief.sourceSteps?.length) {
    problems.push("This plan has no source steps to plan from. Add the book or video steps first.");
  }
  if (labelled?.length) {
    for (const m of milestones) {
      if (m.step !== undefined && (m.step < 1 || m.step > labelled.length)) {
        problems.push(`Milestone ${label(m)} names step ${m.step}, but there are ${labelled.length} steps.`);
      }
    }
    labelled.forEach((step, i) => {
      if (!milestones.some((m) => m.step === i + 1)) problems.push(`Step ${i + 1} ("${step}") has no milestone.`);
    });
    const order = milestones.flatMap((m) => (m.step ? [m.step] : []));
    if (order.some((n, i) => i > 0 && n < order[i - 1])) problems.push("The milestones do not follow the order of the steps.");
  }
  if (brief.path === "source" && brief.sourceSteps?.length) {
    // The reference itself must be the right step, not just the right place:
    // the tutor can reorder the plan's source steps at any time.
    const known = new Map(brief.sourceSteps.map((s) => [s.id, s]));
    for (const m of milestones) {
      if (m.sourceStepId !== undefined && !known.has(m.sourceStepId)) {
        problems.push(`Milestone ${label(m)} names a source step that is not in this plan.`);
      } else if (m.step !== undefined && m.sourceStepId !== brief.sourceSteps[m.step - 1]?.id) {
        problems.push(`Milestone ${label(m)} is at step ${m.step}, but not for that source step.`);
      }
    }
  }

  const lessons = lessonsNeeded(objectives);
  const fit = lessonsThatFit(brief, now);
  const warnings: string[] = [];
  if (fit !== undefined && lessons > fit) {
    const mandatory = lessonsNeeded(objectives.filter((o) => o.mandatory));
    warnings.push(
      mandatory > fit
        ? `Even the required objectives need about ${mandatory} lessons, and about ${fit} fit before ${brief.until}. Move the date or plan more lessons a week.`
        : `This needs about ${lessons} lessons, and about ${fit} fit before ${brief.until}. Leave out some optional objectives or move the date.`,
    );
  }
  for (const u of unknowns) warnings.push(`Not known: ${u}`);
  return { problems, warnings, estimate: { lessons, ...(fit !== undefined && { fit }) } };
}

// ---------------------------------------------------------------------------
// The model's draft
// ---------------------------------------------------------------------------

const KEY = z.string().trim().min(1).max(12);
const TEXT = z.string().trim().min(3).max(200);

const DraftSchema = z.object({
  goals: z.array(z.object({ key: KEY, text: TEXT, mandatory: z.boolean() })).min(1).max(3),
  milestones: z
    .array(
      z.object({
        key: KEY,
        goal: KEY.describe("The key of the goal it belongs to"),
        text: TEXT,
        mandatory: z.boolean(),
        after: z.array(KEY).max(6).describe("Keys of milestones that must come first"),
        step: z.number().int().min(0).max(BRIEF_LIMITS.steps).describe("The tutor's step it carries out, 1-based; 0 when none"),
      }),
    )
    .min(1)
    .max(12),
  objectives: z
    .array(
      z.object({
        key: KEY,
        milestone: KEY.describe("The key of the milestone it belongs to"),
        text: TEXT.describe("One thing the learner will be able to do"),
        successCriteria: TEXT.describe("What the tutor will see or hear in a lesson when it is reached"),
        effort: z.enum(["small", "medium", "large"]),
        mandatory: z.boolean(),
        after: z.array(KEY).max(6).describe("Keys of objectives that must come first"),
      }),
    )
    .min(1)
    .max(40),
  unknowns: z.array(z.string().trim().min(3).max(160)).max(6).describe("What you needed to know and were not told"),
});

export type Draft = z.infer<typeof DraftSchema>;

const SYSTEM = `You set out a learning plan for an English tutor: what the learner works
towards, in steps the tutor can check in lessons. You do not write lessons.

Give:
- 1 to 3 goals: what the lessons are for, in plain words.
- Milestones under each goal, in teaching order: a stage that can be reached
  and checked.
- Objectives under each milestone: one thing the learner will be able to
  do, with a success criterion the tutor can see or hear in a lesson ("names
  8 foods without help", "answers 'What do you like?' in a full sentence").
  Effort: small is about one lesson, medium about two, large about three.
- "after": the keys of milestones (for a milestone) or objectives (for an
  objective) that must come first. Never a loop.
- "mandatory": true only for what the tutor or the family's programme
  requires; false for everything else.
- Keys: goals g1, g2, ...; milestones m1, m2, ...; objectives o1, o2, ...

Rules:
- Promise nothing: no level or exam result by a date, no "fluent".
- What you are not told stays unknown. Do not guess a level, an age or what
  the family wants: plan carefully and say what you needed in "unknowns".
- Nothing about any particular child: no names, no personal details. Say
  "the learner".
- English first. No religion, politics, fear or violence.
- The learner's interests are never a goal, a milestone or an objective of
  their own: no "words about cats". They go into the examples the tutor
  uses, and the plan is about the English.
- Plan from where the learner is: build on what they have had, do not plan
  it again as new.`;

const NO_SOURCE_RULES = `
- No textbook, book or school programme is used here: never name units,
  pages or what any book contains.`;

const AUTO_RULES = `${NO_SOURCE_RULES}
- Every milestone's "step" is 0.`;

const TUTOR_RULES = `${NO_SOURCE_RULES}
- The tutor gave their own steps, in order (below). Keep them: each step is
  carried out by at least one milestone, mandatory, with that step's number
  in "step", and the milestones follow the tutor's order. A milestone you
  add yourself, only where it is needed to reach a step, has "step" 0 and is
  not mandatory.`;

const SOURCE_RULES = `
- This plan follows a source the tutor uses, in the order they set it out
  below: sections of a book or segments of a video the tutor is authorized
  to use. Keep it: each source step is carried out by at least one
  milestone, mandatory, with that step's number in "step", and the
  milestones follow the order of the source steps. A milestone you add
  yourself, only where it is needed to reach a source step, has "step" 0
  and is not mandatory.
- The source steps are only where a lesson sits, never what it says. Never
  name the book, the video, a unit or a page, and never write what a chapter
  or a segment contains. The objectives are about the English and must hold
  up without the source.`;

/**
 * The draft as a structure. Ids are new ones by default; checking passes
 * the draft's own keys instead (`asKeys`), so a problem sent back to the
 * model names the rows the way the model wrote them.
 */
export function fromDraft(draft: Draft, brief: PlanBrief, now: string, asKeys = false): Structure {
  const ids = new Map<string, string>();
  const idOf = (level: string, key: string) => {
    const k = `${level}:${key.trim()}`;
    if (!ids.has(k)) ids.set(k, asKeys ? key.trim() : randomUUID());
    return ids.get(k)!;
  };
  const g = (k: string) => idOf("g", k);
  const m = (k: string) => idOf("m", k);
  const o = (k: string) => idOf("o", k);
  const base = { createdAt: now };
  const tutorPath = brief.path === "tutor";
  const sourcePath = brief.path === "source";

  const goals: PlanGoal[] = draft.goals.map((x) => ({ ...base, id: g(x.key), text: x.text, mandatory: x.mandatory }));
  const milestones: PlanMilestone[] = draft.milestones.map((x) => {
    const step = (tutorPath || sourcePath) && x.step > 0 ? x.step : undefined;
    const source = sourcePath && step !== undefined ? brief.sourceSteps?.[step - 1] : undefined;
    const after = x.after.map(m);
    return {
      ...base,
      id: m(x.key),
      goalId: g(x.goal),
      text: x.text,
      // A tutor's step, or a source step, is required, whatever the model said.
      mandatory: x.mandatory || step !== undefined,
      ...(after.length && { prerequisiteIds: after }),
      ...(step !== undefined && { step }),
      ...(source && { sourceStepId: source.id }),
    };
  });
  const objectives: PlanObjective[] = draft.objectives.map((x) => {
    const after = x.after.map(o);
    return {
      ...base,
      id: o(x.key),
      milestoneId: m(x.milestone),
      text: x.text,
      successCriteria: x.successCriteria,
      estimatedEffort: x.effort,
      mandatory: x.mandatory,
      ...(after.length && { prerequisiteIds: after }),
    };
  });
  return withRequiredPrerequisites({ goals, milestones, objectives });
}

/**
 * What a required row waits for is required too: leaving it out would leave
 * the required row out with it. Objectives under a required milestone are
 * not made required by this - the milestone says what is needed, its
 * objectives may still be chosen between.
 */
export function withRequiredPrerequisites(s: Structure): Structure {
  const lift = <T extends { id: string; mandatory: boolean; prerequisiteIds?: string[] }>(rows: T[]): T[] => {
    const need = new Set(rows.filter((r) => r.mandatory).map((r) => r.id));
    let grew = true;
    while (grew) {
      grew = false;
      for (const r of rows) {
        if (!need.has(r.id)) continue;
        for (const p of r.prerequisiteIds ?? []) {
          if (!need.has(p)) {
            need.add(p);
            grew = true;
          }
        }
      }
    }
    return rows.map((r) => (need.has(r.id) && !r.mandatory ? { ...r, mandatory: true } : r));
  };
  return { goals: s.goals, milestones: lift(s.milestones), objectives: lift(s.objectives) };
}

/** Each child's name replaced in the tutor's own words, before anything goes to the model. */
export function maskNames(text: string, names: string[]): string {
  return names.reduce((t, n) => maskName(t, n, "the learner"), text);
}

export type DraftInput = {
  id: string;
  brief: PlanBrief;
  learners: Learner[];
  /** The children's names, to mask in the tutor's words. Never sent. */
  names: string[];
  minutes: number;
  /** Topics already taught or on the board. */
  had: string[];
  teaching?: Teaching;
  groupObjectives?: string;
  parentWishes?: string;
  now: string;
};

/** The model's request, without names. Exported for the tests. */
export function draftPrompt(input: DraftInput): { system: string; user: string; lessons: number } {
  const { brief } = input;
  const fit = lessonsThatFit(brief, input.now);
  const lessons = fit ?? brief.lessonsPerWeek * ONGOING_WEEKS;
  const memory = describeMemory(input.learners.map((l) => l.memory));
  const user = [
    describeLearners(input.learners),
    input.groupObjectives?.trim() ? `What the group works towards together (the tutor's words): ${input.groupObjectives.trim()}` : "",
    memory ? `${memory}\nPlan with it: nothing that is solid is planned as new; what keeps going wrong may need a milestone of its own.` : "",
    input.parentWishes?.trim() ? `The parents want (an older note on this plan - work it in where it fits): ${input.parentWishes.trim()}` : "",
    input.had.length ? `Already had:\n${input.had.map((t) => `- ${t}`).join("\n")}` : "",
    brief.goal ? `What the learner works towards (the tutor's words): ${brief.goal}` : "The tutor gave no goal: take it from the learner's profile, or say in \"unknowns\" that it is missing.",
    brief.path === "tutor" && brief.steps?.length ? `The tutor's steps, in order:\n${brief.steps.map((s, i) => `${i + 1}. ${s}`).join("\n")}` : "",
    brief.path === "source" && brief.sourceSteps?.length
      ? `The source steps the tutor set, in order (a book, a video or a file they use - only where a lesson sits):\n${brief.sourceSteps.map((s, i) => `${i + 1}. ${s.label}`).join("\n")}`
      : "",
    `Lessons: ${brief.lessonsPerWeek} a week, ${input.minutes} minutes each.`,
    fit !== undefined
      ? `The plan ends on ${brief.until}: about ${fit} lessons fit before then. The objectives add up to about that, required ones first.`
      : `The plan is ongoing: set out about the next ${ONGOING_WEEKS} weeks, objectives adding up to about ${lessons} lessons. Later steps are planned when they come nearer.`,
    describeTeaching(input.teaching, "month"),
  ]
    .filter(Boolean)
    .join("\n\n");
  const rules = brief.path === "tutor" ? TUTOR_RULES : brief.path === "source" ? SOURCE_RULES : AUTO_RULES;
  const system = withTeaching(withProgrammes(SYSTEM + rules, input.learners), input.teaching, "month");
  return { system, user: maskNames(user, input.names), lessons };
}

/**
 * Draft a structure: one model call, checked here; if the checks find
 * problems, one more call is told what they are. Two calls at most. A draft
 * that still does not hold together is an error - nothing half-made is
 * proposed.
 */
export async function draftPlan(input: DraftInput): Promise<PlanProposal> {
  const { system, user } = draftPrompt(input);
  const ask = (extra = "") =>
    complete({
      system,
      user: user + extra,
      schema: DraftSchema,
      schemaName: "PlanDraft",
      maxTokens: 6000,
      effort: "low",
      timeoutMs: 110_000,
      ...WRITING,
    });

  const checked = (d: Draft) => checkStructure(fromDraft(d, input.brief, input.now, true), input.brief, input.now, d.unknowns);
  let draft = await ask();
  let check = checked(draft);
  if (check.problems.length) {
    draft = await ask(`\n\nYour last draft had these problems. Draft it again without them:\n${check.problems.map((p) => `- ${p}`).join("\n")}`);
    check = checked(draft);
  }
  if (check.problems.length) {
    throw new Error(`The draft did not hold together (${check.problems.length} problem${check.problems.length === 1 ? "" : "s"}). Try again.`);
  }
  // Checked with the model's keys; kept with ids of its own.
  const structure = fromDraft(draft, input.brief, input.now);
  const masked = (t: string) => maskNames(t, input.names);
  const clean = <T extends { text: string; successCriteria?: string }>(r: T): T => ({
    ...r,
    text: masked(r.text),
    ...(r.successCriteria !== undefined && { successCriteria: masked(r.successCriteria) }),
  });
  return {
    id: input.id,
    brief: input.brief,
    createdAt: input.now,
    goals: structure.goals.map(clean),
    milestones: structure.milestones.map(clean),
    objectives: structure.objectives.map(clean),
    warnings: check.warnings.map(masked),
    estimate: check.estimate,
  };
}

// ---------------------------------------------------------------------------
// Approving and discarding
// ---------------------------------------------------------------------------

/**
 * The plan with a proposal approved: the structure it had is retired (kept,
 * never deleted), the proposal's rows take its place, and the proposal is
 * gone. Approving the same proposal again is `already`, not a second copy.
 * Cards keep the objectives they point at; the next slice links new cards.
 */
export function approvedPlan(
  plan: Pick<LessonPlan, "proposal" | "appliedProposalId" | "goals" | "milestones" | "objectives" | "lifecycle">,
  proposalId: string,
  now: string,
): { patch: Partial<LessonPlan> } | { already: true } | { error: string } {
  if (plan.appliedProposalId === proposalId) return { already: true };
  const p = plan.proposal;
  if (!p || p.id !== proposalId) return { error: "This draft is no longer the current one. Open the plan again." };
  const retire = <T extends { retiredAt?: string }>(rows: T[] | undefined): T[] => (rows ?? []).map((r) => (r.retiredAt ? r : { ...r, retiredAt: now }));
  return {
    patch: {
      goals: [...retire(plan.goals), ...p.goals],
      milestones: [...retire(plan.milestones), ...p.milestones],
      objectives: [...retire(plan.objectives), ...p.objectives],
      brief: p.brief,
      appliedProposalId: p.id,
      proposal: undefined,
      // A plan without a lifecycle (made before F08-T02) or a draft becomes
      // active; a paused one stays paused.
      ...((plan.lifecycle === undefined || plan.lifecycle === "draft") && { lifecycle: "active" as const }),
    },
  };
}

/** The plan with its proposal put away, if it is still the one named. */
export function discardedPlan(plan: Pick<LessonPlan, "proposal">, proposalId: string): { patch: Partial<LessonPlan> } | { error: string } {
  if (!plan.proposal || plan.proposal.id !== proposalId) return { error: "This draft is no longer the current one. Open the plan again." };
  return { patch: { proposal: undefined } };
}

// ---------------------------------------------------------------------------
// The tutor's own changes to a draft, before approving it
// ---------------------------------------------------------------------------

/** How much one edit may hold: the same limits the model's draft has. */
export const EDIT_LIMITS = { goals: 3, milestones: 12, objectives: 40, text: 200, minText: 3 } as const;

/** A row the tutor adds has an id the screen made up, starting "new-"; it gets a real one when saved. */
const NEW_ID = /^new-[\w-]{1,40}$/;

type EditRow = Record<string, unknown>;

/** Problems are for the tutor here: they name rows by their words, not by ids. */
const withoutIds = (p: string) => p.replace(/ \((?:[0-9a-f-]{36}|new-[\w-]+)\)/g, "");

/**
 * The draft as the tutor changed it: words, required or optional, size,
 * rows taken out or added. What the tutor does not see stays as drafted:
 * when a row was made, which tutor step it carries out, and what must come
 * first (less anything taken out). The result is checked the same way a
 * draft is, and a change that breaks it is refused with the reasons, so
 * the saved draft always holds together.
 */
export function editedProposal(
  proposal: PlanProposal,
  raw: { goals?: unknown; milestones?: unknown; objectives?: unknown },
  now: string,
): { proposal: PlanProposal } | { error: string; problems?: string[] } {
  const rows = (v: unknown, max: number, what: string): EditRow[] | string => {
    if (!Array.isArray(v)) return `Send the ${what}.`;
    if (v.length > max) return `At most ${max} ${what}.`;
    if (v.some((r) => !r || typeof r !== "object")) return `Send the ${what}.`;
    return v as EditRow[];
  };
  const goalsIn = rows(raw.goals, EDIT_LIMITS.goals, "goals");
  if (typeof goalsIn === "string") return { error: goalsIn };
  const milestonesIn = rows(raw.milestones, EDIT_LIMITS.milestones, "milestones");
  if (typeof milestonesIn === "string") return { error: milestonesIn };
  const objectivesIn = rows(raw.objectives, EDIT_LIMITS.objectives, "objectives");
  if (typeof objectivesIn === "string") return { error: objectivesIn };

  const text = (v: unknown, what: string): string | { error: string } => {
    const t = typeof v === "string" ? v.trim().replace(/\s+/g, " ") : "";
    if (t.length < EDIT_LIMITS.minText) return { error: `Every ${what} needs a few words.` };
    if (t.length > EDIT_LIMITS.text) return { error: `Keep every ${what} under ${EDIT_LIMITS.text} characters.` };
    return t;
  };

  // Ids: the draft's own, or new ones the screen made up - nothing else.
  const known = new Map<string, { createdAt: string; prerequisiteIds?: string[]; step?: number; sourceStepId?: string }>();
  for (const r of [...proposal.goals, ...proposal.milestones, ...proposal.objectives]) known.set(r.id, r);
  const fresh = new Map<string, string>();
  const idOf = (v: unknown): string | null => {
    if (typeof v !== "string") return null;
    if (known.has(v)) return v;
    if (!NEW_ID.test(v)) return null;
    if (!fresh.has(v)) fresh.set(v, randomUUID());
    return fresh.get(v)!;
  };
  const seen = new Set<string>();
  const ownId = (v: unknown): string | { error: string } => {
    const id = idOf(v);
    if (!id) return { error: "This draft has changed. Open the plan again." };
    if (seen.has(id)) return { error: "A row was sent twice. Open the plan again." };
    seen.add(id);
    return id;
  };
  const kept = (id: string) => known.get(id);
  const bool = (v: unknown) => v === true;

  const goals: PlanGoal[] = [];
  for (const r of goalsIn) {
    const id = ownId(r.id);
    if (typeof id !== "string") return id;
    const t = text(r.text, "goal");
    if (typeof t !== "string") return t;
    goals.push({ id, text: t, mandatory: bool(r.mandatory), createdAt: kept(id)?.createdAt ?? now });
  }
  const milestones: PlanMilestone[] = [];
  for (const r of milestonesIn) {
    const id = ownId(r.id);
    if (typeof id !== "string") return id;
    const t = text(r.text, "milestone");
    if (typeof t !== "string") return t;
    const goalId = idOf(r.goalId);
    if (!goalId) return { error: "A milestone belongs to a goal that is not here." };
    const was = kept(id);
    milestones.push({
      id,
      goalId,
      text: t,
      // A tutor's step, or a source step, stays required.
      mandatory: bool(r.mandatory) || was?.step !== undefined,
      createdAt: was?.createdAt ?? now,
      ...(was?.prerequisiteIds && { prerequisiteIds: was.prerequisiteIds }),
      ...(was?.step !== undefined && { step: was.step }),
      ...(was?.sourceStepId !== undefined && { sourceStepId: was.sourceStepId }),
    });
  }
  const objectives: PlanObjective[] = [];
  for (const r of objectivesIn) {
    const id = ownId(r.id);
    if (typeof id !== "string") return id;
    const t = text(r.text, "objective");
    if (typeof t !== "string") return t;
    const check = text(r.successCriteria, "way to check an objective");
    if (typeof check !== "string") return check;
    const milestoneId = idOf(r.milestoneId);
    if (!milestoneId) return { error: "An objective belongs to a milestone that is not here." };
    const effort = r.estimatedEffort;
    if (effort !== "small" && effort !== "medium" && effort !== "large") return { error: "Say how big each objective is." };
    const was = kept(id);
    objectives.push({
      id,
      milestoneId,
      text: t,
      successCriteria: check,
      estimatedEffort: effort,
      mandatory: bool(r.mandatory),
      createdAt: was?.createdAt ?? now,
      ...(was?.prerequisiteIds && { prerequisiteIds: was.prerequisiteIds }),
    });
  }

  // What must come first, less the rows taken out.
  const trim = <T extends { id: string; prerequisiteIds?: string[] }>(list: T[]): T[] => {
    const here = new Set(list.map((r) => r.id));
    return list.map((r) => {
      if (!r.prerequisiteIds) return r;
      const left = r.prerequisiteIds.filter((p) => here.has(p));
      return { ...r, prerequisiteIds: left.length ? left : undefined };
    });
  };
  const structure = withRequiredPrerequisites({ goals, milestones: trim(milestones), objectives: trim(objectives) });
  const check = checkStructure(structure, proposal.brief, now);
  if (check.problems.length) {
    return { error: "These changes would leave the plan broken. Nothing was saved.", problems: check.problems.map(withoutIds) };
  }
  // What the model did not know stays said; the time warning is worked out again.
  const unknown = proposal.warnings.filter((w) => w.startsWith("Not known: "));
  return {
    proposal: {
      ...proposal,
      ...structure,
      warnings: [...check.warnings, ...unknown],
      estimate: check.estimate,
    },
  };
}
