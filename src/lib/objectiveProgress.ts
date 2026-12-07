import { isActivityPoint } from "./coverage";
import type { Lesson, LessonPlan, PlanCheck, PlanObjective } from "./types";

/**
 * How far each of a plan's objectives has got (F08-T03), read from what the
 * lessons and their checks already recorded - no model call, no store, and
 * nothing cached, so a corrected check changes the status on the next read.
 *
 * A card says which objective(s) it works on; the lesson taught from it
 * carries a plan check that says, point by point, what was done, partly done,
 * not reached or could not be told. A card's check is read once, by the
 * lesson the card was taught from, so a group's check stays one record
 * however many children's lessons lead back to it.
 *
 * "Met" is deliberately hard: every lesson on the board for the objective
 * must have been taught, checked, and have reached every point of that check.
 * A completed lesson alone proves it happened, not that anything was learnt,
 * and a plan check's verdicts are about the lesson, not a test score. A card
 * marked done with no check behind it is "nothing recorded", never "met".
 *
 * The honest limit of this reading: a check's points are the lesson's, not
 * the objective's, so a card that serves two objectives lends both of them
 * its points. The plan's checks record no per-objective verdict; this is the
 * thinnest reading that uses only what is stored.
 */

export type ObjectiveStatus = "met" | "partly" | "not_yet" | "nothing_recorded" | "history";

/** The words the tutor sees, for the status tag. */
export const OBJECTIVE_STATUS_LABEL: Record<ObjectiveStatus, string> = {
  met: "Met",
  partly: "Partly",
  not_yet: "Not yet",
  nothing_recorded: "Nothing recorded",
  history: "History",
};

export type ObjectiveProgress = {
  id: string;
  /** The milestone it belongs to, for grouping. */
  milestoneId: string;
  text: string;
  status: ObjectiveStatus;
  /** Why, in plain words, with the counts it was read from. */
  why: string;
  /**
   * The lessons whose checks this was read from (stable lesson ids), so the
   * tutor's own record is always behind the status.
   */
  refs: string[];
  /** Lessons on the board for it (a moved-away card is not one). */
  lessons: number;
  /** Of those, the ones with a check that had something to say. */
  checked: number;
  /** Points of those checks, by verdict. Never a percentage. */
  points: { done: number; partial: number; missed: number; unclear: number };
};

type Tally = ObjectiveProgress["points"];

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/**
 * A check's points, without the activities: whether an activity took place
 * is about the lesson happening, not about what the objective reached. Null
 * when the check has nothing about its points either way.
 */
function tallyOf(check: PlanCheck | undefined): Tally | null {
  if (!check) return null;
  const keep = (points: string[]) => points.filter((p) => !isActivityPoint(p));
  const done = keep(check.done);
  const partial = keep(check.partial);
  const missed = keep(check.missed);
  const unclear = keep(check.unclear ?? []);
  if (!done.length && !partial.length && !missed.length && !unclear.length) return null;
  return { done: done.length, partial: partial.length, missed: missed.length, unclear: unclear.length };
}

/** The points the check had a verdict on. Unclear is evidence that it could not tell, not a verdict. */
const verdicts = (t: Tally) => t.done + t.partial + t.missed;
const allPoints = (t: Tally) => verdicts(t) + t.unclear;

/**
 * One objective's status from its cards' checks. `cards` are the plan's
 * cards still working on it, `lessonOf` finds the lesson a card was taught
 * from. Split out so the reasons stay readable and the rule is one place.
 */
function statusOf(
  objective: PlanObjective,
  cards: { id: string; status: string; lessonId?: string }[],
  lessonOf: (id: string) => Pick<Lesson, "id" | "planCheck"> | undefined,
): ObjectiveProgress {
  const total: Tally = { done: 0, partial: 0, missed: 0, unclear: 0 };
  const refs: string[] = [];
  const lessonsSeen = new Set<string>();
  let checkedCards = 0;
  let taughtUnchecked = 0;
  let stillPlanned = 0;
  for (const card of cards) {
    const lesson = card.lessonId ? lessonOf(card.lessonId) : undefined;
    const tally = tallyOf(lesson?.planCheck);
    if (tally && lesson) {
      checkedCards++;
      if (!lessonsSeen.has(lesson.id)) {
        lessonsSeen.add(lesson.id);
        refs.push(lesson.id);
        total.done += tally.done;
        total.partial += tally.partial;
        total.missed += tally.missed;
        total.unclear += tally.unclear;
      }
    } else if (card.status === "done") {
      taughtUnchecked++;
    } else {
      stillPlanned++;
    }
  }
  const lessons = cards.length;
  const checked = refs.length;
  const quoted = allPoints(total);
  const row = (status: ObjectiveStatus, why: string): ObjectiveProgress => ({
    id: objective.id,
    milestoneId: objective.milestoneId,
    text: objective.text,
    status,
    why,
    refs,
    lessons,
    checked,
    points: total,
  });

  if (!lessons) return row("nothing_recorded", "No lesson on the board works on it yet.");

  if (!checkedCards) {
    if (!taughtUnchecked) return row("nothing_recorded", `${plural(stillPlanned, "lesson")} on the board, none taught yet.`);
    const rest = stillPlanned ? ` ${plural(stillPlanned, "lesson")} still planned.` : "";
    return row(
      "nothing_recorded",
      `${plural(taughtUnchecked, "lesson")} taught, but ${taughtUnchecked === 1 ? "its check has" : "their checks have"} not recorded what ${taughtUnchecked === 1 ? "it" : "they"} reached yet.${rest}`,
    );
  }

  if (!verdicts(total)) {
    return row("nothing_recorded", "The check could not tell whether its points were reached; the tutor confirms.");
  }

  if (total.done === quoted && checkedCards === lessons) {
    return row("met", `All ${plural(quoted, "point")} reached, across ${plural(checked, "checked lesson")}.`);
  }

  const left: string[] = [];
  if (taughtUnchecked) left.push(`${plural(taughtUnchecked, "taught lesson")} ${taughtUnchecked === 1 ? "has" : "have"} nothing recorded`);
  if (stillPlanned) left.push(`${plural(stillPlanned, "lesson")} still planned`);

  if (total.done > 0 || total.partial > 0) {
    const parts = [`${total.done} of ${plural(quoted, "point")} reached`];
    if (total.partial) parts.push(`${total.partial} partly`);
    if (total.missed) parts.push(`${total.missed} not reached`);
    if (total.unclear) parts.push(`${total.unclear} the check could not tell`);
    return row("partly", `${parts.join(", ")}${left.length ? `; ${left.join(", ")}` : ""}.`);
  }

  return row(
    "not_yet",
    `Taught and checked, but none of the points the check could tell about were reached${total.unclear ? ` (${total.unclear} could not be told)` : ""}${left.length ? `; ${left.join(", ")}` : ""}.`,
  );
}

/**
 * Every objective on the plan, with its derived status: the live ones for the
 * tutor to read, and the retired ones as history (never counted as met, and
 * never deleted). Order follows the plan's own list.
 */
export function objectiveProgress(
  plan: Pick<LessonPlan, "objectives" | "cards">,
  lessons: Pick<Lesson, "id" | "planCheck">[] = [],
): ObjectiveProgress[] {
  const byId = new Map(lessons.map((l) => [l.id, l]));
  const lessonOf = (id: string) => byId.get(id);
  const cards = [...new Map((plan.cards ?? []).map((c) => [c.id, c])).values()];
  return (plan.objectives ?? []).map((o) => {
    if (o.retiredAt) {
      return {
        id: o.id,
        milestoneId: o.milestoneId,
        text: o.text,
        status: "history" as const,
        why: "Replaced by a newer objective; kept for the record.",
        refs: [],
        lessons: 0,
        checked: 0,
        points: { done: 0, partial: 0, missed: 0, unclear: 0 },
      };
    }
    return statusOf(o, cards.filter((c) => c.status !== "moved" && (c.objectiveIds ?? []).includes(o.id)), lessonOf);
  });
}

/** "2 of 4 objectives met" for a milestone: a rollup of its objectives, never a mastery figure. */
export function milestoneLine(rows: ObjectiveProgress[]): string | undefined {
  const live = rows.filter((r) => r.status !== "history");
  if (!live.length) return undefined;
  const met = live.filter((r) => r.status === "met").length;
  return `${met} of ${plural(live.length, "objective")} met`;
}

/**
 * A milestone's own status, rolled up from its objectives - met only when
 * every one of them is met, partly once any has evidence and progress,
 * not yet when the checks reached none, and nothing recorded while none has
 * a verdict behind it. No count here is a mastery figure.
 */
export function milestoneProgress(rows: ObjectiveProgress[]): { status: ObjectiveStatus; why: string } | undefined {
  const live = rows.filter((r) => r.status !== "history");
  if (!live.length) return undefined;
  const withStatus = (status: ObjectiveStatus) => live.filter((r) => r.status === status).length;
  const met = withStatus("met");
  const partly = withStatus("partly");
  const notYet = withStatus("not_yet");
  if (met === live.length) return { status: "met", why: `All ${plural(live.length, "objective")} met.` };
  if (met || partly) {
    return {
      status: "partly",
      why: `${met} of ${plural(live.length, "objective")} met${partly ? `, ${plural(partly, "objective")} partly` : ""}.`,
    };
  }
  if (notYet) return { status: "not_yet", why: `Checked, but none of its ${plural(live.length, "objective")} met yet.` };
  return { status: "nothing_recorded", why: "No check has recorded progress for its objectives yet." };
}
