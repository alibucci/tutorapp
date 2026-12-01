"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { api } from "@/lib/api";

/**
 * Delete one lesson for good, with what was made from it. Asked first; the
 * server wants the confirmation in the request as well.
 */
export function DeleteLesson({ lessonId, backHref }: { lessonId: string; backHref: string }) {
  const router = useRouter();
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function remove() {
    setConfirming(false);
    setBusy(true);
    setError(null);
    const result = await api(`/api/lessons/${lessonId}`, { method: "DELETE", json: { confirm: true } });
    setBusy(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    router.push(backHref);
  }

  return (
    <div>
      <button onClick={() => setConfirming(true)} disabled={busy} className="btn btn-quiet">
        {busy ? "Deleting…" : "Delete this lesson"}
      </button>
      {error && <p className="note note-warn mt-2">{error}</p>}
      <ConfirmDialog
        open={confirming}
        title="Delete this lesson for good?"
        body="The transcript, debrief, summary, homework and its pictures are removed, and the lesson no longer counts in the learner's skills, weekly notes or plan. It cannot be undone. A message already sent to the family stays where it was sent."
        confirmLabel="Delete for good"
        cancelLabel="Keep"
        onConfirm={() => void remove()}
        onCancel={() => setConfirming(false)}
      />
    </div>
  );
}
