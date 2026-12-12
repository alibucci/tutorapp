"use client";

import Link from "next/link";
import { useState } from "react";
import { useClientNow } from "@/lib/useClientNow";
import { Avatar } from "@/components/ui";

export type ScheduleStudent = {
  id: string;
  name: string;
  /** Their usual lesson days, 0 = Sunday, from the student's schedule. */
  days: number[];
  /** Level and game style, already worded. */
  meta: string;
  status: { text: string; tone: string };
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

/** Days from today to a student's next usual lesson day, today counting as 0. */
function daysUntil(days: number[], weekday: number): number | null {
  if (!days.length) return null;
  return Math.min(...days.map((d) => (d - weekday + 7) % 7));
}

function whenWord(offset: number, weekday: number): string {
  if (offset === 0) return "Today";
  if (offset === 1) return "Tomorrow";
  return LONG[(weekday + offset) % 7];
}

/**
 * Today / This week, and the next lesson, from each student's usual lesson
 * days. Worked out in the browser, so "today" is the tutor's own day, not
 * the server's. Lesson times are not stored yet, so none are shown: nothing
 * here is made up.
 */
export function ScheduleCard({ students }: { students: ScheduleStudent[] }) {
  // The server cannot know the tutor's day; render nothing date-bound until mounted.
  const today = useClientNow();
  const [view, setView] = useState<"today" | "week">("today");
  const [picked, setPicked] = useState<number | null>(null);

  const anyDays = students.some((s) => s.days.length > 0);
  const weekday = today?.getDay() ?? 0;
  const shownDay = view === "today" ? weekday : (picked ?? weekday);
  const onDay = (day: number) => students.filter((s) => s.days.includes(day));
  const rows = today ? onDay(shownDay) : [];

  const next = today
    ? students
        .map((s) => ({ s, offset: daysUntil(s.days, weekday) }))
        .filter((x): x is { s: ScheduleStudent; offset: number } => x.offset !== null)
        .sort((a, b) => a.offset - b.offset || a.s.name.localeCompare(b.s.name))[0]
    : undefined;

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

        {view === "week" && today && (
          <div className="v2-week" role="group" aria-label="Pick a day">
            {weekOf(today).map((date) => {
              const day = date.getDay();
              const past = date < new Date(today.getFullYear(), today.getMonth(), today.getDate());
              const count = onDay(day).length;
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
          {!today ? (
            <p className="t-small t-muted py-3">&nbsp;</p>
          ) : !anyDays ? (
            <p className="t-small t-muted py-3">
              No lesson days yet. Set each student&rsquo;s usual days in their learning schedule,
              and they show up here.
            </p>
          ) : rows.length === 0 ? (
            <p className="t-small t-muted py-3">
              No lessons on {view === "today" ? "today" : LONG[shownDay]}&rsquo;s usual days.
            </p>
          ) : (
            rows.map((s) => (
              <div key={s.id} className="v2-day-row">
                <span className="v2-when t-small">{view === "today" ? "Today" : SHORT[shownDay]}</span>
                <Link href={`/student/${s.id}`} className="flex min-w-0 items-center gap-3">
                  <Avatar name={s.name} />
                  <span className="min-w-0">
                    <span className="block truncate font-semibold">{s.name}</span>
                    <span className={`block truncate t-small ${s.status.tone}`}>
                      {s.meta ? `${s.meta} · ` : ""}
                      {s.status.text}
                    </span>
                  </span>
                </Link>
                <Link href={`/student/${s.id}`} className="btn btn-quiet btn-sm rounded-full">
                  Open
                </Link>
              </div>
            ))
          )}
        </div>
        {today && anyDays && (
          <p className="t-caption t-muted mt-2">From each student&rsquo;s usual lesson days.</p>
        )}
      </section>

      {today && next && (
        <section className="card card-pad" aria-labelledby="next-title">
          <div className="v2-head">
            <h2 id="next-title" className="t-title">Next lesson</h2>
            <span className="v2-pill">{whenWord(next.offset, weekday)}</span>
          </div>
          <div className="mt-3 flex items-center gap-3">
            <Avatar name={next.s.name} size="md" />
            <div className="min-w-0 flex-1">
              <p className="truncate t-subtitle font-semibold">{next.s.name}</p>
              {next.s.meta && <p className="truncate t-small t-muted">{next.s.meta}</p>}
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
