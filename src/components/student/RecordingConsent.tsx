"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { ConfirmDialog } from "@/components/ConfirmDialog";

const DATE = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric" });

/**
 * Recording consent, in the student's Settings (UI/UX V2). It used to be asked
 * only when the student was added; the founders took it out of that form (12
 * Dec 2026), so it lives here, after creation. The rule is the same as
 * before: the server stamps the time, and withdrawing must always be
 * possible. Without consent only the tutor's own voice is used.
 */
export function RecordingConsent({
  studentId,
  studentName,
  grantedBy,
  grantedAt,
}: {
  studentId: string;
  studentName: string;
  grantedBy?: string;
  grantedAt?: string;
}) {
  const router = useRouter();
  const [who, setWho] = useState("");
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const first = studentName.split(/\s+/)[0];

  async function save(consentFrom: string | null) {
    setBusy(true);
    setError(null);
    const res = await fetch(`/api/students/${studentId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ consentFrom }),
    }).catch(() => null);
    setBusy(false);
    if (!res?.ok) {
      setError("Could not save. Nothing changed - try again.");
      return;
    }
    setWho("");
    router.refresh();
  }

  return (
    <div className="space-y-3">
      <h3 className="t-subtitle font-semibold">Recording</h3>
      {grantedBy ? (
        <>
          <p className="t-small">
            {grantedBy} agreed in writing{grantedAt ? ` on ${DATE.format(new Date(grantedAt))}` : ""}. The words of both
            voices are written down; the audio is never kept.
          </p>
          <button type="button" className="btn btn-quiet btn-sm" disabled={busy} onClick={() => setConfirm(true)}>
            Withdraw consent
          </button>
          <ConfirmDialog
            open={confirm}
            title="Withdraw recording consent?"
            body={`From the next lesson only your own voice is used, never ${first}'s. Lessons already done keep what they have.`}
            confirmLabel="Withdraw"
            cancelLabel="Keep it"
            onConfirm={() => {
              setConfirm(false);
              void save(null);
            }}
            onCancel={() => setConfirm(false)}
          />
        </>
      ) : (
        <form
          className="space-y-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (who.trim()) void save(who.trim());
          }}
        >
          <label className="block">
            <span className="label">
              Who agreed in writing <span className="t-muted font-normal">· optional</span>
            </span>
            <input
              value={who}
              onChange={(e) => setWho(e.target.value)}
              maxLength={120}
              placeholder="Their name - e.g. Li Na (mother)"
              className="field"
            />
            <span className="hint">
              Only once you hold written consent - from the parent, or from {first} for an adult learner. Left empty,
              only your voice is used, never {first}&rsquo;s.
            </span>
          </label>
          <button className="btn btn-quiet btn-sm" disabled={busy || !who.trim()}>
            {busy ? "Saving…" : "Save consent"}
          </button>
        </form>
      )}
      {error && (
        <p className="note note-warn" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
