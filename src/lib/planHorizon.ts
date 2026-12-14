import type { LessonTimes, PlanCard } from "./types";

/**
 * How far ahead a plan's lessons are suggested (F08, prototype 12 change 6):
 * a stretch of weeks, a number of lessons, or ongoing - always keeping a
 * few lessons ahead. Only topics are suggested; slides are still written
 * when a lesson is opened, never for the whole horizon at once.
 *
 * The number of lessons in a stretch is an estimate from the learner's (or
 * group's) usual lesson times. The schedule itself (F13) stays the authority
 * on dates: this never places a lesson on a day. No imports beyond types, so
 * the browser computes the same numbers the server checks.
 */

export type PlanHorizon =
  | { kind: "weeks"; weeks: number }
  | { kind: "lessons"; count: number }
  | { kind: "ongoing"; ahead: number };

export const HORIZON_WEEKS: { weeks: number; label: string }[] = [
  { weeks: 2, label: "The next 2 weeks" },
  { weeks: 4, label: "A month" },
  { weeks: 8, label: "Two months" },
  { weeks: 12, label: "A term (about 3 months)" },
];

/** One model call suggests at most this many; a longer horizon is asked for in turns. */
export const SUGGEST_BATCH = 12;
/** The most one request adds: a term of two lessons a week, nearly. */
export const SUGGEST_MAX = 24;
/** Ongoing: how many lessons may be kept planned ahead. */
export const AHEAD_MAX = 12;

/** Lessons a week from the usual times; `known` false when no times are set (one a week is assumed). */
export function lessonsPerWeek(times: Pick<LessonTimes, "slots" | "perWeek"> | undefined): { perWeek: number; known: boolean } {
  const slots = times?.slots.length ?? 0;
  if (slots > 0) return { perWeek: slots, known: true };
  if (times?.perWeek && times.perWeek > 0) return { perWeek: times.perWeek, known: true };
  return { perWeek: 1, known: false };
}

/** Lessons already on the board and not yet taught. */
export function upcomingOf(cards: Pick<PlanCard, "status">[]): number {
  return cards.filter((c) => c.status === "planned").length;
}

const clamp = (n: number, max: number) => Math.max(0, Math.min(max, Math.round(n)));

/**
 * How many lessons the horizon holds, and how many more to suggest now: a
 * stretch of weeks counts the lessons already planned against it, so asking
 * for "a month" twice does not plan two months.
 */
export function horizonCount(h: PlanHorizon, perWeek: number, upcoming: number): { fits: number; toAdd: number } {
  if (h.kind === "lessons") return { fits: h.count, toAdd: clamp(h.count, SUGGEST_MAX) };
  if (h.kind === "ongoing") return { fits: h.ahead, toAdd: clamp(h.ahead - upcoming, AHEAD_MAX) };
  const fits = Math.max(1, Math.round(h.weeks * perWeek));
  return { fits, toAdd: clamp(fits - upcoming, SUGGEST_MAX) };
}

/** A horizon from a request, or null when it is not one of ours. */
export function cleanHorizon(v: unknown): PlanHorizon | null {
  if (!v || typeof v !== "object") return null;
  const o = v as Record<string, unknown>;
  const int = (x: unknown, min: number, max: number) => (Number.isInteger(x) && (x as number) >= min && (x as number) <= max ? (x as number) : null);
  if (o.kind === "weeks") {
    const weeks = int(o.weeks, 1, 26);
    return weeks === null ? null : { kind: "weeks", weeks };
  }
  if (o.kind === "lessons") {
    const count = int(o.count, 1, SUGGEST_MAX);
    return count === null ? null : { kind: "lessons", count };
  }
  if (o.kind === "ongoing") {
    const ahead = int(o.ahead, 1, AHEAD_MAX);
    return ahead === null ? null : { kind: "ongoing", ahead };
  }
  return null;
}

/** "A month", "8 lessons", "Ongoing, 4 ahead": how the plan's horizon reads. */
export function horizonText(h: PlanHorizon): string {
  if (h.kind === "lessons") return `${h.count} lesson${h.count === 1 ? "" : "s"}`;
  if (h.kind === "ongoing") return `Ongoing, ${h.ahead} lesson${h.ahead === 1 ? "" : "s"} ahead`;
  return HORIZON_WEEKS.find((x) => x.weeks === h.weeks)?.label ?? `${h.weeks} weeks`;
}
