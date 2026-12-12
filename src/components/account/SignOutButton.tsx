"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

/** Sign out of this browser, through the same door as the side menu. */
export function SignOutButton() {
  const router = useRouter();
  const [leaving, setLeaving] = useState(false);
  return (
    <button
      type="button"
      className="btn btn-quiet self-start"
      disabled={leaving}
      onClick={async () => {
        setLeaving(true);
        await fetch("/api/auth", { method: "DELETE" });
        router.push("/login");
        router.refresh();
      }}
    >
      {leaving ? "Signing out…" : "Sign out"}
    </button>
  );
}
