"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

/** The family's way out, at the foot of their account page. */
export function FamilySignOut() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  async function out() {
    setBusy(true);
    await fetch("/api/auth", { method: "DELETE" });
    router.push("/login");
    router.refresh();
  }
  return (
    <button type="button" className="btn btn-ghost w-full" disabled={busy} onClick={() => void out()}>
      {busy ? "Signing out…" : "Sign out"}
    </button>
  );
}
