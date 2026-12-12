"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { api } from "@/lib/api";

/**
 * The plan's own actions, out of the way (UI/UX V2, plan detail 8): archive,
 * or restore an archived one. Only what the API does today; restoring is
 * refused by the server when another plan for the same child is open, and
 * the reason is shown. Archiving deletes nothing.
 */
export function PlanMenu({ planId, archived, restorable }: { planId: string; archived: boolean; restorable: boolean }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function set(archivedNow: boolean) {
    setBusy(true);
    setError(null);
    const result = await api(`/api/plans/${planId}`, { method: "PATCH", json: { archived: archivedNow } });
    setBusy(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    router.refresh();
  }

  if (archived && !restorable) return null;

  return (
    <div className="relative">
      <button type="button" className="btn btn-ghost btn-sm" aria-label="Plan actions" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        ⋯
      </button>
      {open && (
        <div className="card absolute right-0 top-full z-10 mt-1 flex w-48 flex-col p-1" onClick={() => setOpen(false)}>
          {archived ? (
            <button className="btn btn-ghost btn-sm justify-start" disabled={busy} onClick={() => void set(false)}>
              Restore the plan
            </button>
          ) : (
            <button className="btn btn-ghost btn-sm justify-start" disabled={busy} onClick={() => setConfirm(true)}>
              Archive the plan
            </button>
          )}
        </div>
      )}
      {error && (
        <p className="note note-warn absolute right-0 top-full z-10 mt-1 w-64" role="alert">
          {error}
        </p>
      )}
      <ConfirmDialog
        open={confirm}
        title="Archive this plan?"
        body="Nothing is deleted: its lessons and what was taught stay, and you can restore it from Archived on the Plans page. A new plan can then be made for the same child or group."
        confirmLabel="Archive"
        cancelLabel="Keep it"
        onConfirm={() => {
          setConfirm(false);
          void set(true);
        }}
        onCancel={() => setConfirm(false)}
      />
    </div>
  );
}
