"use client";

import Link from "next/link";
import { useState } from "react";
import { api } from "@/lib/api";
import type { CopilotProposal } from "@/lib/types";

/**
 * One proposal from the copilot (F07-T03): what it will change, a real
 * preview, and two buttons. Nothing has happened yet.
 *
 * Keeping a drafted lesson, or applying a change, goes through an existing
 * save: the plan's own card save for a draft, the lesson card's save for its
 * fields, the slides' save for a slide rewrite. This card adds no write path
 * of its own, so the slide stale-check and the version kept for undo are the
 * ones the editor already has. Functional only: the app's existing cards,
 * buttons and notes.
 */
export function ProposalCard({
  proposal,
  onResolved,
}: {
  proposal: CopilotProposal;
  /** Called once it is kept, applied or discarded, so the page can refresh. */
  onResolved: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{ cardId?: string; action: "kept" | "applied" | "discarded" } | null>(null);

  const apply = proposal.apply;
  const keepLabel = proposal.kind === "create_lesson" ? "Keep this lesson" : "Apply this change";

  async function keep() {
    setBusy(true);
    setError(null);
    if (apply.via === "draft") {
      const saved = await api<{ ok: boolean; cardId: string }>(
        "/api/copilot/proposal",
        { method: "POST", json: { action: "keep", planId: proposal.planId, draftId: apply.draftId } },
        "The lesson could not be kept. Try again.",
      );
      setBusy(false);
      if (!saved.ok) {
        setError(saved.error);
        return;
      }
      setResult({ cardId: saved.data.cardId, action: "kept" });
      onResolved();
      return;
    }
    const url =
      apply.via === "slide-ops"
        ? `/api/plans/${proposal.planId}/cards/${apply.cardId}/slides`
        : `/api/plans/${proposal.planId}/cards/${apply.cardId}`;
    const saved = await api(
      url,
      { method: "PATCH", json: apply.via === "slide-ops" ? { ops: apply.ops, ai: true } : apply.fields },
      "The change could not be saved. Try again.",
    );
    setBusy(false);
    if (!saved.ok) {
      setError(saved.error);
      return;
    }
    setResult({ cardId: apply.cardId, action: "applied" });
    onResolved();
  }

  async function discard() {
    setBusy(true);
    setError(null);
    if (apply.via === "draft") {
      const dropped = await api(
        "/api/copilot/proposal",
        { method: "POST", json: { action: "discard", planId: proposal.planId, draftId: apply.draftId } },
        "The draft could not be discarded. Try again.",
      );
      setBusy(false);
      if (!dropped.ok) {
        setError(dropped.error);
        return;
      }
    } else {
      setBusy(false);
    }
    setResult({ action: "discarded" });
    onResolved();
  }

  const lessonHref = result?.cardId ? `/plans/${proposal.planId}/${result.cardId}` : undefined;

  return (
    <section className="card card-pad space-y-3" aria-label="Copilot proposal">
      <header className="space-y-1">
        <h3 className="font-semibold">{proposal.title}</h3>
        <p className="t-small t-muted">{proposal.summary}</p>
      </header>

      {proposal.fields && (
        <dl className="grid grid-cols-1 gap-1 t-small sm:grid-cols-2">
          <div>
            <dt className="t-caption t-muted">Topic</dt>
            <dd>{proposal.fields.topic}</dd>
          </div>
          <div>
            <dt className="t-caption t-muted">Length</dt>
            <dd>{proposal.fields.minutes} minutes</dd>
          </div>
          {proposal.fields.level && (
            <div>
              <dt className="t-caption t-muted">Level</dt>
              <dd>{proposal.fields.level}</dd>
            </div>
          )}
          {proposal.fields.objectives.length > 0 && (
            <div className="sm:col-span-2">
              <dt className="t-caption t-muted">This lesson&rsquo;s objectives</dt>
              <dd>{proposal.fields.objectives.join("; ")}</dd>
            </div>
          )}
          {proposal.fields.wishes && (
            <div className="sm:col-span-2">
              <dt className="t-caption t-muted">As asked</dt>
              <dd>{proposal.fields.wishes}</dd>
            </div>
          )}
        </dl>
      )}

      {proposal.slides && proposal.slides.length > 0 && (
        <div className="space-y-1">
          <p className="t-eyebrow">The materials as written</p>
          <ol className="space-y-1 t-small">
            {proposal.slides.map((slide) => (
              <li key={`${slide.number}-${slide.title}`} className="rounded-[var(--radius)] bg-sunken px-3 py-2">
                <span className="t-caption t-muted">
                  Slide {slide.number}
                  {slide.layout ? ` · ${slide.layout}` : ""}
                </span>
                <span className="block font-medium">{slide.title}</span>
                {slide.line && <span className="block t-muted">{slide.line}</span>}
              </li>
            ))}
          </ol>
        </div>
      )}

      {proposal.items && proposal.items.length > 0 && (
        <div className="space-y-1">
          <p className="t-eyebrow">What changes</p>
          <ul className="space-y-2 t-small">
            {proposal.items.map((item) => (
              <li key={item.slideId} className="rounded-[var(--radius)] bg-sunken px-3 py-2">
                <span className="t-caption t-muted">
                  Slide {item.number} · {item.status}
                  {item.changed.length ? ` · ${item.changed.join(", ")}` : ""}
                </span>
                {item.before && (
                  <span className="block">
                    <span className="t-muted">Was: </span>
                    {item.before.title}
                    {item.before.line ? ` — ${item.before.line}` : ""}
                  </span>
                )}
                {item.after && (
                  <span className="block">
                    <span className="t-muted">Becomes: </span>
                    {item.after.title}
                    {item.after.line ? ` — ${item.after.line}` : ""}
                  </span>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}

      {proposal.changes && proposal.changes.length > 0 && (
        <div className="space-y-1">
          <p className="t-eyebrow">What changes</p>
          <ul className="space-y-1 t-small">
            {proposal.changes.map((change) => (
              <li key={change.field} className="rounded-[var(--radius)] bg-sunken px-3 py-2">
                <span className="t-caption t-muted">{change.field}</span>
                <span className="block t-muted">{change.from || "—"}</span>
                <span className="block">{change.to}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {proposal.notes.length > 0 && (
        <ul className="space-y-1">
          {proposal.notes.map((note, index) => (
            <li
              key={`${note.severity}-${index}`}
              className={
                note.severity === "problem"
                  ? "note note-warn"
                  : note.severity === "check"
                    ? "note note-accent"
                    : "note note-quiet"
              }
            >
              {note.text}
            </li>
          ))}
        </ul>
      )}

      {result ? (
        <p className="note note-quiet" role="status">
          {result.action === "kept"
            ? "Kept. The lesson is on the plan."
            : result.action === "applied"
              ? "Applied. The lesson is saved."
              : "Discarded. Nothing on the plan changed."}
          {lessonHref && (
            <>
              {" "}
              <Link href={lessonHref} className="underline">
                Open the lesson
              </Link>
            </>
          )}
        </p>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          <button className="btn btn-primary" onClick={() => void keep()} disabled={busy}>
            {busy ? "Saving…" : keepLabel}
          </button>
          <button className="btn btn-quiet" onClick={() => void discard()} disabled={busy}>
            Discard
          </button>
          <Link href={`/plans/${proposal.planId}`} className="btn btn-quiet btn-sm">
            Open the plan
          </Link>
        </div>
      )}

      {error && <p className="note note-warn">{error}</p>}
    </section>
  );
}
