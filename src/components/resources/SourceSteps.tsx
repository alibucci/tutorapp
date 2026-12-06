"use client";

import Link from "next/link";
import { useState } from "react";
import { api } from "@/lib/api";
import type { StepView } from "@/lib/sourceSteps";
import type { SourceStep } from "@/lib/types";

type Offered = { id: string; title: string; kind: "book" | "video" | "file"; basis: "details" | "excerpt" };

const BASIS: Record<"details" | "excerpt", string> = {
  details: "details only - the app has none of its text",
  excerpt: "uploaded file - the app can quote it",
};
const COVERAGE: { value: "" | "partial" | "covered"; label: string }[] = [
  { value: "", label: "Not yet" },
  { value: "partial", label: "Partly done" },
  { value: "covered", label: "Done" },
];

/** What is saved of a step: never the view's extra fields. */
function stored(s: StepView): Partial<SourceStep> {
  return { id: s.id, resourceId: s.resourceId, part: s.part, note: s.note, cardId: s.cardId, coverage: s.coverage };
}

/**
 * A plan's way through books and videos (D33, F09-T06): sections and
 * segments in the tutor's order, each planned for a lesson if the tutor
 * wants, and marked partly done or done. A book or video kept as details is
 * said to be details only; an uploaded file is said to be quotable. Each step
 * keeps its id however the list is reordered, so homework can point at it.
 */
export function SourceSteps({
  planId,
  initial,
  offered,
  lessons,
}: {
  planId: string;
  initial: StepView[];
  offered: Offered[];
  lessons: { id: string; title: string }[];
}) {
  const [steps, setSteps] = useState<StepView[]>(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [resourceId, setResourceId] = useState("");
  const [part, setPart] = useState("");
  const [note, setNote] = useState("");

  async function save(next: Partial<SourceStep>[]) {
    setBusy(true);
    setError(null);
    const res = await api<{ steps: StepView[] }>(`/api/plans/${planId}/steps`, { method: "PUT", json: { steps: next } });
    setBusy(false);
    if (!res.ok) {
      setError(res.error);
      return false;
    }
    setSteps(res.data.steps);
    return true;
  }

  const list = steps.map(stored);
  const move = (i: number, by: number) => {
    const next = [...list];
    const [s] = next.splice(i, 1);
    next.splice(i + by, 0, s);
    void save(next);
  };
  const change = (i: number, patch: Partial<SourceStep>) => void save(list.map((s, k) => (k === i ? { ...s, ...patch } : s)));
  const covered = steps.filter((s) => s.coverage === "covered").length;
  const partial = steps.filter((s) => s.coverage === "partial").length;

  return (
    <section className="card card-pad stack-sm" aria-label="Book and video steps">
      <div>
        <h2 className="t-subtitle">Book and video steps</h2>
        <p className="t-small t-muted">
          Your way through a book or a video, in your order: a chapter, some pages, a few minutes. Mark how far the lessons got.
          A step can be given as reading or watching homework. A book or video kept as details stays details: the app never
          makes up what is in it.
        </p>
        {steps.length > 0 && (
          <p className="t-small mt-1">
            {covered} of {steps.length} done{partial ? `, ${partial} partly` : ""}.
          </p>
        )}
      </div>

      {steps.length > 0 && (
        <ol className="rows">
          {steps.map((s, i) => (
            <li key={s.id} className="py-2 stack-sm">
              <div className="flex flex-wrap items-baseline gap-2">
                <span className="font-semibold t-small">
                  {s.n}. {s.title}, {s.part}
                </span>
                <span className="t-small t-muted">{s.basis ? `${s.kind} · ${BASIS[s.basis]}` : "no longer available"}</span>
                {s.url && (
                  <a href={s.url} target="_blank" rel="noopener noreferrer nofollow" className="t-small underline">
                    Open the video
                  </a>
                )}
              </div>
              {s.note && <p className="t-small t-muted">{s.note}</p>}
              <div className="flex flex-wrap items-center gap-2">
                <select
                  className="field w-auto"
                  value={s.coverage ?? ""}
                  disabled={busy}
                  aria-label={`How far step ${s.n} got`}
                  onChange={(e) => change(i, { coverage: (e.target.value || undefined) as SourceStep["coverage"] })}
                >
                  {COVERAGE.map((c) => (
                    <option key={c.value} value={c.value}>
                      {c.label}
                    </option>
                  ))}
                </select>
                <select
                  className="field w-auto"
                  value={s.cardId ?? ""}
                  disabled={busy}
                  aria-label={`Lesson for step ${s.n}`}
                  onChange={(e) => change(i, { cardId: e.target.value || undefined })}
                >
                  <option value="">No lesson chosen</option>
                  {lessons.map((l, k) => (
                    <option key={l.id} value={l.id}>
                      Lesson {k + 1}: {l.title}
                    </option>
                  ))}
                </select>
                <button className="btn btn-ghost btn-sm" disabled={busy || i === 0} onClick={() => move(i, -1)} aria-label={`Move step ${s.n} up`}>
                  Up
                </button>
                <button
                  className="btn btn-ghost btn-sm"
                  disabled={busy || i === steps.length - 1}
                  onClick={() => move(i, 1)}
                  aria-label={`Move step ${s.n} down`}
                >
                  Down
                </button>
                <button className="btn btn-ghost btn-sm" disabled={busy} onClick={() => void save(list.filter((_, k) => k !== i))}>
                  Remove
                </button>
              </div>
            </li>
          ))}
        </ol>
      )}

      {offered.length ? (
        <form
          className="stack-sm"
          onSubmit={(e) => {
            e.preventDefault();
            if (!resourceId || !part.trim()) return;
            void save([...list, { resourceId, part: part.trim(), ...(note.trim() && { note: note.trim() }) }]).then((ok) => {
              if (!ok) return;
              setPart("");
              setNote("");
            });
          }}
        >
          <div className="flex flex-wrap gap-2">
            <select className="field w-auto flex-1" value={resourceId} onChange={(e) => setResourceId(e.target.value)} disabled={busy} aria-label="Book or video">
              <option value="">Choose a book, video or file…</option>
              {offered.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.title} ({r.kind === "file" ? "file" : r.kind}, {r.basis === "details" ? "details only" : "quotable"})
                </option>
              ))}
            </select>
            <input
              className="field w-44"
              value={part}
              onChange={(e) => setPart(e.target.value)}
              placeholder="Chapter 2, pages 14-20"
              maxLength={80}
              disabled={busy}
              aria-label="Which part"
            />
          </div>
          <input
            className="field"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Your note (optional)"
            maxLength={300}
            disabled={busy}
            aria-label="Your note"
          />
          <button className="btn btn-quiet btn-sm self-start" disabled={busy || !resourceId || !part.trim()}>
            Add step
          </button>
        </form>
      ) : (
        <p className="t-small t-muted">
          No books, videos or files for this plan yet.{" "}
          <Link href="/resources" className="underline">
            Your resources
          </Link>
        </p>
      )}

      {error && <p className="note note-warn">{error}</p>}
    </section>
  );
}
