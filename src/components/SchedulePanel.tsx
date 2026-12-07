"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { api } from "@/lib/api";
import { scheduleState } from "@/lib/scheduleControls";
import type { DeliveryMode, LearningSchedule, ScheduleEvent } from "@/lib/types";

const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const ORDER = [1, 2, 3, 4, 5, 6, 0];
const ZONES = ["Asia/Shanghai", "Asia/Hong_Kong", "Asia/Almaty", "Asia/Tashkent", "Europe/Moscow", "Europe/London", "America/New_York"];

const MODES: { value: DeliveryMode; label: string; hint: string }[] = [
  { value: "approval", label: "Made ahead, you approve", hint: "Ready at the time, waits for you to check and send. You get a notice." },
  { value: "auto", label: "Sent by itself", hint: "Made from the newest results and sent at the time - unless \"I approve practice first\" is ticked in the learning programme." },
  { value: "manual", label: "Only when you make one", hint: "The schedule makes nothing; use Smart Review below." },
];

const OUTCOME: Record<ScheduleEvent["outcome"], string> = {
  sent: "Sent",
  awaiting_approval: "Waiting for you",
  deferred: "Held back",
  skipped: "Skipped",
  failed: "Failed",
};

const DATE = new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short" });

/**
 * The learner's practice schedule. Changes apply to the slots still to come;
 * anything already sent stays. The log says what the schedule did and why.
 */
export function SchedulePanel({
  studentId,
  studentName,
  schedule,
  next,
  nextZone,
  nextNote,
  limitNote,
  groups = [],
}: {
  studentId: string;
  studentName: string;
  schedule: LearningSchedule;
  /** Saved groups this child is in: the same schedule for all of them in one go. */
  groups?: { id: string; name: string }[];
  /** The next practice in the learner's time, already worded: "Wed 27 Nov, 17:00". */
  next: string | null;
  /** That learner's IANA zone, shown beside the wording. */
  nextZone?: string | null;
  /** Why there is no next practice to promise (a draft, an open review, the weekly limit). */
  nextNote?: string | null;
  /** The agency's cap lowering this learner's own per-week number. */
  limitNote?: string | null;
}) {
  const router = useRouter();
  const [s, setS] = useState(schedule);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const zones = ZONES.includes(s.timezone) ? ZONES : [s.timezone, ...ZONES];
  const state = scheduleState(s);

  async function save(patch: Partial<LearningSchedule> & { paused?: boolean }) {
    setBusy(true);
    setError(null);
    setSaved(false);
    const r = await api<LearningSchedule>(`/api/students/${studentId}/schedule`, { method: "PUT", json: patch });
    setBusy(false);
    if (!r.ok) return setError(r.error);
    setS(r.data);
    setSaved(true);
    router.refresh();
  }

  const toggle = (list: number[], day: number) => (list.includes(day) ? list.filter((d) => d !== day) : [...list, day]);
  const settings = () => ({
    enabled: s.enabled,
    reviewDays: s.reviewDays,
    lessonDays: s.lessonDays ?? [],
    time: s.time,
    timezone: s.timezone,
    minutes: s.minutes,
    maxPerWeek: s.maxPerWeek,
    mode: s.mode,
  });

  return (
    <section className="card card-pad stack-sm">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="flex items-center gap-2 font-semibold">
          Learning schedule
          {state.paused && <span className="tag tag-warn t-caption">Paused</span>}
        </h2>
        <label className="flex items-center gap-2 t-small cursor-pointer">
          <input type="checkbox" checked={s.enabled} onChange={(e) => setS({ ...s, enabled: e.target.checked })} />
          On
        </label>
      </div>
      <p className="t-small t-muted">
        When Smart Reviews come for {studentName} between lessons. Lesson homework goes out as before, apart from this.
      </p>
      {state.paused && (
        <p className="note note-warn t-small" role="status">
          <b>{state.headline}.</b> {state.detail}
        </p>
      )}

      <div className="stack-sm">
        <span className="label">Smart Review days</span>
        <div className="flex flex-wrap gap-1.5">
          {ORDER.map((d) => (
            <button
              key={d}
              type="button"
              aria-pressed={s.reviewDays.includes(d)}
              onClick={() => setS({ ...s, reviewDays: toggle(s.reviewDays, d) })}
              className={`btn btn-sm ${s.reviewDays.includes(d) ? "btn-primary" : "btn-quiet"}`}
            >
              {DAYS[d]}
            </button>
          ))}
        </div>
        <span className="label">Lesson days</span>
        <div className="flex flex-wrap gap-1.5">
          {ORDER.map((d) => (
            <button
              key={d}
              type="button"
              aria-pressed={(s.lessonDays ?? []).includes(d)}
              onClick={() => setS({ ...s, lessonDays: toggle(s.lessonDays ?? [], d) })}
              className={`btn btn-sm ${(s.lessonDays ?? []).includes(d) ? "btn-primary" : "btn-quiet"}`}
            >
              {DAYS[d]}
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <label className="block">
          <span className="label">Time</span>
          <input type="time" className="field" value={s.time} onChange={(e) => setS({ ...s, time: e.target.value })} />
        </label>
        <label className="block">
          <span className="label">Their time zone</span>
          <select className="field" value={s.timezone} onChange={(e) => setS({ ...s, timezone: e.target.value })}>
            {zones.map((z) => (
              <option key={z} value={z}>
                {z.replace("_", " ")}
              </option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className="label">Length</span>
          <select className="field" value={s.minutes} onChange={(e) => setS({ ...s, minutes: Number(e.target.value) })}>
            {[5, 10, 15].map((m) => (
              <option key={m} value={m}>
                {m} minutes
              </option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className="label">At most, per week</span>
          <select className="field" value={s.maxPerWeek} onChange={(e) => setS({ ...s, maxPerWeek: Number(e.target.value) })}>
            {[1, 2, 3, 4, 5].map((m) => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
          </select>
        </label>
      </div>

      {limitNote && (
        <p className="note note-warn t-small">
          <b>Agency limit:</b> {limitNote}
        </p>
      )}

      <fieldset className="stack-sm">
        <legend className="label">How it reaches {studentName}</legend>
        {MODES.map((m) => (
          <label key={m.value} className={`choice ${s.mode === m.value ? "choice-on" : ""}`}>
            <input type="radio" name="mode" className="mt-1" checked={s.mode === m.value} onChange={() => setS({ ...s, mode: m.value })} />
            <span>
              <span className="block t-small font-medium">{m.label}</span>
              <span className="block t-caption t-muted">{m.hint}</span>
            </span>
          </label>
        ))}
      </fieldset>

      <div className="flex flex-wrap items-center gap-2">
        <button className="btn btn-primary btn-sm" disabled={busy} onClick={() => void save(settings())}>
          {busy ? "Saving…" : "Save schedule"}
        </button>
        {s.enabled && (
          <button className="btn btn-quiet btn-sm" disabled={busy} onClick={() => void save({ paused: !s.pausedAt })}>
            {s.pausedAt ? "Resume" : "Pause"}
          </button>
        )}
        {saved && <span className="t-small t-muted">Saved.</span>}
      </div>

      {state.kind !== "paused" && (
        <p className={`t-small ${state.kind === "running" ? "" : "t-muted"}`}>
          {state.kind === "off"
            ? "Off: nothing is made by itself."
            : state.kind === "manual"
              ? "Nothing is made by itself: make one below when you want."
              : state.kind === "no_days"
                ? "No day chosen yet - nothing will come."
                : next
                  ? `Next practice: ${next}${nextZone ? ` (${nextZone})` : ""}.`
                  : (nextNote ?? "Nothing more is scheduled in the next week.")}
        </p>
      )}

      {groups.length > 0 && schedule.updatedAt && (
        <div className="flex flex-wrap items-center gap-2">
          {groups.map((g) => (
            <button
              key={g.id}
              className="btn btn-quiet btn-sm"
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                setError(null);
                const r = await api<{ changed: number }>(`/api/students/${studentId}/schedule/group`, { method: "POST", json: { groupId: g.id } });
                setBusy(false);
                if (!r.ok) return setError(r.error);
                setNote(`The same schedule for ${r.data.changed} more ${r.data.changed === 1 ? "child" : "children"} in ${g.name}.`);
              }}
            >
              Use for everyone in {g.name}
            </button>
          ))}
          {note && <span className="t-small t-muted">{note}</span>}
        </div>
      )}

      {(s.log ?? []).length > 0 && (
        <details className="t-small">
          <summary className="cursor-pointer">What the schedule did</summary>
          <ul className="mt-2 stack-sm">
            {[...(s.log ?? [])].reverse().slice(0, 6).map((e, i) => (
              <li key={`${e.slot}-${e.at}-${i}`}>
                <span className="font-medium">{DATE.format(new Date(`${e.slot}T12:00:00Z`))}</span> ·{" "}
                {e.pending ? "Started, not finished" : OUTCOME[e.outcome]}
                {!e.pending && e.attempt === 2 && e.outcome !== "skipped" ? " (retry)" : ""}
                <span className="block t-caption t-muted">
                  {e.reason}
                  {e.lessonId && (
                    <>
                      {" "}
                      <a className="underline" href={`/lesson/${e.lessonId}/review#homework`}>
                        Open
                      </a>
                    </>
                  )}
                </span>
              </li>
            ))}
          </ul>
        </details>
      )}
      {error && <p className="note note-warn">{error}</p>}
    </section>
  );
}
