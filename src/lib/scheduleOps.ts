/**
 * Changes to a learner's or a group's lessons, as pure operations on their
 * LessonTimes (FF-005, FF-001). The settings form, the one-date controls and
 * the copilot all go through these and then through readLessonTimes, so there
 * is one schedule and one set of rules - no second scheduling engine.
 *
 * Times are the tutor's wall clock ("16:30"), dates "YYYY-MM-DD" on the same
 * clock. Nothing here sends anything to a family or touches homework.
 */

import {
  DEFAULT_LESSON_MINUTES,
  LESSON_MINUTES_MAX,
  LESSON_MINUTES_MIN,
  SLOTS_MAX,
  endOf,
  occurrencesOn,
  patternOn,
  readDate,
  readLessonTimes,
  weekdayOf,
} from "./lessonTimes";
import type { LessonSlot, LessonTimes } from "./types";

export type ScheduleOp =
  /** Replace the weekly pattern, now or from a date on (`from`). */
  | { op: "set_weekly"; slots: LessonSlot[]; minutes?: number; from?: string }
  /** One more weekly lesson. */
  | { op: "add_slot"; day: number; time: string; minutes?: number }
  /** Drop one weekly lesson. */
  | { op: "remove_slot"; day: number; time: string }
  /** The usual length, for every weekly lesson without its own. */
  | { op: "set_length"; minutes: number }
  /** Lessons a week planned, with no fixed days (null: none). */
  | { op: "set_per_week"; perWeek: number | null }
  /** The lesson at this date and time does not happen; the series stays. */
  | { op: "cancel_once"; date: string; time: string }
  /** The lesson at this date and time happens at another date or time, once. */
  | { op: "move_once"; date: string; time: string; toDate: string; toTime: string; minutes?: number }
  /** A lesson on one date only. */
  | { op: "add_once"; date: string; time: string; minutes?: number }
  /** Undo a cancelled or moved usual lesson: it is back on its own date and time. */
  | { op: "restore_once"; date: string; time: string }
  /** Clear every usual lesson and dated change. */
  | { op: "clear" };

type Times = Omit<LessonTimes, "updatedAt">;

const empty = (): Times => ({ slots: [], minutes: DEFAULT_LESSON_MINUTES });
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const minutesOk = (m: number | undefined) =>
  m === undefined || (Number.isInteger(m) && m >= LESSON_MINUTES_MIN && m <= LESSON_MINUTES_MAX);

/**
 * The schedule after one change, checked the way a saved form is; or why it
 * cannot be done, in words for the tutor. `today` bounds dated changes: none
 * in the past, so nothing already taught is rewritten.
 */
export function applyScheduleOp(
  current: LessonTimes | undefined,
  op: ScheduleOp,
  today: string,
): { ok: true; times: Times | false } | { ok: false; error: string } {
  const t: Times = current ? structuredClone({ ...current, updatedAt: undefined }) : empty();
  delete (t as Partial<LessonTimes>).updatedAt;
  const bad = (error: string) => ({ ok: false as const, error });
  const timeOk = (time: string) => TIME.test(time);
  const dateOk = (date: string) => Boolean(readDate(date)) && date >= today;

  switch (op.op) {
    case "clear":
      return { ok: true, times: false };
    case "set_weekly": {
      if (!minutesOk(op.minutes)) return bad(`A lesson lasts ${LESSON_MINUTES_MIN} to ${LESSON_MINUTES_MAX} minutes.`);
      if (op.slots.length > SLOTS_MAX) return bad(`At most ${SLOTS_MAX} lessons a week.`);
      if (op.slots.some((s) => !timeOk(s.time) || s.day < 0 || s.day > 6 || !minutesOk(s.minutes))) {
        return bad("One of those days or times is not valid.");
      }
      if (op.from) {
        if (!dateOk(op.from)) return bad("A change to the weekly lessons starts today or later.");
        if (op.from > today) {
          t.next = { from: op.from, slots: op.slots, minutes: op.minutes ?? t.minutes };
          break;
        }
      }
      t.slots = op.slots;
      if (op.minutes) t.minutes = op.minutes;
      delete t.next;
      break;
    }
    case "add_slot": {
      if (!timeOk(op.time) || op.day < 0 || op.day > 6) return bad("That day or time is not valid.");
      if (!minutesOk(op.minutes)) return bad(`A lesson lasts ${LESSON_MINUTES_MIN} to ${LESSON_MINUTES_MAX} minutes.`);
      if (t.slots.some((s) => s.day === op.day && s.time === op.time)) return bad("There is already a lesson then.");
      t.slots.push({ day: op.day, time: op.time, ...(op.minutes && op.minutes !== t.minutes && { minutes: op.minutes }) });
      break;
    }
    case "remove_slot": {
      const before = t.slots.length;
      t.slots = t.slots.filter((s) => !(s.day === op.day && s.time === op.time));
      if (t.slots.length === before) return bad("There is no weekly lesson then.");
      break;
    }
    case "set_length": {
      if (!minutesOk(op.minutes)) return bad(`A lesson lasts ${LESSON_MINUTES_MIN} to ${LESSON_MINUTES_MAX} minutes.`);
      t.minutes = op.minutes;
      // A slot that only matched the old usual length follows the new one.
      t.slots = t.slots.map((s) => (s.minutes === op.minutes ? { day: s.day, time: s.time } : s));
      break;
    }
    case "set_per_week": {
      if (op.perWeek === null) delete t.perWeek;
      else if (!Number.isInteger(op.perWeek) || op.perWeek < 1 || op.perWeek > SLOTS_MAX) return bad(`Between 1 and ${SLOTS_MAX} a week.`);
      else t.perWeek = op.perWeek;
      break;
    }
    case "cancel_once": {
      if (!dateOk(op.date) || !timeOk(op.time)) return bad("Only a lesson from today on can be cancelled.");
      const on = occurrencesOn({ ...t, updatedAt: "" }, op.date).find((o) => o.time === op.time);
      if (!on) return bad("There is no lesson then.");
      if (on.kind === "usual") t.cancelled = [...(t.cancelled ?? []), { date: op.date, time: op.time }];
      else t.extra = (t.extra ?? []).filter((x) => !(x.date === op.date && x.time === op.time));
      break;
    }
    case "move_once": {
      if (!dateOk(op.date) || !dateOk(op.toDate) || !timeOk(op.time) || !timeOk(op.toTime)) {
        return bad("A lesson can be moved from today on, to today or later.");
      }
      if (!minutesOk(op.minutes)) return bad(`A lesson lasts ${LESSON_MINUTES_MIN} to ${LESSON_MINUTES_MAX} minutes.`);
      const on = occurrencesOn({ ...t, updatedAt: "" }, op.date).find((o) => o.time === op.time);
      if (!on) return bad("There is no lesson then to move.");
      if (op.date === op.toDate && op.time === op.toTime && !op.minutes) return bad("That is the same date and time.");
      // A dated lesson just moves; a usual one is cancelled there and placed here.
      if (on.kind === "usual") t.cancelled = [...(t.cancelled ?? []), { date: op.date, time: op.time }];
      const origin = on.kind === "usual" ? { date: op.date, time: op.time } : t.extra?.find((x) => x.date === op.date && x.time === op.time)?.movedFrom;
      t.extra = (t.extra ?? []).filter((x) => !(x.date === op.date && x.time === op.time));
      t.extra.push({ date: op.toDate, time: op.toTime, minutes: op.minutes ?? on.minutes, ...(origin && { movedFrom: origin }) });
      break;
    }
    case "add_once": {
      if (!dateOk(op.date) || !timeOk(op.time)) return bad("A one-off lesson is today or later.");
      if (!minutesOk(op.minutes)) return bad(`A lesson lasts ${LESSON_MINUTES_MIN} to ${LESSON_MINUTES_MAX} minutes.`);
      if (occurrencesOn({ ...t, updatedAt: "" }, op.date).some((o) => o.time === op.time)) return bad("There is already a lesson then.");
      t.extra = [...(t.extra ?? []), { date: op.date, time: op.time, minutes: op.minutes ?? t.minutes }];
      break;
    }
    case "restore_once": {
      if (!dateOk(op.date) || !timeOk(op.time)) return bad("Only a lesson from today on can be put back.");
      const off = (c: { date: string; time: string }) => c.date === op.date && c.time === op.time;
      if (!(t.cancelled ?? []).some(off)) return bad("That lesson was not cancelled or moved.");
      t.cancelled = (t.cancelled ?? []).filter((c) => !off(c));
      // A move is undone whole: the lesson it was moved to goes too.
      t.extra = (t.extra ?? []).filter((x) => !(x.movedFrom && off(x.movedFrom)));
      break;
    }
  }
  const checked = readLessonTimes(t, today);
  if (checked === null || checked === undefined) return bad("That schedule is not valid.");
  return { ok: true, times: checked };
}

const DAY = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const SHORT = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/** "Sun 20 Dec", for a dated lesson in a preview. */
export function dateWords(date: string): string {
  const d = new Date(`${date}T00:00:00Z`);
  return `${SHORT[weekdayOf(date)]} ${d.getUTCDate()} ${d.toLocaleString("en-GB", { month: "short", timeZone: "UTC" })}`;
}

/** What one change does, in a line the tutor confirms before it is saved. */
export function describeScheduleOp(op: ScheduleOp, usualMinutes = DEFAULT_LESSON_MINUTES): string {
  const span = (time: string, minutes?: number) => `${time}–${endOf(time, minutes ?? usualMinutes)}`;
  switch (op.op) {
    case "clear":
      return "Remove every usual lesson and dated change.";
    case "set_weekly": {
      const list = op.slots.map((s) => `${DAY[s.day]} ${span(s.time, s.minutes ?? op.minutes)}`).join(", ") || "no fixed days";
      return `${op.from ? `From ${dateWords(op.from)}, every week` : "Every week"}: ${list}.`;
    }
    case "add_slot":
      return `Add a weekly lesson: every ${DAY[op.day]} ${span(op.time, op.minutes)}.`;
    case "remove_slot":
      return `Stop the weekly lesson on ${DAY[op.day]} at ${op.time}.`;
    case "set_length":
      return `Lessons last ${op.minutes} minutes.`;
    case "set_per_week":
      return op.perWeek === null ? "No planned number a week." : `About ${op.perWeek} lessons a week, no fixed days.`;
    case "cancel_once":
      return `Cancel the lesson on ${dateWords(op.date)} at ${op.time}, this once. The weekly lessons stay.`;
    case "move_once":
      return `Move the lesson on ${dateWords(op.date)} at ${op.time} to ${dateWords(op.toDate)} ${span(op.toTime, op.minutes)}, this once.`;
    case "add_once":
      return `Add one lesson on ${dateWords(op.date)} ${span(op.time, op.minutes)}.`;
    case "restore_once":
      return `Put the lesson on ${dateWords(op.date)} at ${op.time} back as usual.`;
  }
}

/** The pattern in force on a date, for the copilot to say what is there now. */
export { patternOn };

/** A ScheduleOp from a request body, its shape checked (values are checked by applyScheduleOp); null when it is not one. */
export function readScheduleOp(raw: unknown): ScheduleOp | null {
  if (!raw || typeof raw !== "object") return null;
  const o = raw as Record<string, unknown>;
  const str = (k: string) => (typeof o[k] === "string" ? (o[k] as string) : null);
  const int = (k: string) => (typeof o[k] === "number" && Number.isInteger(o[k]) ? (o[k] as number) : null);
  const opt = (k: string) => (o[k] === undefined || o[k] === null ? undefined : int(k) ?? NaN);
  const minutes = opt("minutes");
  if (Number.isNaN(minutes)) return null;
  switch (o.op) {
    case "clear":
      return { op: "clear" };
    case "set_weekly": {
      if (!Array.isArray(o.slots)) return null;
      const slots: LessonSlot[] = [];
      for (const s of o.slots) {
        const x = s as Record<string, unknown>;
        if (typeof x?.day !== "number" || typeof x?.time !== "string") return null;
        if (x.minutes !== undefined && typeof x.minutes !== "number") return null;
        slots.push({ day: x.day, time: x.time, ...(typeof x.minutes === "number" && { minutes: x.minutes }) });
      }
      const from = str("from");
      return { op: "set_weekly", slots, ...(minutes !== undefined && { minutes }), ...(from && { from }) };
    }
    case "add_slot":
    case "remove_slot": {
      const day = int("day");
      const time = str("time");
      if (day === null || !time) return null;
      return o.op === "add_slot" ? { op: "add_slot", day, time, ...(minutes !== undefined && { minutes }) } : { op: "remove_slot", day, time };
    }
    case "set_length":
      return minutes === undefined ? null : { op: "set_length", minutes };
    case "set_per_week":
      return o.perWeek === null ? { op: "set_per_week", perWeek: null } : int("perWeek") === null ? null : { op: "set_per_week", perWeek: int("perWeek")! };
    case "cancel_once":
    case "restore_once":
    case "add_once": {
      const date = str("date");
      const time = str("time");
      if (!date || !time) return null;
      if (o.op === "add_once") return { op: "add_once", date, time, ...(minutes !== undefined && { minutes }) };
      return { op: o.op, date, time };
    }
    case "move_once": {
      const [date, time, toDate, toTime] = [str("date"), str("time"), str("toDate"), str("toTime")];
      if (!date || !time || !toDate || !toTime) return null;
      return { op: "move_once", date, time, toDate, toTime, ...(minutes !== undefined && { minutes }) };
    }
  }
  return null;
}
