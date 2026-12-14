"use client";

import { useRouter } from "next/navigation";
import { useId, useState } from "react";
import { api } from "@/lib/api";
import {
  DEFAULT_LESSON_MINUTES,
  LESSON_LENGTHS,
  LESSON_MINUTES_MAX,
  LESSON_MINUTES_MIN,
  WEEK_ORDER,
  endOf,
} from "@/lib/lessonTimes";
import { dateWords } from "@/lib/scheduleOps";
import type { LessonSlot, LessonTimes } from "@/lib/types";
import { ScheduleDates } from "./ScheduleDates";

const SHORT = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const LONG = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const FIRST_TIME = "16:00";

/**
 * What the form holds: the days with a time each (and their own length when
 * it differs), the usual length, lessons a week with no fixed days, and the
 * dated changes (cancelled, moved and one-off lessons, a pattern from a later
 * date) carried through a save untouched - they are changed one by one in
 * the panel below the form, never by the form.
 */
export type TimesDraft = {
  slots: LessonSlot[];
  minutes: number;
  perWeek?: number;
  kept?: Pick<LessonTimes, "cancelled" | "extra" | "next">;
};

export const timesDraftOf = (t?: LessonTimes): TimesDraft => ({
  slots: t?.slots.map((s) => ({ ...s })) ?? [],
  minutes: t?.minutes ?? DEFAULT_LESSON_MINUTES,
  ...(t?.perWeek && { perWeek: t.perWeek }),
  ...(t && (t.cancelled || t.extra || t.next) && {
    kept: {
      ...(t.cancelled && { cancelled: t.cancelled }),
      ...(t.extra && { extra: t.extra }),
      ...(t.next && { next: t.next }),
    },
  }),
});

/** What the API takes: null clears them. */
export const timesOf = (d: TimesDraft) => {
  const kept = d.kept ?? {};
  const any = d.slots.length || d.perWeek || kept.extra?.length || kept.next;
  if (!any) return null;
  return {
    slots: d.slots.map((s) => (s.minutes && s.minutes !== d.minutes ? s : { day: s.day, time: s.time })),
    minutes: d.minutes,
    ...(d.perWeek && { perWeek: d.perWeek }),
    ...kept,
  };
};

const lengthOk = (m: number | undefined) =>
  m === undefined || (Number.isInteger(m) && m >= LESSON_MINUTES_MIN && m <= LESSON_MINUTES_MAX);

/** A day picked with its time box emptied, or a length out of range, cannot be saved. */
export const timesComplete = (d: TimesDraft) =>
  d.slots.every((s) => /^\d{2}:\d{2}$/.test(s.time) && lengthOk(s.minutes)) && lengthOk(d.minutes);

const toMinutes = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));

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
  const idBase = useId();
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

  /** The end time typed for one lesson sets that lesson's own length. */
  function setEnd(i: number, end: string) {
    const s = draft.slots[i];
    if (!/^\d{2}:\d{2}$/.test(end) || !/^\d{2}:\d{2}$/.test(s.time)) return;
    const minutes = toMinutes(end) - toMinutes(s.time);
    if (minutes <= 0) return;
    onChange({
      ...draft,
      slots: draft.slots.map((x, j) =>
        j === i ? (minutes === draft.minutes ? { day: x.day, time: x.time } : { ...x, minutes }) : x,
      ),
    });
  }

  const standard = LESSON_LENGTHS.includes(draft.minutes as (typeof LESSON_LENGTHS)[number]);
  const [custom, setCustom] = useState(!standard);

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
          {draft.slots.map((s, i) => {
            const ready = /^\d{2}:\d{2}$/.test(s.time);
            const end = ready ? endOf(s.time, s.minutes ?? draft.minutes) : "";
            return (
              <div key={`${s.day}-${i}`} className="lesson-time-row">
                <span className="t-small font-semibold">{LONG[s.day]}</span>
                <input
                  type="time"
                  value={s.time}
                  onChange={(e) => setTime(i, e.target.value)}
                  className="field"
                  aria-label={`${LONG[s.day]} start time`}
                  required
                />
                {ready && (
                  <>
                    <span className="t-small t-muted">to</span>
                    <input
                      type="time"
                      value={end}
                      onChange={(e) => setEnd(i, e.target.value)}
                      className="field"
                      aria-label={`${LONG[s.day]} end time`}
                    />
                    {s.minutes && s.minutes !== draft.minutes && (
                      <span className="t-caption t-muted">{s.minutes} min this day</span>
                    )}
                  </>
                )}
              </div>
            );
          })}
          <div className="lesson-time-row">
            <label className="t-small font-semibold" htmlFor={`${idBase}-length`}>
              Usual length
            </label>
            <select
              id={`${idBase}-length`}
              value={custom ? "other" : String(draft.minutes)}
              onChange={(e) => {
                if (e.target.value === "other") return setCustom(true);
                setCustom(false);
                onChange({ ...draft, minutes: Number(e.target.value) });
              }}
              className="field"
            >
              {LESSON_LENGTHS.map((m) => (
                <option key={m} value={m}>
                  {m} min
                </option>
              ))}
              <option value="other">Other…</option>
            </select>
            {custom && (
              <input
                type="number"
                min={LESSON_MINUTES_MIN}
                max={LESSON_MINUTES_MAX}
                step={5}
                value={draft.minutes}
                onChange={(e) => onChange({ ...draft, minutes: Number(e.target.value) })}
                className="field w-24"
                aria-label="Usual length in minutes"
              />
            )}
          </div>
        </div>
      )}

      {draft.slots.length === 0 && (
        <div className="lesson-time-row is-wide">
          <label className="t-small font-semibold" htmlFor={`${idBase}-per-week`}>
            Or lessons a week, no fixed days
          </label>
          <select
            id={`${idBase}-per-week`}
            value={draft.perWeek ?? ""}
            onChange={(e) => onChange({ ...draft, perWeek: e.target.value ? Number(e.target.value) : undefined })}
            className="field"
          >
            <option value="">Not set</option>
            {[1, 2, 3, 4, 5, 6, 7].map((n) => (
              <option key={n} value={n}>
                {n} a week
              </option>
            ))}
          </select>
        </div>
      )}
      <span className="hint">
        On your own clock. Type an end time for a day that runs longer or shorter. Home shows them as today&rsquo;s
        and this week&rsquo;s lessons. Nothing is sent to the family.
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
      {times?.next && (
        <p className="note note-quiet t-small">
          From {dateWords(times.next.from)} the weekly lessons change to{" "}
          {times.next.slots.map((s) => `${LONG[s.day]} ${s.time}–${endOf(s.time, s.minutes ?? times.next!.minutes)}`).join(", ") ||
            "no fixed days"}
          .
        </p>
      )}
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
      {times && <ScheduleDates target={{ kind: "student", id: studentId }} times={times} />}
    </section>
  );
}
