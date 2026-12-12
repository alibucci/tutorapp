"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { api } from "@/lib/api";
import { DEFAULT_LESSON_MINUTES, LESSON_LENGTHS, WEEK_ORDER, endOf } from "@/lib/lessonTimes";
import type { LessonSlot, LessonTimes } from "@/lib/types";

const SHORT = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const LONG = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const FIRST_TIME = "16:00";

/** What the form holds: the days with a time each, and the length. */
export type TimesDraft = { slots: LessonSlot[]; minutes: number };

export const timesDraftOf = (t?: LessonTimes): TimesDraft => ({
  slots: t?.slots.map((s) => ({ ...s })) ?? [],
  minutes: t?.minutes ?? DEFAULT_LESSON_MINUTES,
});

/** What the API takes: null clears them. */
export const timesOf = (d: TimesDraft) => (d.slots.length ? { slots: d.slots, minutes: d.minutes } : null);

/** A day picked with its time box emptied cannot be saved. */
export const timesComplete = (d: TimesDraft) => d.slots.every((s) => /^\d{2}:\d{2}$/.test(s.time));

const rank = (day: number) => (day + 6) % 7;

/**
 * Usual lesson days, a start time on each, and the length. Controlled: the
 * form it sits in saves it. A day picked takes the last time typed, since
 * most learners come at the same time each week.
 */
export function LessonTimesFields({
  draft,
  onChange,
  legend = "Lesson days and times",
}: {
  draft: TimesDraft;
  onChange: (next: TimesDraft) => void;
  legend?: string;
}) {
  const picked = (day: number) => draft.slots.some((s) => s.day === day);
  const lastTime = draft.slots.at(-1)?.time || FIRST_TIME;

  function toggle(day: number) {
    const slots = picked(day)
      ? draft.slots.filter((s) => s.day !== day)
      : [...draft.slots, { day, time: lastTime }].sort((a, b) => rank(a.day) - rank(b.day) || a.time.localeCompare(b.time));
    onChange({ ...draft, slots });
  }

  const setTime = (i: number, time: string) =>
    onChange({ ...draft, slots: draft.slots.map((s, j) => (j === i ? { ...s, time } : s)) });

  const lengths: number[] = LESSON_LENGTHS.includes(draft.minutes as (typeof LESSON_LENGTHS)[number])
    ? [...LESSON_LENGTHS]
    : [...LESSON_LENGTHS, draft.minutes].sort((a, b) => a - b);

  return (
    <fieldset className="stack-sm">
      <legend className="label">{legend}</legend>
      <div className="flex flex-wrap gap-1.5" role="group" aria-label="Days">
        {WEEK_ORDER.map((d) => (
          <button
            key={d}
            type="button"
            aria-pressed={picked(d)}
            aria-label={LONG[d]}
            onClick={() => toggle(d)}
            className={`btn btn-sm ${picked(d) ? "btn-primary" : "btn-quiet"}`}
          >
            {SHORT[d]}
          </button>
        ))}
      </div>

      {draft.slots.length > 0 && (
        <div className="stack-sm">
          {draft.slots.map((s, i) => (
            <label key={`${s.day}-${i}`} className="lesson-time-row">
              <span className="t-small font-semibold">{LONG[s.day]}</span>
              <input
                type="time"
                value={s.time}
                onChange={(e) => setTime(i, e.target.value)}
                className="field"
                aria-label={`${LONG[s.day]} start time`}
                required
              />
              {/^\d{2}:\d{2}$/.test(s.time) && (
                <span className="t-small t-muted">to {endOf(s.time, draft.minutes)}</span>
              )}
            </label>
          ))}
          <label className="lesson-time-row">
            <span className="t-small font-semibold">Length</span>
            <select
              value={draft.minutes}
              onChange={(e) => onChange({ ...draft, minutes: Number(e.target.value) })}
              className="field"
            >
              {lengths.map((m) => (
                <option key={m} value={m}>
                  {m} min
                </option>
              ))}
            </select>
          </label>
        </div>
      )}
      <span className="hint">
        On your own clock. Home shows them as today&rsquo;s and this week&rsquo;s lessons. Nothing is sent to the family.
      </span>
    </fieldset>
  );
}

/** The usual lessons on the student's page, saved on their own. */
export function LessonTimesPanel({
  studentId,
  studentName,
  times,
}: {
  studentId: string;
  studentName: string;
  times?: LessonTimes;
}) {
  const router = useRouter();
  const [draft, setDraft] = useState(() => timesDraftOf(times));
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ warn: boolean; text: string } | null>(null);
  const changed = JSON.stringify(timesOf(draft)) !== JSON.stringify(timesOf(timesDraftOf(times)));

  async function save() {
    setBusy(true);
    setNote(null);
    const r = await api(`/api/students/${studentId}`, { method: "PATCH", json: { lessonTimes: timesOf(draft) } });
    setBusy(false);
    if (!r.ok) return setNote({ warn: true, text: r.error });
    setNote({ warn: false, text: "Saved." });
    router.refresh();
  }

  return (
    <section className="card card-pad stack-sm" aria-labelledby="lesson-times-title">
      <h2 id="lesson-times-title" className="t-title">
        Lessons
      </h2>
      <p className="t-small t-muted">When {studentName} usually has a lesson with you.</p>
      <LessonTimesFields draft={draft} onChange={setDraft} legend="Days and times" />
      {note && (
        <p className={`note ${note.warn ? "note-warn" : "note-quiet"} t-small`} role="status">
          {note.text}
        </p>
      )}
      <button
        type="button"
        className="btn btn-primary self-start"
        disabled={busy || !changed || !timesComplete(draft)}
        onClick={() => void save()}
      >
        {busy ? "Saving…" : "Save"}
      </button>
    </section>
  );
}
