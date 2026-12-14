"use client";

import { useState } from "react";

/** Ends every other session of this tutor; this browser stays signed in. */
export function SignOutOthers() {
  const [state, setState] = useState<"idle" | "busy" | "done" | "failed">("idle");
  return (
    <div className="stack-sm">
      <button
        type="button"
        className="btn btn-quiet self-start"
        disabled={state === "busy"}
        onClick={async () => {
          setState("busy");
          const res = await fetch("/api/account", { method: "DELETE" }).catch(() => null);
          setState(res?.ok ? "done" : "failed");
        }}
      >
        {state === "busy" ? "Signing out…" : "Sign out on all other devices"}
      </button>
      <p className="t-small t-muted" role="status">
        {state === "done"
          ? "Done: every other device now has to sign in again."
          : state === "failed"
            ? "That did not work. Try again in a moment."
            : "For a shared or lost computer. Changing your password does this as well."}
      </p>
    </div>
  );
}
