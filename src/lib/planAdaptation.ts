import { randomUUID } from "crypto";
import { objectiveProgress } from "./objectiveProgress";
import type { Lesson, LessonPlan, PlanAdaptation } from "./types";

/**
 * Adapting an approved plan to what its lessons recorded (F08-T04), without
 * taking the plan away from the tutor.
 *
 * The proposal is read deterministically from the progress the plan checks
 * already recorded (objectiveProgress.ts): no model call, no store of its
 * own. An objective is proposed to be skipped only when it is met - every
 * lesson on the board for it taught, checked, and every point of its check
 * reached - so an isolated anomaly cannot move the plan.
 *
 * The tutor keeps authority. Moving, removing or replacing an objective or
 * milestone is consequential (`authorisation: "tutor_approval"`), so nothing
 * is applied until they approve; a suggestion they reject is not raised
 * again for the same objective, and a suggestion whose plan has moved on -
 * or whose evidence has (a corrected check takes the objective back below
 * met) - is refused as stale rather than applied to a plan it was not read
 * from. A paused plan produces no suggestion and applies none.
 */

/** The part of a plan this needs: its structure, state and suggestions. */
export type AdaptablePlan = Pick<
  LessonPlan,
  "goals" | "milestones" | "objectives" | "cards" | "lifecycle" | "archivedAt" | "proposal" | "drafting" | "adaptations"
>;

const live = <T extends { retiredAt?: string }>(rows: T[] | undefined): T[] => (rows ?? []).filter((r) => !r.retiredAt);

const sorted = (ids: string[] | undefined) => [...(ids ?? [])].sort();

/**
 * A plan's structure as a short string: the live rows, what each belongs to,
 * and what must come first. Progress is deliberately not part of it - a
 * lesson being taught does not make a waiting suggestion stale - but a row
 * added, retired or moved does, so a proposal is only decided against the
 * plan it was read from.
 */
export function planRevision(plan: Pick<LessonPlan, "goals" | "milestones" | "objectives">): string {
  return JSON.stringify({
    goals: live(plan.goals).map((g) => g.id),
    milestones: live(plan.milestones).map((m) => [m.id, m.goalId, sorted(m.prerequisiteIds)]),
    objectives: live(plan.objectives).map((o) => [o.id, o.milestoneId, sorted(o.prerequisiteIds)]),
  });
}

/**
 * Whether the plan may adapt at all: open, approved, and moving. A paused
 * plan is open (it keeps its slot) but must not progress; a draft has no
 * approved structure yet; completed, superseded and archived plans are done.
 */
export function adaptationOpen(plan: Pick<LessonPlan, "lifecycle" | "archivedAt">): boolean {
  if (plan.archivedAt) return false;
  return plan.lifecycle === undefined || plan.lifecycle === "active";
}

const identityOf = (a: Pick<PlanAdaptation, "kind" | "objectiveId">) => `${a.kind}:${a.objectiveId}`;

/** A suggestion for this objective already exists and stands: waiting, approved or turned down. */
function standing(plan: AdaptablePlan, objectiveId: string): PlanAdaptation | undefined {
  return (plan.adaptations ?? []).find(
    (a) => identityOf(a) === identityOf({ kind: "skip_objective", objectiveId }) && a.status !== "stale",
  );
}

export type DerivedAdaptation =
  /** A new suggestion, not yet saved. */
  | { proposal: PlanAdaptation }
  /** One for this objective already waits (or was decided): make no second one. */
  | { existing: PlanAdaptation }
  | null;

const quote = (text: string) => `"${text.length > 80 ? `${text.slice(0, 79)}…` : text}"`;

/**
 * The suggestion the plan's own evidence calls for, if any: the first live
 * objective (in the plan's order) that is met, when every lesson on the
 * board for it was taught and checked. A plan with a structure draft waiting
 * is left alone - that is a bigger decision, and the two must not be mixed.
 */
export function derivedAdaptation(
  plan: AdaptablePlan,
  lessons: Pick<Lesson, "id" | "planCheck">[],
  now: string,
): DerivedAdaptation {
  if (!adaptationOpen(plan)) return null;
  if (plan.proposal || plan.drafting) return null;
  const objectives = live(plan.objectives);
  if (!objectives.length) return null;
  const met = objectiveProgress(plan, lessons).find((row) => row.status === "met" && row.refs.length > 0);
  if (!met) return null;
  const objective = objectives.find((o) => o.id === met.id);
  if (!objective) return null;

  const already = standing(plan, objective.id);
  if (already) return { existing: already };

  return {
    proposal: {
      id: randomUUID(),
      kind: "skip_objective",
      objectiveId: objective.id,
      milestoneId: objective.milestoneId,
      evidenceRefs: met.refs,
      reason: `Skip ${quote(objective.text)}: ${met.why} Every lesson on the board for it was taught and checked, so nothing is left to teach. It stays in the plan's history.`,
      baseRevision: planRevision(plan),
      authorisation: "tutor_approval",
      createdAt: now,
      status: "proposed",
    },
  };
}

/** What the tutor did. Only "approve" changes the plan, and only after the checks. */
export type AdaptationDecision = "approve" | "reject";

/** The lessons, as they are now, whose checks the plan's progress is read from. */
export type AdaptationLessons = Pick<Lesson, "id" | "planCheck">[];

export type AdaptationOutcome =
  | { patch: Partial<LessonPlan> }
  /** A stale suggestion: the plan moved on. Recorded as stale, nothing applied. */
  | { patch: Partial<LessonPlan>; error: string }
  | { error: string };

/**
 * The plan after the tutor's decision on one waiting suggestion. Approving
 * retires the objective (never deletes it) and leaves every card and lesson
 * where it is, so completed lessons keep their history. A suggestion read
 * from a structure that has since changed is marked stale and refused; a
 * paused plan is not changed at all. Rejecting records the decision and
 * changes nothing else.
 */
export function decidedAdaptation(
  plan: AdaptablePlan,
  proposalId: string,
  decision: AdaptationDecision,
  now: string,
  /**
   * The lessons whose checks the plan's progress is read from (F08-T06). The
   * plan's structure can stay exactly as it was while its evidence moves: a
   * corrected check can take an objective from met back to not reached. Where
   * these are given, a skip suggestion is re-read against them before it is
   * applied, so it goes stale with the evidence rather than skipping work that
   * is no longer done. Callers that do not read evidence pass nothing and get
   * the structure check alone, as before.
   */
  lessons?: AdaptationLessons,
): AdaptationOutcome {
  const adaptations = plan.adaptations ?? [];
  const waiting = adaptations.find((a) => a.id === proposalId && a.status === "proposed");
  if (!waiting) return { error: "This suggestion is no longer waiting. Open the plan again." };

  if (decision === "reject") {
    return {
      patch: {
        adaptations: adaptations.map((a) => (a.id === waiting.id ? { ...a, status: "rejected", decidedAt: now } : a)),
      },
    };
  }

  if (!adaptationOpen(plan)) {
    return {
      error:
        plan.lifecycle === "paused"
          ? "This plan is paused. Resume it before changing its plan."
          : "This plan is closed. Restore it first.",
    };
  }

  const stale = (why = "The plan has moved on since this was suggested. Nothing was changed."): AdaptationOutcome => ({
    patch: { adaptations: adaptations.map((a) => (a.id === waiting.id ? { ...a, status: "stale", decidedAt: now } : a)) },
    error: why,
  });
  if (planRevision(plan) !== waiting.baseRevision) return stale();
  if (!(plan.objectives ?? []).some((o) => o.id === waiting.objectiveId && !o.retiredAt)) return stale();
  // The structure can stand while its evidence moves (F08-T06): an objective
  // that is no longer met must not be skipped on the strength of an old check.
  if (
    lessons &&
    waiting.kind === "skip_objective" &&
    !objectiveProgress(plan, lessons).some((r) => r.id === waiting.objectiveId && r.status === "met" && r.refs.length)
  ) {
    return stale("The evidence behind this suggestion has changed. Nothing was changed.");
  }

  return {
    patch: {
      objectives: (plan.objectives ?? []).map((o) =>
        o.id === waiting.objectiveId && !o.retiredAt ? { ...o, retiredAt: now } : o,
      ),
      adaptations: adaptations.map((a) =>
        a.id === waiting.id ? { ...a, status: "approved", decidedAt: now } : a,
      ),
    },
  };
}
