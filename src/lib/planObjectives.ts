import type { LessonPlan, PlanCard, PlanEffort, PlanMilestone, PlanObjective } from "./types";

/**
 * A plan's objectives as lessons (F08-T02): the order they are taught in,
 * the ones the next lessons work on, and how the month's suggestions name
 * them. No model call and no store here - the month planner (lessonPlan.ts)
 * and the plan engine (planEngine.ts) both use it.
 */

/** Roughly how many lessons an objective of each size takes. */
export const EFFORT_LESSONS: Record<PlanEffort, number> = { small: 1, medium: 2, large: 3 };

// ---------------------------------------------------------------------------
// The next objectives, for the next lessons
// ---------------------------------------------------------------------------

/** An objective the next lessons work on, keyed for the model. */
export type NextObjective = {
  key: string;
  id: string;
  text: string;
  successCriteria?: string;
  mandatory: boolean;
  /** Lessons it still needs: its size, less the cards already on it. */
  lessonsLeft: number;
};

/** Whether a plan has an approved structure to plan lessons from. */
export function hasStructure(plan: Pick<LessonPlan, "objectives">): boolean {
  return (plan.objectives ?? []).some((o) => !o.retiredAt);
}

/**
 * Rows in an order that keeps every prerequisite first. Among the rows that
 * are free to go, `before` decides. A row caught in a loop (only possible
 * after a hand edit) goes last, in its own order, rather than being lost.
 */
function prerequisitesFirst<T extends { id: string; prerequisiteIds?: string[] }>(rows: T[], before: (a: T, b: T) => number): T[] {
  const ids = new Set(rows.map((r) => r.id));
  const placed = new Set<string>();
  const out: T[] = [];
  const free = () => rows.filter((r) => !placed.has(r.id) && (r.prerequisiteIds ?? []).every((p) => !ids.has(p) || placed.has(p)));
  for (let ready = free(); ready.length; ready = free()) {
    const next = [...ready].sort(before)[0];
    placed.add(next.id);
    out.push(next);
  }
  return [...out, ...rows.filter((r) => !placed.has(r.id))];
}

/**
 * The order objectives are taught in: by milestone (prerequisites first,
 * required ones before optional ones, else as drafted), and within that the
 * same way. Retired rows are history and are left out.
 */
export function teachingOrder(s: { milestones: PlanMilestone[]; objectives: PlanObjective[] }): PlanObjective[] {
  const milestones = s.milestones.filter((m) => !m.retiredAt);
  const objectives = s.objectives.filter((o) => !o.retiredAt);
  const drafted = <T>(rows: T[]) => (a: T, b: T) => rows.indexOf(a) - rows.indexOf(b);
  const required = (a: { mandatory: boolean }, b: { mandatory: boolean }) => Number(b.mandatory) - Number(a.mandatory);
  const mOrder = prerequisitesFirst(milestones, (a, b) => required(a, b) || drafted(milestones)(a, b));
  const rank = (o: PlanObjective) => {
    const i = mOrder.findIndex((m) => m.id === o.milestoneId);
    return i < 0 ? mOrder.length : i;
  };
  return prerequisitesFirst(objectives, (a, b) => rank(a) - rank(b) || required(a, b) || drafted(objectives)(a, b));
}

/**
 * The objectives the next `lessons` lessons work on: in teaching order, each
 * with the lessons it still needs (its size less the cards already on it -
 * planned or taught, not moved away), until they add up to `lessons`.
 */
export function nextObjectives(plan: Pick<LessonPlan, "milestones" | "objectives" | "cards">, lessons: number): NextObjective[] {
  const onIt = (id: string) => plan.cards.filter((c) => c.status !== "moved" && c.objectiveIds?.includes(id)).length;
  const out: NextObjective[] = [];
  let sum = 0;
  for (const o of teachingOrder({ milestones: plan.milestones ?? [], objectives: plan.objectives ?? [] })) {
    if (sum >= lessons) break;
    const left = EFFORT_LESSONS[o.estimatedEffort ?? "medium"] - onIt(o.id);
    if (left <= 0) continue;
    out.push({
      key: `o${out.length + 1}`,
      id: o.id,
      text: o.text,
      ...(o.successCriteria && { successCriteria: o.successCriteria }),
      mandatory: o.mandatory,
      lessonsLeft: left,
    });
    sum += left;
  }
  return out;
}

/** The next objectives for the month's prompt, keyed. */
export function describeObjectives(objectives: NextObjective[]): string {
  return [
    "The plan's next objectives, in the order they are taught (key: objective - how the tutor checks it - lessons it still needs):",
    ...objectives.map(
      (o) =>
        `${o.key}: ${o.text}${o.successCriteria ? ` - check: ${o.successCriteria}` : ""} - about ${o.lessonsLeft} lesson${o.lessonsLeft === 1 ? "" : "s"}${o.mandatory ? " - required" : ""}`,
    ),
  ].join("\n");
}

/**
 * The approved objectives a lesson card says it works on, as text for the
 * lesson's own build (F08-T02): the card's own ids, in the order it named
 * them, retired ones left out. Empty for a card without a structure - a plan
 * made before objectives existed, a story card, a quick lesson.
 */
export type LessonObjective = { text: string; successCriteria?: string };

export function cardObjectives(
  card: Pick<PlanCard, "objectiveIds">,
  plan: Pick<LessonPlan, "objectives">,
): LessonObjective[] {
  const byId = new Map((plan.objectives ?? []).filter((o) => !o.retiredAt).map((o) => [o.id, o]));
  return (card.objectiveIds ?? []).flatMap((id) => {
    const o = byId.get(id);
    if (!o) return [];
    return [{ text: o.text, ...(o.successCriteria && { successCriteria: o.successCriteria }) }];
  });
}

/** A card's objective keys as ids: unknown keys dropped, each id once, at most two. */
export function objectiveIdsFor(keys: string[], objectives: NextObjective[]): string[] {
  const ids = keys.map((k) => objectives.find((o) => o.key === k.trim().toLowerCase())?.id).filter((id): id is string => Boolean(id));
  return [...new Set(ids)].slice(0, 2);
}
