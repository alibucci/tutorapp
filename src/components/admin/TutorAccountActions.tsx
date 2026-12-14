"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { useIssueLink } from "@/components/IssuedLinks";

/**
 * Account & security on the tutor page (screen 29): a new sign-in link, and
 * suspend or restore, each saying first what it does to the tutor and their
 * learners. The same PATCH /api/tutors/[id] the directory uses.
 */
export function TutorAccountActions({ id, name, login, active, learners }: { id: string; name: string; login: string; active: boolean; learners: number }) {
  const router = useRouter();
  const issueLink = useIssueLink();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function patch(payload: Record<string, unknown>) {
    setError(null);
    setBusy(true);
    try {
      const res = await fetch(`/api/tutors/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const body = (await res.json().catch(() => ({}))) as { link?: string; expiresAt?: string; error?: string };
      if (!res.ok) {
        setError(body.error ?? "That did not work. Try again.");
        return;
      }
      if (body.link && body.expiresAt) issueLink({ tutorId: id, name, login, link: body.link, expiresAt: body.expiresAt });
      router.refresh();
    } catch {
      setError("Could not reach the server. Check the connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  const impact = active
    ? `${name} is signed out everywhere and cannot sign in. Their ${learners} ${learners === 1 ? "learner keeps" : "learners keep"} every record; nothing is deleted, and restoring brings it all back.`
    : `${name} can sign in again with their password, and sees everything as it was.`;

  return (
    <div className="stack">
      <div className="card card-pad stack-sm">
        <h3 className="t-subtitle">New sign-in link</h3>
        <p className="t-small t-muted">Their current password and any earlier link stop working, and they are signed out everywhere until they use it.</p>
        <div>
          <button
            className="btn btn-quiet"
            disabled={busy}
            onClick={() => {
              if (window.confirm(`Make a new sign-in link for ${name}?`)) void patch({ resetPassword: true });
            }}
          >
            Make a new sign-in link
          </button>
        </div>
      </div>
      <div className="card card-pad stack-sm">
        <h3 className="t-subtitle">{active ? "Suspend" : "Restore"}</h3>
        <p className="t-small t-muted">{impact}</p>
        <div>
          <button
            className={active ? "btn btn-soft" : "btn btn-primary"}
            disabled={busy}
            onClick={() => {
              if (window.confirm(impact)) void patch({ active: !active });
            }}
          >
            {active ? `Suspend ${name}` : `Restore ${name}`}
          </button>
        </div>
      </div>
      {error && (
        <p role="alert" className="note note-warn">
          {error}
        </p>
      )}
    </div>
  );
}
