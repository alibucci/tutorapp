"use client";

import { useEffect, useRef, useState } from "react";

const MAX = 4000;
const WAIT_MS = 1200;

/** Quick marks that start a line, for a note written while teaching. */
const MARKS = ["Understood", "Needs practice", "Corrected themselves", "Needed help", "Go over again"];

type SaveState = "idle" | "saving" | "saved" | "failed";

/**
 * Note to self during the lesson (UI/UX V2, Live lesson item 7): the same
 * private note the debrief and the review page show (Lesson.privateNote),
 * saved as the tutor types. It is the tutor's alone: never sent to a model,
 * never in anything the family sees (familyView.ts), and not a learning
 * observation - nothing here changes a child's record.
 */
export function LiveNote({ lessonId, note }: { lessonId: string; note?: string }) {
  const [text, setText] = useState(note ?? "");
  const [state, setState] = useState<SaveState>("idle");
  const saved = useRef(note ?? "");
  const latest = useRef(text);
  const area = useRef<HTMLTextAreaElement>(null);

  async function save(value: string, keepalive = false) {
    if (value === saved.current) return;
    setState("saving");
    try {
      const res = await fetch(`/api/lessons/${lessonId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ privateNote: value.slice(0, MAX) }),
        keepalive,
      });
      if (!res.ok) throw new Error();
      saved.current = value;
      // Only say "Saved" if nothing was typed while it was on its way.
      setState(latest.current === value ? "saved" : "saving");
    } catch {
      setState("failed");
    }
  }

  // Saved a moment after the tutor stops typing.
  useEffect(() => {
    latest.current = text;
    if (text === saved.current) return;
    const t = setTimeout(() => void save(text), WAIT_MS);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- save reads refs; only the text restarts the wait
  }, [text]);

  // Leaving the page (the lesson ends, a tab closes) still keeps the last words.
  useEffect(() => {
    const flush = () => void save(latest.current, true);
    window.addEventListener("pagehide", flush);
    return () => {
      window.removeEventListener("pagehide", flush);
      flush();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, for the page's life
  }, []);

  function mark(label: string) {
    setText((prev) => {
      const line = `${label}: `;
      const next = prev.trim() ? `${prev.replace(/\s+$/, "")}\n${line}` : line;
      return next.slice(0, MAX);
    });
    requestAnimationFrame(() => {
      const el = area.current;
      if (!el) return;
      el.focus();
      el.setSelectionRange(el.value.length, el.value.length);
    });
  }

  return (
    <section className="card card-pad stack-sm" aria-labelledby="live-note-title">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="live-note-title" className="t-subtitle font-semibold">
          Note to self
        </h2>
        <span className="t-caption t-muted" aria-live="polite">
          {state === "saving"
            ? "Saving…"
            : state === "saved"
              ? "Saved"
              : state === "failed"
                ? "Not saved - it tries again as you type"
                : "Only you see this"}
        </span>
      </div>
      <div className="v2-chips" role="group" aria-label="Start a line with">
        {MARKS.map((m) => (
          <button key={m} type="button" className="v2-chip v2-chip-sm" onClick={() => mark(m)}>
            {m}
          </button>
        ))}
      </div>
      <textarea
        ref={area}
        value={text}
        onChange={(e) => setText(e.target.value.slice(0, MAX))}
        onBlur={() => void save(text)}
        rows={4}
        maxLength={MAX}
        className="field"
        aria-label="Your note"
        placeholder="Anything to remember for the debrief"
      />
      <p className="t-caption t-muted">
        Private. It is not used for the summary, the homework or anything the family sees, and it does not change a
        child&rsquo;s record. You find it again on the debrief and the lesson page.
      </p>
    </section>
  );
}
