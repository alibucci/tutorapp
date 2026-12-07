"use client";

import Link from "next/link";
import { useState } from "react";
import { api } from "@/lib/api";
import type { CopilotProposal } from "@/lib/types";

/**
 * One proposal from the copilot (F07-T03/T05): what it will change, a real
 * preview, and what the stored approval's state allows. Nothing has happened
 * yet: applying posts to the approval endpoint, which re-checks ownership,
 * the action, the base revision and idempotency, and then goes through an
 * existing save (the plan's card save, the lesson card's save, the slides'
 * save). This card adds no write path of its own.
 *
 * A stale proposal is shown in plain words and offers a fresh preview - it is
 * never applied over newer work. Functional only: the app's existing cards,
 * buttons and notes.
 */
export function ProposalCard({
  proposal,
  onResolved,
  onRepreview,
}: {
  proposal: CopilotProposal;
  /** Called once it is applied or discarded, so the page can refresh. */
  onResolved: () => void;
  /** Ask the copilot again with the tutor's original words, for a stale preview. */
  onRepreview?: (request: string, cardId?: string) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [state, setState] = useState<CopilotProposal["state"]>(proposal.state);
  const [appliedCardId, setAppliedCardId] = useState<string | undefined>();
  const [repreviewing, setRepreviewing] = useState(false);

  const keepLabel = proposal.kind === "create_lesson" ? "Keep this lesson" : "Apply this change";

  async function apply() {
    setBusy(true);
    setError(null);
    const saved = await api<{ ok: boolean; cardId?: string; already?: boolean; state?: CopilotProposal["state"] }>(
      "/api/copilot/proposal",
      {
        method: "POST",
        json: {
          action: "apply",
          planId: proposal.planId,
          proposalId: proposal.id,
          ...(proposal.idempotencyKey && { idempotencyKey: proposal.idempotencyKey }),
        },
      },
      "The change could not be applied. Try again.",
    );
    setBusy(false);
    if (!saved.ok) {
      // A stale refusal marks the stored proposal stale; show that plainly
      // rather than pretending nothing happened or retrying silently.
      if (saved.data?.state) setState(saved.data.state);
      setError(saved.error);
      return;
    }
    setState("applied");
    setAppliedCardId(saved.data.cardId);
    onResolved();
  }

  async function discard() {
    setBusy(true);
    setError(null);
    const dropped = await api<{ ok: boolean; state?: CopilotProposal["state"] }>(
      "/api/copilot/proposal",
      { method: "POST", json: { action: "discard", planId: proposal.planId, proposalId: proposal.id } },
      "The proposal could not be discarded. Try again.",
    );
    setBusy(false);
    if (!dropped.ok) {
      if (dropped.data?.state) setState(dropped.data.state);
      setError(dropped.error);
      return;
    }
    setState("discarded");
    onResolved();
  }

  async function repreview() {
    if (!onRepreview || !proposal.request) return;
    setRepreviewing(true);
    setError(null);
    await onRepreview(proposal.request, proposal.cardId);
    setRepreviewing(false);
  }

  const shownCardId = appliedCardId ?? (state === "applied" ? proposal.cardId : undefined);
  const lessonHref = shownCardId ? `/plans/${proposal.planId}/${shownCardId}` : undefined;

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

      {state === "stale" ? (
        <div className="space-y-2">
          <p className="note note-warn" role="status">
            The plan changed since this preview, so nothing was applied. Ask the copilot for a fresh preview
            and read it before keeping anything.
          </p>
          {onRepreview && proposal.request && (
            <button className="btn btn-primary" onClick={() => void repreview()} disabled={busy || repreviewing}>
              {repreviewing ? "Asking…" : "Preview again"}
            </button>
          )}
        </div>
      ) : state === "applied" ? (
        <p className="note note-quiet" role="status">
          Applied. The lesson is saved.
          {lessonHref && (
            <>
              {" "}
              <Link href={lessonHref} className="underline">
                Open the lesson
              </Link>
            </>
          )}
        </p>
      ) : state === "discarded" || state === "rejected" ? (
        <p className="note note-quiet" role="status">
          {state === "rejected" ? "Turned down." : "Discarded."} Nothing on the plan changed.
        </p>
      ) : (
        <div className="space-y-2">
          <p className="t-caption t-muted" role="status">
            Waiting for your decision. Nothing on the plan has changed yet.
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <button className="btn btn-primary" onClick={() => void apply()} disabled={busy}>
              {busy ? "Saving…" : keepLabel}
            </button>
            <button className="btn btn-quiet" onClick={() => void discard()} disabled={busy}>
              Discard
            </button>
            <Link href={`/plans/${proposal.planId}`} className="btn btn-quiet btn-sm">
              Open the plan
            </Link>
          </div>
        </div>
      )}

      {error && <p className="note note-warn">{error}</p>}
    </section>
  );
}
