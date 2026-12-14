"use client";

import Link from "next/link";
import { useState } from "react";
import { useClientNow } from "@/lib/useClientNow";
import { minuteOfDay, occurrencesOn, ymd, type UsualLesson } from "@/lib/lessonTimes";
import type { LessonTimes } from "@/lib/types";
import { Avatar } from "@/components/ui";
import type { Face } from "@/lib/avatarLook";

/** A student or a saved group, with their usual lessons. */
export type ScheduleEntry = {
  id: string;
  name: string;
  /** A learner's drawn face or photo; a group has none. */
  face?: Face;
  href: string;
  /** From lessonTimes.ts usualLessons: a day, and a time when one is set. */
  lessons: UsualLesson[];
  /**
   * The schedule itself, when set: read per date so a lesson moved,
   * cancelled or added for one date shows on that date (FF-005).
   */
  times?: LessonTimes;
  /** Level and game style, or how many children; already worded. */
  meta: string;
  status?: { text: string; tone: string };
};

const SHORT = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const LONG = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

/** Monday-first week around today: seven dates, today among them. */
function weekOf(today: Date): Date[] {
  const monday = new Date(today);
  monday.setDate(today.getDate() - ((today.getDay() + 6) % 7));
  return Array.from({ length: 7 }, (_, i) => {
    const d = new Date(monday);
    d.setDate(monday.getDate() + i);
    return d;
  });
}

type Row = { entry: ScheduleEntry; lesson: UsualLesson & { once?: boolean } };

/** One date's lessons, earliest first; a day with no time set comes last. */
function rowsOn(entries: ScheduleEntry[], date: Date): Row[] {
  const day = date.getDay();
  const on = ymd(date);
  return entries
    .flatMap((entry) =>
      entry.times
        ? occurrencesOn(entry.times, on).map((o) => ({ entry, lesson: { day, time: o.time, end: o.end, once: o.kind !== "usual" } }))
        : entry.lessons.filter((l) => l.day === day).map((lesson) => ({ entry, lesson })),
    )
    .sort((a, b) => minuteOfDay(a.lesson.time) - minuteOfDay(b.lesson.time) || a.entry.name.localeCompare(b.entry.name));
}

/**
 * The next lesson from now: later today (one under way counts), then the
 * days after. A lesson with no time set counts for its whole day.
 */
function nextLesson(entries: ScheduleEntry[], now: Date): (Row & { offset: number }) | undefined {
  const minute = now.getHours() * 60 + now.getMinutes();
  for (let offset = 0; offset < 8; offset++) {
    const date = new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset);
    const rows = rowsOn(entries, date).filter(
      ({ lesson }) => offset > 0 || !lesson.end || minuteOfDay(lesson.end) > minute || minuteOfDay(lesson.end) < minuteOfDay(lesson.time),
    );
    if (rows.length) return { ...rows[0], offset };
  }
  return undefined;
}

/** "In 2 h 20 min", "Now", "Tomorrow 16:30", "Thursday". */
function whenWords(offset: number, lesson: UsualLesson, now: Date): string {
  if (offset === 0 && lesson.time) {
    const left = minuteOfDay(lesson.time) - (now.getHours() * 60 + now.getMinutes());
    if (left <= 0) return "Now";
    const h = Math.floor(left / 60);
    const m = left % 60;
    return `In ${h ? `${h} h ` : ""}${h && !m ? "" : `${m} min`}`.trim();
  }
  const day = offset === 0 ? "Today" : offset === 1 ? "Tomorrow" : LONG[(now.getDay() + offset) % 7];
  return lesson.time ? `${day} ${lesson.time}` : day;
}

/**
 * Today / This week, and the next lesson, from each student's and group's
 * usual lessons. Worked out in the browser, so "today" and "now" are the
 * tutor's own, not the server's. A learner with days but no time shows the
 * day alone: nothing here is made up.
 */
export function ScheduleCard({ entries }: { entries: ScheduleEntry[] }) {
  // The server cannot know the tutor's day; render nothing date-bound until mounted.
  const now = useClientNow();
  const [view, setView] = useState<"today" | "week">("today");
  const [picked, setPicked] = useState<number | null>(null);

  const anyLessons = entries.some((e) => e.lessons.length > 0 || Boolean(e.times));
  const weekday = now?.getDay() ?? 0;
  const shownDay = view === "today" ? weekday : (picked ?? weekday);
  const week = now ? weekOf(now) : [];
  const shownDate = week.find((d) => d.getDay() === shownDay);
  const rows = now && shownDate ? rowsOn(entries, shownDate) : [];
  const minute = now ? now.getHours() * 60 + now.getMinutes() : 0;
  const next = now ? nextLesson(entries, now) : undefined;

  return (
    <>
      <section className="card card-focus card-pad" aria-labelledby="schedule-title">
        <div className="v2-head">
          <h2 id="schedule-title" className="t-title">Schedule</h2>
          <div className="v2-seg" role="group" aria-label="Show">
            <button type="button" aria-pressed={view === "today"} onClick={() => setView("today")}>
              Today
            </button>
            <button type="button" aria-pressed={view === "week"} onClick={() => setView("week")}>
              This week
            </button>
          </div>
        </div>

        {view === "week" && now && (
          <div className="v2-week" role="group" aria-label="Pick a day">
            {weekOf(now).map((date) => {
              const day = date.getDay();
              const past = date < new Date(now.getFullYear(), now.getMonth(), now.getDate());
              const count = rowsOn(entries, date).length;
              return (
                <button
                  key={day}
                  type="button"
                  aria-pressed={day === shownDay}
                  data-past={past}
                  onClick={() => setPicked(day)}
                  aria-label={`${LONG[day]} ${date.getDate()}: ${count} ${count === 1 ? "lesson" : "lessons"}`}
                >
                  <span>
                    {SHORT[day]} {date.getDate()}
                  </span>
                  <b>{count || "–"}</b>
                </button>
              );
            })}
          </div>
        )}

        <div className="mt-2">
          {!now ? (
            <p className="t-small t-muted py-3">&nbsp;</p>
          ) : !anyLessons ? (
            <p className="t-small t-muted py-3">
              No lessons set yet. Add each student&rsquo;s lesson days and times in their Settings, and
              they show up here.
            </p>
          ) : rows.length === 0 ? (
            <p className="t-small t-muted py-3">No lessons {view === "today" ? "today" : `on ${LONG[shownDay]}`}.</p>
          ) : (
            rows.map(({ entry, lesson }) => {
              const done = view === "today" && lesson.end !== undefined && minuteOfDay(lesson.end) <= minute
                && minuteOfDay(lesson.end) > minuteOfDay(lesson.time);
              return (
                <div key={`${entry.id}-${lesson.day}-${lesson.time ?? ""}`} className="v2-day-row" data-past={done}>
                  <span className="v2-when t-small">
                    {lesson.time ? `${lesson.time} – ${lesson.end}` : view === "today" ? "Today" : SHORT[shownDay]}
                  </span>
                  <Link href={entry.href} className="flex min-w-0 items-center gap-3">
                    <Avatar name={entry.name} face={entry.face} />
                    <span className="min-w-0">
                      <span className="block truncate font-semibold">{entry.name}</span>
                      <span className={`block truncate t-small ${entry.status?.tone ?? "t-muted"}`}>
                        {/* The time column is hidden on a phone; there the time leads the line. */}
                        {lesson.time && <span className="v2-when-sm">{`${lesson.time}–${lesson.end} · `}</span>}
                        {[lesson.once ? "this date only" : "", entry.meta, entry.status?.text].filter(Boolean).join(" · ")}
                      </span>
                    </span>
                  </Link>
                  <Link href={entry.href} className="btn btn-quiet btn-sm rounded-full">
                    Open
                  </Link>
                </div>
              );
            })
          )}
        </div>
      </section>

      {now && next && (
        <section className="card card-pad" aria-labelledby="next-title">
          <div className="v2-head">
            <h2 id="next-title" className="t-title">Next lesson</h2>
            <span className="v2-pill">{whenWords(next.offset, next.lesson, now)}</span>
          </div>
          <div className="mt-3 flex items-center gap-3">
            <Avatar name={next.entry.name} size="md" face={next.entry.face} />
            <div className="min-w-0 flex-1">
              <p className="truncate t-subtitle font-semibold">{next.entry.name}</p>
              <p className="truncate t-small t-muted">
                {[next.lesson.time && `${next.lesson.time}–${next.lesson.end}`, next.entry.meta].filter(Boolean).join(" · ")}
              </p>
            </div>
            <Link href="/lesson/new" className="btn btn-primary btn-sm rounded-full">
              Prepare
            </Link>
          </div>
        </section>
      )}
    </>
  );
}
