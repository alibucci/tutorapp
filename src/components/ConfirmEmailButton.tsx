"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { api } from "@/lib/api";

/** The one step that confirms an address: a person pressing it, not a link being opened. */
export function ConfirmEmailButton({ token }: { token: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function confirm() {
    setBusy(true);
    setError(null);
    const result = await api<{ next: string }>(
      "/api/account/email/confirm",
      { method: "POST", json: { token } },
      "Could not confirm the email. Try again.",
    );
    if (!result.ok) {
      setError(result.error);
      setBusy(false);
      return;
    }
    router.replace(result.data.next);
    router.refresh();
  }

  return (
    <div className="stack-sm">
      {error && (
        <p role="alert" className="note note-warn">
          {error}
        </p>
      )}
      <button type="button" onClick={confirm} disabled={busy} className="btn btn-primary btn-lg btn-block">
        {busy ? "Confirming…" : "Confirm this email"}
      </button>
    </div>
  );
}
