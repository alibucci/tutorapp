"use client";

import { useState } from "react";
import { api } from "@/lib/api";
import type { HomeworkReading } from "@/lib/types";

type Choice = { value: string; label: string };

const DATE = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short" });

/**
 * A homework's reading or watching task (D34, F09-T06), for the tutor: pick a
 * step of the lesson's plan or one of the child's books, videos or files,
 * add a note, and see whether it was done. Done is confirmed apart from the
 * games: by the child on their page, or here by the tutor. An instruction
 * only; nothing of the book or video is copied in.
 */
export function HomeworkReadingPanel({
  lessonId,
  initial,
  steps,
  resources,
}: {
  lessonId: string;
  initial?: HomeworkReading;
  /** The lesson's plan steps: "st_…" ids. */
  steps: Choice[];
  /** The child's usable resources: resource ids. */
  resources: Choice[];
}) {
  const [reading, setReading] = useState<HomeworkReading | undefined>(initial);
  const [pick, setPick] = useState("");
  const [part, setPart] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fromStep = pick.startsWith("step:");
  async function call(method: "PUT" | "DELETE" | "POST", json?: Record<string, unknown>) {
    setBusy(true);
    setError(null);
    const res = await api<{ reading: HomeworkReading | null }>(`/api/lessons/${lessonId}/homework/reading`, { method, ...(json && { json }) });
    setBusy(false);
    if (!res.ok) {
      setError(res.error);
      return;
    }
    setReading(res.data.reading ?? undefined);
    setPick("");
    setPart("");
    setNote("");
  }

  return (
    <section className="card card-pad stack-sm" aria-label="Reading or watching">
      <div>
        <h2 className="t-subtitle">Reading or watching</h2>
        <p className="t-small t-muted">
          Something to read or watch away from the screen, with this homework: a step of the plan, or a chapter or a few minutes
          of a book, video or file. The child sees your words and the video link; nothing from the book is copied in.
        </p>
      </div>

      {reading ? (
        <div className="stack-sm">
          <p className="t-small">
            <span className="font-semibold">
              {reading.kind === "video" ? "Watch" : "Read"} “{reading.title}”{reading.part ? `, ${reading.part}` : ""}
            </span>
            <span className="t-muted"> · {reading.basis === "details" ? "details only" : "from your uploaded file"}</span>
          </p>
          {reading.note && <p className="t-small t-muted">{reading.note}</p>}
          {reading.url && (
            <a href={reading.url} target="_blank" rel="noopener noreferrer nofollow" className="t-small underline">
              Open the video
            </a>
          )}
          <p className="t-small" role="status">
            {reading.doneAt
              ? `Done, ${DATE.format(new Date(reading.doneAt))} (${reading.doneBy === "tutor" ? "you marked it" : "the child said so"}).`
              : "Not done yet."}
          </p>
          <div className="flex flex-wrap gap-2">
            <button className="btn btn-quiet btn-sm" disabled={busy} onClick={() => void call("POST", { done: !reading.doneAt })}>
              {reading.doneAt ? "Mark as not done" : "Mark as done"}
            </button>
            <button className="btn btn-ghost btn-sm" disabled={busy} onClick={() => void call("DELETE")}>
              Remove
            </button>
          </div>
        </div>
      ) : steps.length || resources.length ? (
        <form
          className="stack-sm"
          onSubmit={(e) => {
            e.preventDefault();
            if (!pick) return;
            const [kind, id] = [pick.slice(0, pick.indexOf(":")), pick.slice(pick.indexOf(":") + 1)];
            void call("PUT", kind === "step" ? { stepId: id, note } : { resourceId: id, part, note });
          }}
        >
          <select className="field" value={pick} onChange={(e) => setPick(e.target.value)} disabled={busy} aria-label="What to read or watch">
            <option value="">Choose…</option>
            {steps.length > 0 && (
              <optgroup label="Steps of the plan">
                {steps.map((s) => (
                  <option key={s.value} value={`step:${s.value}`}>
                    {s.label}
                  </option>
                ))}
              </optgroup>
            )}
            {resources.length > 0 && (
              <optgroup label="Books, videos and files">
                {resources.map((r) => (
                  <option key={r.value} value={`res:${r.value}`}>
                    {r.label}
                  </option>
                ))}
              </optgroup>
            )}
          </select>
          {pick && !fromStep && (
            <input
              className="field"
              value={part}
              onChange={(e) => setPart(e.target.value)}
              placeholder="Which part: Chapter 2, pages 14-20, or 00:30-02:10"
              maxLength={80}
              disabled={busy}
              aria-label="Which part"
            />
          )}
          <input
            className="field"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder={fromStep ? "A note for the child (optional; else the step's own note)" : "A note for the child (optional)"}
            maxLength={300}
            disabled={busy}
            aria-label="A note for the child"
          />
          <button className="btn btn-quiet btn-sm self-start" disabled={busy || !pick || (!fromStep && !part.trim())}>
            Add to the homework
          </button>
        </form>
      ) : (
        <p className="t-small t-muted">No books, videos or files for this child yet.</p>
      )}

      {error && <p className="note note-warn">{error}</p>}
    </section>
  );
}
