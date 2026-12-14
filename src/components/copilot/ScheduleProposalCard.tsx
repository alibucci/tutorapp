"use client";

import { useState } from "react";
import { api } from "@/lib/api";
import type { CopilotScheduleProposal } from "@/lib/types";

/**
 * A schedule change the copilot prepared (FF-001): the change line by line,
 * the clashes it found, and Confirm / Discard. Nothing has changed until
 * Confirm; the server then applies the stored change to the schedule as it is
 * now, and refuses if the schedule was changed since this was prepared.
 */
export function ScheduleProposalCard({
  proposal,
  conversationId,
  onResolved,
}: {
  proposal: CopilotScheduleProposal;
  conversationId: string;
  onResolved: () => void;
}) {
  const [state, setState] = useState(proposal.state);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function decide(decision: "apply" | "discard") {
    setBusy(true);
    setError(null);
    const result = await api<{ state: CopilotScheduleProposal["state"] }>(
      "/api/copilot/schedule",
      { method: "POST", json: { conversationId, proposalId: proposal.id, decision } },
      decision === "apply" ? "The change could not be saved. Try again." : "It could not be discarded. Try again.",
    );
    setBusy(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setState(result.data.state);
    onResolved();
  }

  return (
    <section className="card card-pad space-y-3" aria-label="Schedule change">
      <header className="space-y-1">
        <h3 className="font-semibold">Change {proposal.name}&rsquo;s lessons</h3>
        <p className="t-small t-muted">
          {state === "pending"
            ? "Nothing is saved until you confirm. Times are on your own clock."
            : state === "applied"
              ? "Saved. The schedule on Home and in settings shows it now."
              : "Discarded. Nothing changed."}
        </p>
      </header>
      <ul className="space-y-1 t-small">
        {proposal.lines.map((line) => (
          <li key={line} className="rounded-[var(--radius)] bg-sunken px-3 py-2">
            {line}
          </li>
        ))}
      </ul>
      {proposal.conflicts.length > 0 && (
        <div className="note note-warn space-y-1" role="note">
          <p className="font-semibold">Overlaps another lesson</p>
          <ul className="t-small list-disc pl-5">
            {proposal.conflicts.map((c) => (
              <li key={c}>{c}</li>
            ))}
          </ul>
          <p className="t-small">You can still confirm it; nothing is moved for you.</p>
        </div>
      )}
      {error && <p className="note note-warn">{error}</p>}
      {state === "pending" && (
        <div className="flex flex-wrap gap-2">
          <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void decide("apply")}>
            {busy ? "Saving…" : "Confirm change"}
          </button>
          <button type="button" className="btn btn-ghost" disabled={busy} onClick={() => void decide("discard")}>
            Discard
          </button>
        </div>
      )}
    </section>
  );
}
