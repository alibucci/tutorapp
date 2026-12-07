"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { clearLiveResume, readLiveResume } from "@/lib/liveResume";

/**
 * "Continue" on the child's home (F05-T03 resume). The session id was put in
 * this device's storage by the live page after the child joined; this asks
 * the existing child state route whether that session is still open and only
 * then offers the way back. It does not join, answer, or authorise anything:
 * the live page still takes the link key and the code.
 */
export function LiveResume({ linkKey }: { linkKey: string }) {
  const [sessionId, setSessionId] = useState<string | null>(null);

  useEffect(() => {
    const saved = readLiveResume(linkKey);
    if (!saved) return;
    let stop = false;
    void (async () => {
      try {
        const res = await fetch(`/api/live/${saved.sessionId}/state?key=${encodeURIComponent(linkKey)}`, {
          cache: "no-store",
        });
        if (!res.ok) {
          clearLiveResume(linkKey);
          return;
        }
        const data = (await res.json()) as { open?: boolean };
        if (stop) return;
        if (!data.open) {
          clearLiveResume(linkKey);
          return;
        }
        setSessionId(saved.sessionId);
      } catch {
        // Offline: ask again next time the home is opened.
      }
    })();
    return () => {
      stop = true;
    };
  }, [linkKey]);

  if (!sessionId) return null;

  return (
    <Link
      href={`/s/${linkKey}/live/${sessionId}`}
      className="card card-pad flex items-center justify-between gap-3"
    >
      <span className="t-body font-semibold">Your live lesson is open.</span>
      <span className="t-small font-semibold text-accent">Continue →</span>
    </Link>
  );
}
