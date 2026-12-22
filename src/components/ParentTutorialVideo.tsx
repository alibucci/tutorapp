"use client";

import { useState } from "react";
import { HelpVideo } from "@/components/HelpVideo";

/**
 * One of the two CN parent tutorial videos (H318 §6), on the weekly-note
 * page. Shown once per parent per child by default - there is no parent
 * login to key a "seen" flag off server-side, so a client-side flag tied to
 * this child's id is what the page's existing no-auth design allows (spec
 * flags this as a known limitation, not a gap to silently work around).
 * Never autoplays with sound: HelpVideo already waits for a tap on Play.
 */
export function ParentTutorialVideo({
  studentId,
  storageKey,
  title,
  why,
  src,
  poster,
}: {
  studentId: string;
  /** Distinguishes the two videos under the same child. */
  storageKey: "pv1" | "pv2";
  title: string;
  why: string;
  src: string;
  poster: string;
}) {
  const key = `parent-video-seen-${storageKey}-${studentId}`;
  const [dismissed, setDismissed] = useState(() => typeof window !== "undefined" && window.localStorage.getItem(key) === "1");

  if (dismissed) return null;

  function dismiss() {
    window.localStorage.setItem(key, "1");
    setDismissed(true);
  }

  return (
    <section className="card card-pad space-y-3">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="t-title">{title}</h2>
          <p className="t-small t-muted mt-1">{why}</p>
        </div>
        <button type="button" onClick={dismiss} className="t-small t-muted shrink-0" aria-label="Hide this video">
          ✕
        </button>
      </div>
      <HelpVideo src={src} poster={poster} title={title} />
    </section>
  );
}
