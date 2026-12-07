"use client";

import { useEffect, useRef, useState } from "react";
import { clearLiveResume, saveLiveResume } from "@/lib/liveResume";
import type { ChildCheck } from "@/lib/liveSessions";
import type { StudentState } from "@/lib/liveSession";

/**
 * The child's side of a live lesson (F05-T03). They arrive from their own
 * `/s/<key>` link, type the short code, and wait for the tutor to admit them.
 * Then the page polls the session every ~2s and shows the one check the tutor
 * put in front of the class. It posts answers only - the server marks them.
 *
 * The polling payload is stateFor(): never a peer's name, never an answer.
 * The one exception is the current check's answer after the tutor reveals it.
 */
/** The idempotency key the browser makes for one answer, outside render. */
function newResultId(): string {
  return globalThis.crypto?.randomUUID?.() ?? `answer-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}

export function LiveStudent({
  sessionId,
  linkKey,
  checks,
  initiallyOpen,
}: {
  sessionId: string;
  linkKey: string;
  checks: ChildCheck[];
  initiallyOpen: boolean;
}) {
  const [code, setCode] = useState("");
  const [joined, setJoined] = useState(false);
  const [state, setState] = useState<StudentState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [round, setRound] = useState(0);
  const [picked, setPicked] = useState<number[]>([]);
  const [sent, setSent] = useState(false);
  const [right, setRight] = useState<boolean | null>(null);
  const rev = useRef(-1);
  const checkId = useRef<string | undefined>(undefined);

  async function joinNow(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/live/${sessionId}/join`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ key: linkKey, code: code.trim().toUpperCase() }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "That did not work. Try the code again.");
      } else {
        setState(data.state);
        rev.current = data.state.rev;
        setJoined(true);
        // This device remembers where it was in the lesson; the home page
        // offers to continue, but still joins with the code next time.
        saveLiveResume(linkKey, sessionId);
      }
    } catch {
      setError("The lesson could not be reached. Try again.");
    } finally {
      setBusy(false);
    }
  }

  // Polling, only once the child is in. A 304 means nothing changed.
  useEffect(() => {
    if (!joined) return;
    let stop = false;
    const poll = async () => {
      try {
        const res = await fetch(
          `/api/live/${sessionId}/state?key=${encodeURIComponent(linkKey)}&since=${rev.current}`,
          { cache: "no-store" },
        );
        if (res.status === 304 || !res.ok) return;
        const next = (await res.json()) as StudentState;
        if (stop) return;
        if (next.rev !== rev.current) {
          rev.current = next.rev;
          setState(next);
        }
      } catch {
        // A dropped poll is not a lost lesson: the next one asks again.
      }
    };
    void poll();
    const timer = setInterval(poll, 2000);
    return () => {
      stop = true;
      clearInterval(timer);
    };
  }, [joined, sessionId, linkKey]);

  // A session that has ended is no longer worth continuing.
  useEffect(() => {
    if (joined && state && !state.open) clearLiveResume(linkKey);
  }, [joined, state, linkKey]);

  // A new check starts at its first question, with nothing chosen.
  useEffect(() => {
    if (state?.currentCheckId === checkId.current) return;
    checkId.current = state?.currentCheckId;
    setRound(0);
    setPicked([]);
    setSent(false);
    setRight(null);
  }, [state?.currentCheckId]);

  const check = state?.currentCheckId ? checks.find((c) => c.id === state.currentCheckId) : undefined;
  const question = check?.rounds[round];

  async function send(reply: number | boolean | string[]) {
    if (!check) return;
    setBusy(true);
    setError(null);
    try {
      const id = newResultId();
      const res = await fetch(`/api/live/${sessionId}/answers`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          key: linkKey,
          result: { id, checkId: check.id, round, reply, assistance: "independent" },
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "That answer could not be sent.");
      } else {
        setSent(true);
        setRight(typeof data.right === "boolean" ? data.right : null);
      }
    } catch {
      setError("That answer could not be sent. Try again.");
    } finally {
      setBusy(false);
    }
  }

  if (!initiallyOpen && !joined) {
    return <p className="card card-pad t-body">This live lesson has ended.</p>;
  }

  if (!joined) {
    return (
      <form onSubmit={joinNow} className="stack-lg">
        <header>
          <h1 className="t-display">Live lesson</h1>
          <p className="t-body t-muted mt-2">Type the code your tutor gave you.</p>
        </header>
        <label className="block">
          <span className="label">Code</span>
          <input
            className="field text-center text-2xl font-bold uppercase tracking-[0.3em]"
            value={code}
            onChange={(e) => setCode(e.target.value.toUpperCase().slice(0, 6))}
            autoComplete="off"
            autoCapitalize="characters"
            inputMode="text"
            maxLength={6}
            required
          />
        </label>
        {error && (
          <p role="alert" className="note note-warn">
            {error}
          </p>
        )}
        <button type="submit" className="btn btn-primary btn-lg btn-block" disabled={busy || code.length < 6}>
          {busy ? "Joining..." : "Join the lesson"}
        </button>
      </form>
    );
  }

  if (state && !state.open) {
    return <p className="card card-pad t-body">This live lesson has ended.</p>;
  }

  if (!state?.admitted) {
    return (
      <div className="stack-lg">
        <header>
          <h1 className="t-display">Live lesson</h1>
          <p className="t-body t-muted mt-2">Waiting for your tutor to let you in.</p>
        </header>
        <p className="card card-pad t-body">You are in the room. Sit tight for a moment.</p>
      </div>
    );
  }

  if (!check || !question) {
    return (
      <div className="stack-lg">
        <header>
          <h1 className="t-display">Live lesson</h1>
          <p className="t-body t-muted mt-2">Waiting for your tutor to start an activity.</p>
        </header>
      </div>
    );
  }

  const total = check.rounds.length;
  const words = question.words ?? [];
  const pickedWords = picked.map((i) => words[i]);

  return (
    <div className="stack-lg">
      <header>
        <p className="t-small t-muted">{check.title}</p>
        <h1 className="t-display mt-1">
          Question {round + 1} of {total}
        </h1>
      </header>

      <section className="card card-pad stack">
        {question.prompt && <p className="t-title">{question.prompt}</p>}
        {check.kind === "catch" && (
          <>
            <p className="t-body t-muted">{check.rule}</p>
            <p className="t-title">{question.word}</p>
          </>
        )}

        {(check.kind === "choose" || check.kind === "words" || check.kind === "questions") && (
          <div className="stack">
            {(question.options ?? []).map((option, i) => (
              <button
                key={`${option}-${i}`}
                type="button"
                className="btn btn-soft btn-lg btn-block"
                disabled={busy || sent}
                onClick={() => void send(i)}
              >
                {option}
              </button>
            ))}
          </div>
        )}

        {check.kind === "catch" && (
          <div className="grid grid-cols-2 gap-3">
            <button type="button" className="btn btn-primary btn-lg" disabled={busy || sent} onClick={() => void send(true)}>
              Keep it
            </button>
            <button type="button" className="btn btn-soft btn-lg" disabled={busy || sent} onClick={() => void send(false)}>
              Send it away
            </button>
          </div>
        )}

        {(check.kind === "build" || check.kind === "order") && (
          <>
            <p className="t-body t-muted">
              {check.kind === "build" ? "Tap the words in the right order." : "Tap what happened first."}
            </p>
            <p className="card card-pad t-title min-h-12">
              {pickedWords.length ? pickedWords.join(check.kind === "order" ? " → " : " ") : "..."}
            </p>
            <div className="flex flex-wrap gap-2">
              {words.map((word, i) => (
                <button
                  key={`${word}-${i}`}
                  type="button"
                  className="btn btn-soft"
                  disabled={busy || sent || picked.includes(i)}
                  onClick={() => setPicked((p) => [...p, i])}
                >
                  {word}
                </button>
              ))}
            </div>
            <div className="flex gap-3">
              <button type="button" className="btn" disabled={busy || sent || !picked.length} onClick={() => setPicked((p) => p.slice(0, -1))}>
                Undo
              </button>
              <button
                type="button"
                className="btn btn-primary"
                disabled={busy || sent || picked.length !== words.length}
                onClick={() => void send(pickedWords)}
              >
                Send
              </button>
            </div>
          </>
        )}
      </section>

      {state.reveal && state.reveal.checkId === check.id && (
        <p className="note">
          The answer: <strong>{state.reveal.answers[round] || "—"}</strong>
        </p>
      )}

      {error && (
        <p role="alert" className="note note-warn">
          {error}
        </p>
      )}

      {sent && (
        <div className="stack">
          <p className="note">{right === null ? "Answer sent." : right ? "Right!" : "Answer sent - your tutor can see it."}</p>
          {round + 1 < total ? (
            <button
              type="button"
              className="btn btn-primary btn-lg btn-block"
              onClick={() => {
                setRound((r) => r + 1);
                setPicked([]);
                setSent(false);
                setRight(null);
              }}
            >
              Next question
            </button>
          ) : (
            <p className="t-body t-muted">All done. Wait for your tutor to start the next activity.</p>
          )}
        </div>
      )}

      {busy && <p className="t-small t-muted">Sending...</p>}
    </div>
  );
}
