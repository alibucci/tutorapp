"use client";

import { useEffect, useRef, useState } from "react";

type CheckOption = { id: string; title: string };
type Person = { name: string; studentId: string; linkKey: string };
type Roster = { studentId: string; joinedAt: string; admittedAt?: string; leftAt?: string };

/**
 * The tutor's small live-session control on a lesson page (F05-T03): open a
 * session for this lesson, show the short code, put one of the lesson's
 * checks in front of the class, let waiting children in, and end it. It polls
 * the tutor's own state every ~2s for the roster; children never see this
 * payload.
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
  const [roster, setRoster] = useState<Roster[]>([]);
  const [current, setCurrent] = useState<string | undefined>();
  const [selected, setSelected] = useState(checks[0]?.id ?? "");
  const [closed, setClosed] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const rev = useRef(-1);

  async function start() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/live", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ lessonId }),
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
      else if (body.action === "advance") setCurrent(data.currentCheckId);
    } catch {
      setError("That did not work.");
    } finally {
      setBusy(false);
    }
  }

  // The tutor's own state: roster and the current check, every ~2s.
  useEffect(() => {
    if (!session || closed) return;
    let stop = false;
    const poll = async () => {
      try {
        const res = await fetch(`/api/live/${session.id}/state?since=${rev.current}`, { cache: "no-store" });
        if (res.status === 304 || !res.ok) return;
        const data = await res.json();
        if (stop) return;
        if (data.rev !== rev.current) {
          rev.current = data.rev;
          setRoster(data.members ?? []);
          setCurrent(data.currentCheckId);
          if (!data.open) setClosed(true);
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
          Teach this lesson&apos;s checks live: children join from their own link with a short code.
        </p>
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

  const waiting = roster.filter((m) => !m.admittedAt && !m.leftAt);
  const present = roster.filter((m) => m.admittedAt && !m.leftAt);

  return (
    <section className="card card-pad stack">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="t-small t-muted">Live session</p>
        <p className="t-display tracking-[0.2em]">{session.joinCode}</p>
      </div>
      <p className="t-small t-muted">Children open their own link and type this code. It expires with the session.</p>

      {!closed && !current && checks.length > 0 && (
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
          <button type="button" className="btn btn-primary" disabled={busy || !selected} onClick={() => void act({ action: "advance", checkId: selected })}>
            Show it
          </button>
        </div>
      )}

      {waiting.length > 0 && (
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

      {present.length > 0 && (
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

      {current && (
        <p className="t-small t-muted">
          In front of the class: {checks.find((c) => c.id === current)?.title ?? "an activity"}
        </p>
      )}

      <div className="flex flex-wrap gap-2">
        {!closed && (
          <button type="button" className="btn" disabled={busy} onClick={() => void act({ action: "close" })}>
            End session
          </button>
        )}
        {closed && <p className="t-small t-muted">This session has ended.</p>}
      </div>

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

      {error && (
        <p role="alert" className="note note-warn">
          {error}
        </p>
      )}
    </section>
  );
}
