"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { api } from "@/lib/api";

type LifecycleAction = "pause" | "resume" | "complete";

const LIFECYCLE_LABEL: Record<LifecycleAction, string> = {
  pause: "Pause the plan",
  resume: "Resume the plan",
  complete: "Mark as completed",
};

/**
 * The plan's own actions, out of the way (UI/UX V2, plan detail 8; F08
 * lifecycle): pause, resume or complete an open plan, archive it, or
 * restore an archived one. Only the actions the server offers for the
 * plan's state are shown (`actions` comes from lifecycleActions). Completing
 * is final, so it is confirmed; archiving deletes nothing.
 */
export function PlanMenu({
  planId,
  archived,
  restorable,
  actions = [],
}: {
  planId: string;
  archived: boolean;
  restorable: boolean;
  actions?: LifecycleAction[];
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [confirm, setConfirm] = useState<null | "archive" | "complete">(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function patch(json: Record<string, unknown>) {
    setBusy(true);
    setError(null);
    const result = await api(`/api/plans/${planId}`, { method: "PATCH", json });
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
        <div className="card absolute right-0 top-full z-10 mt-1 flex w-52 flex-col p-1" onClick={() => setOpen(false)}>
          {!archived &&
            actions.map((a) => (
              <button
                key={a}
                className="btn btn-ghost btn-sm justify-start"
                disabled={busy}
                onClick={() => (a === "complete" ? setConfirm("complete") : void patch({ lifecycle: a }))}
              >
                {LIFECYCLE_LABEL[a]}
              </button>
            ))}
          {archived ? (
            <button className="btn btn-ghost btn-sm justify-start" disabled={busy} onClick={() => void patch({ archived: false })}>
              Restore the plan
            </button>
          ) : (
            <button className="btn btn-ghost btn-sm justify-start" disabled={busy} onClick={() => setConfirm("archive")}>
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
        open={confirm === "archive"}
        title="Archive this plan?"
        body="Nothing is deleted: its lessons and what was taught stay, and you can restore it from Archived on the Plans page. A new plan can then be made for the same child or group."
        confirmLabel="Archive"
        cancelLabel="Keep it"
        onConfirm={() => {
          setConfirm(null);
          void patch({ archived: true });
        }}
        onCancel={() => setConfirm(null)}
      />
      <ConfirmDialog
        open={confirm === "complete"}
        title="Mark this plan as completed?"
        body="Its lessons and what was taught stay, and it moves to Completed on the Plans page. No more lessons are suggested for it. A completed plan cannot be reopened; a new plan can be made for the same child or group."
        confirmLabel="Mark as completed"
        cancelLabel="Keep it open"
        onConfirm={() => {
          setConfirm(null);
          void patch({ lifecycle: "complete" });
        }}
        onCancel={() => setConfirm(null)}
      />
    </div>
  );
}
