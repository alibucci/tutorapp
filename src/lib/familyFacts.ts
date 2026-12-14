/**
 * Three plain facts for the family's pages (UI/UX V2, prototypes 22 and 24):
 * the next lesson, this week's homework, and this week's lessons. Counts and
 * a date only - never a score. "This week" is Monday to Sunday on the
 * learner's own clock; the next lesson comes from the tutor's lesson times,
 * dated changes included (FF-005).
 */
import { homeworkDone } from "./homework";
import { addDays, occurrencesBetween, weekdayOf } from "./lessonTimes";
import type { Lesson, LessonTimes } from "./types";

export type FamilyFacts = {
  /** The next lesson from now, or null when no times are set. */
  next: { date: string; time: string; today: boolean } | null;
  /** Homework sent this week, and how much of it is finished. */
  homework: { sent: number; done: number };
  /** Lessons held this week (not homework-only practice). */
  lessons: number;
};

/** Y-M-D and H:M on a clock in `timezone`. */
export function clockIn(timezone: string, now: Date): { date: string; time: string } {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", {
      timeZone: timezone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    })
      .formatToParts(now)
      .map((p) => [p.type, p.value]),
  );
  return { date: `${parts.year}-${parts.month}-${parts.day}`, time: `${parts.hour}:${parts.minute}` };
}

export function familyFacts(input: {
  times?: LessonTimes;
  lessons: Pick<Lesson, "createdAt" | "kind" | "homework" | "review">[];
  timezone: string;
  now?: Date;
}): FamilyFacts {
  const now = input.now ?? new Date();
  const here = clockIn(input.timezone, now);
  const monday = addDays(here.date, -((weekdayOf(here.date) + 6) % 7));
  const sunday = addDays(monday, 6);
  const day = (iso: string) => clockIn(input.timezone, new Date(iso)).date;
  const inWeek = (iso?: string) => Boolean(iso) && day(iso!) >= monday && day(iso!) <= sunday;

  let next: FamilyFacts["next"] = null;
  if (input.times) {
    const coming = occurrencesBetween(input.times, here.date, addDays(here.date, 27)).find(
      (o) => o.date > here.date || o.end > here.time,
    );
    if (coming) next = { date: coming.date, time: coming.time, today: coming.date === here.date };
  }
  const sent = input.lessons.filter((l) => l.homework?.sentAt && inWeek(l.homework.sentAt));
  return {
    next,
    homework: { sent: sent.length, done: sent.filter((l) => homeworkDone(l.homework)).length },
    lessons: input.lessons.filter((l) => l.kind !== "practice" && !l.review && inWeek(l.createdAt)).length,
  };
}
