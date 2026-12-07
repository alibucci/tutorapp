"use client";

import { useEffect, useRef, useState } from "react";

type CheckOption = { id: string; title: string };
type Person = { name: string; studentId: string; linkKey: string };
type Roster = { studentId: string; joinedAt: string; admittedAt?: string; leftAt?: string };
type Mode = "student_devices" | "tutor_device";
type Readings = {
  attendance: { studentId: string; joinedAt: string; leftAt?: string }[];
  access: { studentId: string; admittedAt?: string; removed: boolean }[];
  participation: { studentId: string; answers: number; lastAt?: string }[];
  performance: { studentId: string; right: number; answered: number; notCounted: number }[];
};

/** A compact clock time for a timestamp, or nothing. */
function at(iso?: string): string {
  if (!iso) return "";
  return new Date(iso).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

/**
 * The tutor's small live-session control on a lesson page (F05-T03): open a
 * session for this lesson on the children's devices or on this device only,
 * put one of the lesson's checks in front of the class, reveal or hide its
 * answer, let waiting children in, and end it. It polls the tutor's own state
 * every ~2s for the roster and the four readings; children never see this
 * payload.
 *
 * Tutor-device mode has no join code and no members: the tutor advances the
 * check here and records the answers in the activity below, through the same
 * deck flow the lesson already uses.
 */
export function LiveSessionPanel({
  lessonId,
  checks,
  people,
}: {
  lessonId: string;
  checks: CheckOption[];
  people: Person[];
}) {
  const [session, setSession] = useState<{ id: string; joinCode: string } | null>(null);
  const [mode, setMode] = useState<Mode>("student_devices");
  const [roster, setRoster] = useState<Roster[]>([]);
  const [current, setCurrent] = useState<string | undefined>();
  const [revealed, setRevealed] = useState<string | undefined>();
  const [readings, setReadings] = useState<Readings | null>(null);
  const [selected, setSelected] = useState(checks[0]?.id ?? "");
  const [closed, setClosed] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const rev = useRef(-1);
  const readingsKey = useRef("");

  async function start() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/live", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ lessonId, mode }),
      });
      const data = await res.json();
      if (!res.ok) setError(data.error ?? "The live lesson could not be started.");
      else {
        setSession({ id: data.id, joinCode: data.joinCode });
        rev.current = -1;
      }
    } catch {
      setError("The live lesson could not be started.");
    } finally {
      setBusy(false);
    }
  }

  async function act(body: Record<string, unknown>) {
    if (!session) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/live/${session.id}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = await res.json();
      if (!res.ok) setError(data.error ?? "That did not work.");
      else if (body.action === "close") setClosed(true);
      else if (body.action === "advance") {
        setCurrent(data.currentCheckId);
        setRevealed(undefined);
      } else if (body.action === "reveal" || body.action === "hide") {
        setRevealed(data.revealedCheckId);
      }
    } catch {
      setError("That did not work.");
    } finally {
      setBusy(false);
    }
  }

  // The tutor's own state: roster, mode, reveal and the four readings, every
  // ~2s. No `since`: an answer recorded on the card changes the readings
  // without changing the session's revision, so the full payload is asked for.
  useEffect(() => {
    if (!session || closed) return;
    let stop = false;
    const poll = async () => {
      try {
        const res = await fetch(`/api/live/${session.id}/state`, { cache: "no-store" });
        if (!res.ok) return;
        const data = await res.json();
        if (stop) return;
        if (data.mode === "student_devices" || data.mode === "tutor_device") setMode(data.mode);
        if (data.rev !== rev.current) {
          rev.current = data.rev;
          setRoster(data.members ?? []);
          setCurrent(data.currentCheckId);
          setRevealed(data.revealedCheckId);
          if (!data.open) setClosed(true);
        }
        // The readings live on the lesson card and move without a new rev.
        const key = JSON.stringify(data.readings ?? null);
        if (key !== readingsKey.current) {
          readingsKey.current = key;
          setReadings((data.readings as Readings | undefined) ?? null);
        }
      } catch {
        // The next poll asks again.
      }
    };
    void poll();
    const timer = setInterval(poll, 2000);
    return () => {
      stop = true;
      clearInterval(timer);
    };
  }, [session, closed]);

  if (!session) {
    return (
      <section className="card card-pad stack">
        <p className="t-small t-muted">
          Teach this lesson&apos;s checks live: children can join from their own link with a short code, or the whole
          lesson can run on this device with no student devices at all.
        </p>
        <label className="block">
          <span className="label">How this lesson runs</span>
          <select className="field" value={mode} onChange={(e) => setMode(e.target.value as Mode)}>
            <option value="student_devices">Children join on their own devices</option>
            <option value="tutor_device">This device only — no student devices</option>
          </select>
        </label>
        <button type="button" className="btn btn-soft" onClick={() => void start()} disabled={busy}>
          {busy ? "Starting..." : "Start live session"}
        </button>
        {error && (
          <p role="alert" className="note note-warn">
            {error}
          </p>
        )}
      </section>
    );
  }

  const tutorDevice = mode === "tutor_device";
  const waiting = roster.filter((m) => !m.admittedAt && !m.leftAt);
  const present = roster.filter((m) => m.admittedAt && !m.leftAt);

  return (
    <section className="card card-pad stack">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="t-small t-muted">{tutorDevice ? "Live session · this device only" : "Live session · children's devices"}</p>
        {tutorDevice ? (
          <p className="t-small t-muted">No student devices</p>
        ) : (
          <p className="t-display tracking-[0.2em]">{session.joinCode}</p>
        )}
      </div>

      {tutorDevice ? (
        <p className="t-small t-muted">
          Children do not join. Put an activity on this screen and record their answers in the activity below.
        </p>
      ) : (
        <p className="t-small t-muted">Children open their own link and type this code. It expires with the session.</p>
      )}

      {!closed && checks.length > 0 && (
        <div className="flex flex-wrap items-end gap-2">
          <label className="block flex-1">
            <span className="label">Put in front of the class</span>
            <select className="field" value={selected} onChange={(e) => setSelected(e.target.value)}>
              {checks.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.title}
                </option>
              ))}
            </select>
          </label>
          <button
            type="button"
            className="btn btn-primary"
            disabled={busy || !selected}
            onClick={() => void act({ action: "advance", checkId: selected })}
          >
            Show it
          </button>
        </div>
      )}

      {current && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="t-small t-muted">
            In front of the class: {checks.find((c) => c.id === current)?.title ?? "an activity"}
          </p>
          {!closed && (
            <button
              type="button"
              className="btn"
              disabled={busy}
              onClick={() => void act({ action: revealed === current ? "hide" : "reveal" })}
            >
              {revealed === current ? "Hide answer" : "Reveal answer"}
            </button>
          )}
        </div>
      )}

      {!tutorDevice && waiting.length > 0 && (
        <div className="stack">
          <p className="label">Waiting to come in</p>
          {waiting.map((m) => (
            <div key={m.studentId} className="flex items-center justify-between gap-3">
              <span className="t-body">{people.find((p) => p.studentId === m.studentId)?.name ?? "A child"}</span>
              <button type="button" className="btn btn-soft" disabled={busy} onClick={() => void act({ action: "admit", studentId: m.studentId })}>
                Let in
              </button>
            </div>
          ))}
        </div>
      )}

      {!tutorDevice && present.length > 0 && (
        <div className="stack">
          <p className="label">In the room</p>
          {present.map((m) => (
            <div key={m.studentId} className="flex items-center justify-between gap-3">
              <span className="t-body">{people.find((p) => p.studentId === m.studentId)?.name ?? "A child"}</span>
              <button type="button" className="btn" disabled={busy} onClick={() => void act({ action: "remove", studentId: m.studentId })}>
                Remove
              </button>
            </div>
          ))}
        </div>
      )}

      {readings && readings.attendance.length > 0 && (
        <details>
          <summary className="t-small t-muted">How it&apos;s going, child by child</summary>
          <ul className="mt-2 stack">
            {readings.attendance.map((a) => {
              const access = readings.access.find((r) => r.studentId === a.studentId);
              const part = readings.participation.find((r) => r.studentId === a.studentId);
              const perf = readings.performance.find((r) => r.studentId === a.studentId);
              return (
                <li key={a.studentId} className="t-small">
                  <p className="font-semibold">{people.find((p) => p.studentId === a.studentId)?.name ?? "A child"}</p>
                  <p className="t-muted">
                    Attendance: joined {at(a.joinedAt)}
                    {a.leftAt ? `, left ${at(a.leftAt)}` : ""}
                  </p>
                  <p className="t-muted">Access: {access?.admittedAt ? `let in ${at(access.admittedAt)}` : access?.removed ? "not let in" : "waiting"}</p>
                  <p className="t-muted">Participation: {part?.answers ?? 0} answers</p>
                  <p className="t-muted">
                    Performance: {perf?.right ?? 0} of {perf?.answered ?? 0} first goes right
                    {perf && perf.notCounted > 0 ? ` · ${perf.notCounted} not counted` : ""}
                  </p>
                </li>
              );
            })}
          </ul>
        </details>
      )}

      <div className="flex flex-wrap gap-2">
        {!closed && (
          <button type="button" className="btn" disabled={busy} onClick={() => void act({ action: "close" })}>
            End session
          </button>
        )}
        {closed && <p className="t-small t-muted">This session has ended.</p>}
      </div>

      {!tutorDevice && (
        <details>
          <summary className="t-small t-muted">Children&apos;s links</summary>
          <ul className="mt-2 stack">
            {people.map((p) => (
              <li key={p.linkKey} className="t-small">
                {p.name}: <code>/s/{p.linkKey}/live/{session.id}</code>
              </li>
            ))}
          </ul>
        </details>
      )}

      {error && (
        <p role="alert" className="note note-warn">
          {error}
        </p>
      )}
    </section>
  );
}
