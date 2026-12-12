/**
 * When a learner (or a saved group) usually has their lesson: the days, a
 * start time on each, and how long a lesson lasts. The tutor's own timetable,
 * set in Add a student, the student's page and the group form; Home builds
 * Today / This week and the next lesson from it.
 *
 * Times are the tutor's wall clock ("16:30"), as they typed them: Home reads
 * them in the tutor's browser, on the tutor's day. No time zone is stored -
 * nothing converts them, and nothing is sent to the family.
 */

import type { LessonSlot, LessonTimes } from "./types";

export type { LessonSlot, LessonTimes };

/** The lengths the form offers; any whole number in range is accepted. */
export const LESSON_LENGTHS = [30, 45, 60, 90] as const;
export const LESSON_MINUTES_MIN = 15;
export const LESSON_MINUTES_MAX = 240;
export const DEFAULT_LESSON_MINUTES = 45;
/** Two a day, every day, is already more than any tutor's usual week. */
export const SLOTS_MAX = 14;

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

/** Monday first: the order a week is read in. */
export const WEEK_ORDER = [1, 2, 3, 4, 5, 6, 0] as const;
const rank = (day: number) => (day + 6) % 7;

/** "9:05" and "09:05" both mean nine past five; stored as "09:05". */
function readTime(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const m = /^(\d{1,2}):(\d{2})$/.exec(value.trim());
  if (!m) return null;
  const t = `${m[1].padStart(2, "0")}:${m[2]}`;
  return TIME.test(t) ? t : null;
}

/**
 * What a form sent, checked. `undefined`: nothing sent, nothing changes.
 * `null`: something is wrong, refuse it. `false`: cleared - no usual lessons.
 * Otherwise the times to store, without their date stamp.
 */
export function readLessonTimes(raw: unknown): Omit<LessonTimes, "updatedAt"> | false | null | undefined {
  if (raw === undefined) return undefined;
  if (raw === null) return false;
  if (typeof raw !== "object" || Array.isArray(raw)) return null;
  const { slots, minutes } = raw as { slots?: unknown; minutes?: unknown };
  if (!Array.isArray(slots) || slots.length > SLOTS_MAX) return null;
  const out: LessonSlot[] = [];
  for (const s of slots) {
    if (!s || typeof s !== "object") return null;
    const { day, time } = s as { day?: unknown; time?: unknown };
    const t = readTime(time);
    if (typeof day !== "number" || !Number.isInteger(day) || day < 0 || day > 6 || !t) return null;
    if (!out.some((o) => o.day === day && o.time === t)) out.push({ day, time: t });
  }
  if (!out.length) return false;
  const length = minutes === undefined ? DEFAULT_LESSON_MINUTES : minutes;
  if (typeof length !== "number" || !Number.isInteger(length) || length < LESSON_MINUTES_MIN || length > LESSON_MINUTES_MAX) {
    return null;
  }
  out.sort((a, b) => rank(a.day) - rank(b.day) || a.time.localeCompare(b.time));
  return { slots: out, minutes: length };
}

/** "16:30" plus 45 minutes is "17:15"; past midnight wraps round. */
export function endOf(time: string, minutes: number): string {
  const [h, m] = time.split(":").map(Number);
  const total = (h * 60 + m + minutes) % (24 * 60);
  return `${String(Math.floor(total / 60)).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`;
}

/** A usual lesson as Home reads it; `time` is absent for a day with no time set. */
export type UsualLesson = { day: number; time?: string; end?: string };

/**
 * A learner's usual lessons. The times set here win; a learner who has none
 * yet but has lesson days in their Smart Review schedule (the older place for
 * them) shows those days, without a time - nothing is made up.
 */
export function usualLessons(owner: { lessonTimes?: LessonTimes; schedule?: { lessonDays?: number[] } }): UsualLesson[] {
  const set = owner.lessonTimes;
  if (set?.slots.length) {
    return set.slots.map((s) => ({ day: s.day, time: s.time, end: endOf(s.time, set.minutes) }));
  }
  return [...new Set(owner.schedule?.lessonDays ?? [])].sort((a, b) => rank(a) - rank(b)).map((day) => ({ day }));
}

/** Minutes after midnight, for ordering a day's lessons; untimed ones last. */
export function minuteOfDay(time: string | undefined): number {
  if (!time) return 24 * 60;
  const [h, m] = time.split(":").map(Number);
  return h * 60 + m;
}

const SHORT_DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/** "Tue 16:30–17:15, Thu 16:30–17:15", for a line under a name. */
export function lessonTimesText(t: LessonTimes): string {
  return t.slots.map((s) => `${SHORT_DAYS[s.day]} ${s.time}–${endOf(s.time, t.minutes)}`).join(", ");
}
