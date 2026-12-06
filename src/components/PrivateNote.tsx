"use client";

import { useState } from "react";

/**
 * The tutor's private note on a lesson (F10-T03), read and changed after the
 * debrief. Only the tutor's pages show it: it is not sent to a model and is
 * kept out of everything the family sees (familyView.ts).
 */
export function PrivateNote({ lessonId, note }: { lessonId: string; note?: string }) {
  const [saved, setSaved] = useState(note ?? "");
  const [draft, setDraft] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save() {
    if (draft === null) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/lessons/${lessonId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ privateNote: draft.slice(0, 4000) }),
      });
      if (!res.ok) throw new Error();
      setSaved(draft);
      setDraft(null);
    } catch {
      setError("Could not save it. Your text is still here - try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="card card-pad space-y-2">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="t-subtitle">Private note</h2>
        <span className="t-caption t-muted">Only you see this</span>
      </div>
      {draft === null ? (
        <>
          <p className="t-small whitespace-pre-wrap">
            {saved || <span className="t-muted">Nothing yet.</span>}
          </p>
          <button type="button" className="btn btn-quiet" onClick={() => setDraft(saved)}>
            {saved ? "Edit" : "Add a note"}
          </button>
        </>
      ) : (
        <>
          <textarea
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            rows={3}
            maxLength={4000}
            className="field"
            aria-label="Private note"
          />
          <p className="t-caption t-muted">
            Not used for the summary, the homework or anything the family sees.
          </p>
          {error && <p className="note note-warn">{error}</p>}
          <div className="flex flex-wrap gap-2">
            <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void save()}>
              {busy ? "Saving..." : "Save"}
            </button>
            <button type="button" className="btn btn-quiet" disabled={busy} onClick={() => setDraft(null)}>
              Cancel
            </button>
          </div>
        </>
      )}
    </section>
  );
}
