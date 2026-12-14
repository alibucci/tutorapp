"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { api } from "@/lib/api";
import { addDays, occurrencesBetween, type Occurrence } from "@/lib/lessonTimes";
import { dateWords, type ScheduleOp } from "@/lib/scheduleOps";
import type { LessonTimes } from "@/lib/types";

type Clash = { date: string; time: string; end: string; with: string; withTime: string; withEnd: string };

const SHOWN_DAYS = 28;
const SHOWN_MAX = 10;

/** The tutor's own date: the server checks it is within a day of its own. */
function localDay(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/**
 * FF-005: the lessons of the next four weeks, each with Cancel and Move for
 * that date only, the cancelled ones with Undo, and a one-off lesson. Every
 * change goes through /api/schedule against the schedule as this page read
 * it, so a change made meanwhile (in another tab, or by the copilot) is
 * refused rather than overwritten. A clash with another lesson is shown after
 * the save; nothing is moved for the tutor.
 */
export function ScheduleDates({
  target,
  times,
}: {
  target: { kind: "student" | "group"; id: string };
  times?: LessonTimes;
}) {
  const router = useRouter();
  const today = localDay();
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ warn: boolean; text: string; clashes?: Clash[] } | null>(null);
  const [moving, setMoving] = useState<string | null>(null);
  const [moveTo, setMoveTo] = useState({ date: "", time: "" });
  const [adding, setAdding] = useState(false);
  const [add, setAdd] = useState({ date: "", time: "", minutes: times?.minutes ?? 45 });

  const coming: Occurrence[] = times ? occurrencesBetween(times, today, addDays(today, SHOWN_DAYS - 1)).slice(0, SHOWN_MAX) : [];
  const cancelled = (times?.cancelled ?? [])
    .filter((c) => c.date >= today)
    .sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time));

  async function run(op: ScheduleOp, done: string) {
    setBusy(true);
    setNote(null);
    const r = await api<{ conflicts: Clash[] }>(
      "/api/schedule",
      { method: "POST", json: { target, op, base: times?.updatedAt ?? null, today } },
      "That change could not be saved. Try again.",
    );
    setBusy(false);
    if (!r.ok) return setNote({ warn: true, text: r.error });
    setMoving(null);
    setAdding(false);
    const clashes = r.data.conflicts ?? [];
    setNote(
      clashes.length
        ? { warn: true, text: `${done} It overlaps another lesson:`, clashes }
        : { warn: false, text: done },
    );
    router.refresh();
  }

  const key = (o: { date: string; time: string }) => `${o.date} ${o.time}`;

  return (
    <div className="stack-sm" aria-label="Lessons by date">
      <h3 className="t-small font-semibold">Coming up</h3>
      {coming.length === 0 && <p className="t-small t-muted">No lessons in the next four weeks.</p>}
      <ul className="v2-dated">
        {coming.map((o) => (
          <li key={key(o)} className="v2-dated-row">
            <span className="v2-dated-when t-small">
              <strong>{dateWords(o.date)}</strong> {o.time}–{o.end}
              {o.kind === "moved" && <span className="t-caption t-muted"> · moved, this date only</span>}
              {o.kind === "once" && <span className="t-caption t-muted"> · one-off</span>}
            </span>
            {moving === key(o) ? (
              <div className="v2-dated-form" role="group" aria-label={`Move ${dateWords(o.date)}`}>
                <label className="t-caption">
                  New date
                  <input type="date" className="field" min={today} value={moveTo.date} onChange={(e) => setMoveTo({ ...moveTo, date: e.target.value })} />
                </label>
                <label className="t-caption">
                  New time
                  <input type="time" className="field" value={moveTo.time} onChange={(e) => setMoveTo({ ...moveTo, time: e.target.value })} />
                </label>
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  disabled={busy || !moveTo.date || !moveTo.time}
                  onClick={() =>
                    void run(
                      { op: "move_once", date: o.date, time: o.time, toDate: moveTo.date, toTime: moveTo.time },
                      `Moved to ${dateWords(moveTo.date)} ${moveTo.time}.`,
                    )
                  }
                >
                  Move
                </button>
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => setMoving(null)}>
                  Keep
                </button>
              </div>
            ) : (
              <span className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  className="btn btn-quiet btn-sm"
                  disabled={busy}
                  onClick={() => {
                    setMoving(key(o));
                    setMoveTo({ date: o.date, time: o.time });
                  }}
                >
                  Move
                </button>
                <button
                  type="button"
                  className="btn btn-quiet btn-sm"
                  disabled={busy}
                  onClick={() =>
                    void run(
                      { op: "cancel_once", date: o.date, time: o.time },
                      o.kind === "usual" ? `${dateWords(o.date)} is cancelled. The weekly lessons stay.` : `${dateWords(o.date)} is removed.`,
                    )
                  }
                >
                  {o.kind === "usual" ? "Cancel this date" : "Remove"}
                </button>
              </span>
            )}
          </li>
        ))}
        {cancelled.map((c) => (
          <li key={`off ${key(c)}`} className="v2-dated-row is-off">
            <span className="v2-dated-when t-small">
              <strong>{dateWords(c.date)}</strong> {c.time} · {times?.extra?.some((x) => x.movedFrom && key(x.movedFrom) === key(c)) ? "moved" : "cancelled"}
            </span>
            <button
              type="button"
              className="btn btn-quiet btn-sm"
              disabled={busy}
              onClick={() => void run({ op: "restore_once", date: c.date, time: c.time }, `${dateWords(c.date)} ${c.time} is back as usual.`)}
            >
              Undo
            </button>
          </li>
        ))}
      </ul>

      {adding ? (
        <div className="v2-dated-form" role="group" aria-label="One-off lesson">
          <label className="t-caption">
            Date
            <input type="date" className="field" min={today} value={add.date} onChange={(e) => setAdd({ ...add, date: e.target.value })} />
          </label>
          <label className="t-caption">
            Time
            <input type="time" className="field" value={add.time} onChange={(e) => setAdd({ ...add, time: e.target.value })} />
          </label>
          <label className="t-caption">
            Minutes
            <input
              type="number"
              className="field w-24"
              min={15}
              max={240}
              step={5}
              value={add.minutes}
              onChange={(e) => setAdd({ ...add, minutes: Number(e.target.value) })}
            />
          </label>
          <button
            type="button"
            className="btn btn-primary btn-sm"
            disabled={busy || !add.date || !add.time}
            onClick={() =>
              void run(
                { op: "add_once", date: add.date, time: add.time, minutes: add.minutes },
                `Added a lesson on ${dateWords(add.date)} ${add.time}.`,
              )
            }
          >
            Add lesson
          </button>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => setAdding(false)}>
            Cancel
          </button>
        </div>
      ) : (
        <button type="button" className="btn btn-soft btn-sm self-start" onClick={() => setAdding(true)}>
          + One-off lesson
        </button>
      )}

      {note && (
        <div className={`note ${note.warn ? "note-warn" : "note-quiet"} t-small`} role="status">
          <p>{note.text}</p>
          {note.clashes && (
            <ul className="list-disc pl-5">
              {note.clashes.slice(0, 5).map((c) => (
                <li key={`${c.date}${c.time}${c.with}`}>
                  {dateWords(c.date)} {c.time}–{c.end} overlaps {c.with} ({c.withTime}–{c.withEnd})
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
