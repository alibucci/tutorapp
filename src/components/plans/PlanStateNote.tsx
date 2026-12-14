"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { api } from "@/lib/api";

/**
 * Says why nothing new is suggested on a paused or completed plan (F08
 * lifecycle), with Resume on a paused one. The draft and suggestion routes
 * refuse a paused plan already; this puts the way back on the page.
 */
export function PlanStateNote({ planId, state }: { planId: string; state: "paused" | "completed" | "superseded" }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function resume() {
    setBusy(true);
    setError(null);
    const result = await api(`/api/plans/${planId}`, { method: "PATCH", json: { lifecycle: "resume" } });
    setBusy(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    router.refresh();
  }

  if (state === "superseded") {
    return (
      <p className="note" role="status">
        A newer plan replaced this one. Its lessons stay here to look back on; nothing new is suggested for it.
      </p>
    );
  }
  if (state === "completed") {
    return (
      <p className="note" role="status">
        This plan is completed. Its lessons stay here to look back on; nothing new is suggested for it.
      </p>
    );
  }
  return (
    <div className="note flex flex-wrap items-center gap-3" role="status">
      <span className="min-w-0 flex-1">This plan is paused. Nothing new is suggested or written for it until it is resumed.</span>
      <button type="button" className="btn btn-primary btn-sm" disabled={busy} onClick={() => void resume()}>
        {busy ? "Resuming…" : "Resume"}
      </button>
      {error && (
        <span className="t-small w-full" role="alert">
          {error}
        </span>
      )}
    </div>
  );
}
