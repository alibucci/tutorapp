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

import type { LessonSlot, LessonTimes, ScheduleCancel, ScheduleExtra } from "./types";

export type { LessonSlot, LessonTimes, ScheduleCancel, ScheduleExtra };

/** The lengths the form offers; any whole number in range is accepted. */
export const LESSON_LENGTHS = [30, 45, 60, 90] as const;
export const LESSON_MINUTES_MIN = 15;
export const LESSON_MINUTES_MAX = 240;
export const DEFAULT_LESSON_MINUTES = 45;
/** Two a day, every day, is already more than any tutor's usual week. */
export const SLOTS_MAX = 14;
/** Dated changes kept: a few months of them, never an unbounded list. */
export const DATED_MAX = 120;
/** Dated changes older than this many days are dropped on save: they only ever mattered for the week they were in. */
export const DATED_KEEP_DAYS = 62;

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

const DATE = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
/** "2026-12-20", a real calendar date. */
export function readDate(value: unknown): string | null {
  if (typeof value !== "string" || !DATE.test(value)) return null;
  const d = new Date(`${value}T00:00:00Z`);
  return d.toISOString().slice(0, 10) === value ? value : null;
}

const readMinutes = (value: unknown): number | null =>
  typeof value === "number" && Number.isInteger(value) && value >= LESSON_MINUTES_MIN && value <= LESSON_MINUTES_MAX ? value : null;

/** The weekly slots a form sent: `null` when any is wrong. */
function readSlots(raw: unknown): LessonSlot[] | null {
  if (!Array.isArray(raw) || raw.length > SLOTS_MAX) return null;
  const out: LessonSlot[] = [];
  for (const s of raw) {
    if (!s || typeof s !== "object") return null;
    const { day, time, minutes } = s as { day?: unknown; time?: unknown; minutes?: unknown };
    const t = readTime(time);
    if (typeof day !== "number" || !Number.isInteger(day) || day < 0 || day > 6 || !t) return null;
    const own = minutes === undefined || minutes === null ? undefined : readMinutes(minutes);
    if (own === null) return null;
    if (!out.some((o) => o.day === day && o.time === t)) out.push({ day, time: t, ...(own !== undefined && { minutes: own }) });
  }
  return out.sort((a, b) => rank(a.day) - rank(b.day) || a.time.localeCompare(b.time));
}

/**
 * What a form sent, checked. `undefined`: nothing sent, nothing changes.
 * `null`: something is wrong, refuse it. `false`: cleared - no usual lessons.
 * Otherwise the times to store, without their date stamp. Weekly slots may be
 * empty when there are dated lessons or a planned number a week (FF-005).
 * Dated changes more than DATED_KEEP_DAYS old (by `today`) are dropped.
 */
export function readLessonTimes(
  raw: unknown,
  today: string = new Date().toISOString().slice(0, 10),
): Omit<LessonTimes, "updatedAt"> | false | null | undefined {
  if (raw === undefined) return undefined;
  if (raw === null) return false;
  if (typeof raw !== "object" || Array.isArray(raw)) return null;
  const { slots, minutes, perWeek, cancelled, extra, next } = raw as Record<string, unknown>;
  const weekly = readSlots(slots ?? []);
  if (!weekly) return null;
  const length = minutes === undefined ? DEFAULT_LESSON_MINUTES : readMinutes(minutes);
  if (length === null) return null;
  let planned: number | undefined;
  if (perWeek !== undefined && perWeek !== null) {
    if (typeof perWeek !== "number" || !Number.isInteger(perWeek) || perWeek < 1 || perWeek > SLOTS_MAX) return null;
    planned = perWeek;
  }
  const oldest = addDays(today, -DATED_KEEP_DAYS);
  const off: ScheduleCancel[] = [];
  if (cancelled !== undefined) {
    if (!Array.isArray(cancelled) || cancelled.length > DATED_MAX) return null;
    for (const c of cancelled) {
      const date = readDate((c as ScheduleCancel)?.date);
      const time = readTime((c as ScheduleCancel)?.time);
      if (!date || !time) return null;
      if (date >= oldest && !off.some((o) => o.date === date && o.time === time)) off.push({ date, time });
    }
  }
  const on: ScheduleExtra[] = [];
  if (extra !== undefined) {
    if (!Array.isArray(extra) || extra.length > DATED_MAX) return null;
    for (const e of extra) {
      const x = e as ScheduleExtra;
      const date = readDate(x?.date);
      const time = readTime(x?.time);
      const len = readMinutes(x?.minutes);
      if (!date || !time || len === null) return null;
      let from: ScheduleCancel | undefined;
      if (x.movedFrom !== undefined) {
        const fd = readDate(x.movedFrom?.date);
        const ft = readTime(x.movedFrom?.time);
        if (!fd || !ft) return null;
        from = { date: fd, time: ft };
      }
      if (date >= oldest && !on.some((o) => o.date === date && o.time === time)) {
        on.push({ date, time, minutes: len, ...(from && { movedFrom: from }) });
      }
    }
  }
  let change: LessonTimes["next"];
  if (next !== undefined && next !== null) {
    const n = next as Record<string, unknown>;
    const from = readDate(n.from);
    const nSlots = readSlots(n.slots ?? []);
    const nLen = readMinutes(n.minutes ?? length);
    if (!from || !nSlots || nLen === null) return null;
    change = { from, slots: nSlots, minutes: nLen };
  }
  if (!weekly.length && !on.length && !planned && !change?.slots.length) return false;
  off.sort((a, b) => a.date.localeCompare(b.date) || a.time.localeCompare(b.time));
  on.sort((a, b) => a.date.localeCompare(b.date) || a.time.localeCompare(b.time));
  return {
    slots: weekly,
    minutes: length,
    ...(planned && { perWeek: planned }),
    ...(off.length && { cancelled: off }),
    ...(on.length && { extra: on }),
    ...(change && { next: change }),
  };
}

// ---------------------------------------------------------------- dates

/** The weekday of "YYYY-MM-DD", 0 = Sunday; read as a calendar date, no time zone. */
export function weekdayOf(date: string): number {
  return new Date(`${date}T00:00:00Z`).getUTCDay();
}

/** "2026-12-20" plus n days. */
export function addDays(date: string, n: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** A local Date as "YYYY-MM-DD" on the clock it is read on (the tutor's, in the browser). */
export function ymd(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

// ---------------------------------------------------------------- occurrences

/** One lesson on one date, as the schedule has it. */
export type Occurrence = {
  date: string;
  time: string;
  end: string;
  minutes: number;
  /** usual: the weekly pattern; once: a dated lesson; moved: a usual one on a new date or time. */
  kind: "usual" | "once" | "moved";
};

/** The weekly pattern in force on a date: a change from a date on takes over from that date. */
export function patternOn(t: Pick<LessonTimes, "slots" | "minutes" | "next">, date: string): { slots: LessonSlot[]; minutes: number } {
  return t.next && date >= t.next.from ? t.next : t;
}

/** Every lesson on one date: the pattern's, less those cancelled, plus the dated ones. Earliest first. */
export function occurrencesOn(t: LessonTimes, date: string): Occurrence[] {
  const day = weekdayOf(date);
  const pattern = patternOn(t, date);
  const gone = new Set((t.cancelled ?? []).filter((c) => c.date === date).map((c) => c.time));
  const out: Occurrence[] = pattern.slots
    .filter((s) => s.day === day && !gone.has(s.time))
    .map((s) => {
      const minutes = s.minutes ?? pattern.minutes;
      return { date, time: s.time, minutes, end: endOf(s.time, minutes), kind: "usual" as const };
    });
  for (const x of t.extra ?? []) {
    if (x.date !== date) continue;
    out.push({ date, time: x.time, minutes: x.minutes, end: endOf(x.time, x.minutes), kind: x.movedFrom ? "moved" : "once" });
  }
  return out.sort((a, b) => a.time.localeCompare(b.time));
}

/** Every lesson from `from` to `to`, both included. */
export function occurrencesBetween(t: LessonTimes, from: string, to: string): Occurrence[] {
  const out: Occurrence[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) out.push(...occurrencesOn(t, d));
  return out;
}

/** Whether two lessons on the same date overlap in time (touching end to start does not). */
export function overlap(a: Pick<Occurrence, "date" | "time" | "minutes">, b: Pick<Occurrence, "date" | "time" | "minutes">): boolean {
  if (a.date !== b.date) return false;
  const s1 = minuteOfDay(a.time);
  const s2 = minuteOfDay(b.time);
  return s1 < s2 + b.minutes && s2 < s1 + a.minutes;
}

export type ScheduleConflict = { date: string; time: string; end: string; with: string; withTime: string; withEnd: string };

/**
 * Where a schedule overlaps the tutor's other learners' and groups' lessons,
 * from `from` over `days` days - one line per clash, for the tutor to see
 * before saving (FF-005, FF-001). A clash is shown, never silently refused.
 */
export function scheduleConflicts(
  t: LessonTimes,
  others: { name: string; times?: LessonTimes }[],
  from: string,
  days = 56,
): ScheduleConflict[] {
  const to = addDays(from, days - 1);
  const mine = occurrencesBetween(t, from, to);
  const out: ScheduleConflict[] = [];
  for (const other of others) {
    if (!other.times) continue;
    const theirs = occurrencesBetween(other.times, from, to);
    for (const a of mine) {
      for (const b of theirs) {
        if (overlap(a, b)) out.push({ date: a.date, time: a.time, end: a.end, with: other.name, withTime: b.time, withEnd: b.end });
      }
    }
  }
  return out;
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
    return set.slots.map((s) => ({ day: s.day, time: s.time, end: endOf(s.time, s.minutes ?? set.minutes) }));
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
  const weekly = t.slots.map((s) => `${SHORT_DAYS[s.day]} ${s.time}–${endOf(s.time, s.minutes ?? t.minutes)}`).join(", ");
  if (weekly) return weekly;
  return t.perWeek ? `About ${t.perWeek} a week, no fixed days` : "No fixed days";
}
