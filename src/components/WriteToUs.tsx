"use client";

import { useState } from "react";
import { ChipChoice } from "@/components/ChipChoice";
import { SUPPORT_KINDS, SUPPORT_MAX, SUPPORT_MIN, type SupportKind } from "@/lib/support";

/** The screen the tutor came from, when it was one of ours: the server takes the ids out. */
function cameFrom(): string | undefined {
  try {
    const ref = new URL(document.referrer);
    return ref.origin === window.location.origin && ref.pathname !== window.location.pathname ? ref.pathname : undefined;
  } catch {
    return undefined;
  }
}

/**
 * "Write to us" (UI/UX V2, Help; Alibi's decision of 11 Dec 2026): something
 * that is not working, or a suggestion, straight to the aloudli team. No
 * support address or chat ID is shown, and nothing about a student is sent
 * along - only what the tutor types and which screen they came from.
 */
export function WriteToUs({ initialKind = "problem" }: { initialKind?: SupportKind }) {
  const [kind, setKind] = useState<SupportKind>(initialKind);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState<{ replyTo: string | null } | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/support", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kind, text, page: cameFrom() }),
      });
      const body = (await res.json().catch(() => ({}))) as { error?: string; replyTo?: string | null };
      if (!res.ok) throw new Error(body.error ?? "It did not go through. Nothing was sent - try again.");
      setSent({ replyTo: body.replyTo ?? null });
      setText("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "It did not go through. Nothing was sent - try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section id="write-to-us" className="card card-pad space-y-4 scroll-mt-24" aria-labelledby="write-to-us-title">
      <div>
        <h2 id="write-to-us-title" className="t-title">
          Write to us
        </h2>
        <p className="t-small t-muted mt-1">Something not working, or an idea for aloudli? It goes straight to the team.</p>
      </div>

      {sent ? (
        <div className="space-y-3" role="status">
          <p className="note note-accent">
            Thank you - it reached us.{" "}
            {sent.replyTo
              ? `If we need to answer, we write to ${sent.replyTo}.`
              : "To get an answer by email, confirm your email address under Account."}
          </p>
          <button type="button" className="btn btn-quiet btn-sm" onClick={() => setSent(null)}>
            Write another
          </button>
        </div>
      ) : (
        <form onSubmit={submit} className="space-y-4">
          <ChipChoice
            label="What is it about?"
            name="support-kind"
            value={kind}
            onChange={setKind}
            options={SUPPORT_KINDS.map((k) => ({ value: k.id, label: k.label }))}
          />
          <label className="block">
            <span className="label">{kind === "problem" ? "What happened?" : "Your suggestion"}</span>
            <textarea
              value={text}
              onChange={(e) => setText(e.target.value)}
              rows={5}
              maxLength={SUPPORT_MAX}
              placeholder={
                kind === "problem"
                  ? "What you did, what you expected, and what happened instead."
                  : "What would make aloudli better for you?"
              }
              className="field"
            />
            <span className="hint">
              Please leave out children&rsquo;s names and other personal details. We see only what you write here
              and which screen you came from.
            </span>
          </label>
          {error && (
            <p className="note note-warn" role="alert">
              {error}
            </p>
          )}
          <button className="btn btn-primary" disabled={busy || text.trim().length < SUPPORT_MIN}>
            {busy ? "Sending…" : "Send"}
          </button>
        </form>
      )}
    </section>
  );
}
