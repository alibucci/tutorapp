"use client";

import { HelpVideo } from "@/components/HelpVideo";
import { useStoredValue, writeStoredValue } from "@/lib/useStoredValue";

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
  // null on the server and until mounted, same as "not dismissed" - matches
  // the server's render, so hydration never disagrees with it (H331).
  const dismissed = useStoredValue(key) === "1";

  if (dismissed) return null;

  function dismiss() {
    writeStoredValue(key, "1");
  }

  return (
    <section className="card card-pad space-y-3">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="t-title">{title}</h2>
          <p className="t-small t-muted mt-1">{why}</p>
        </div>
        <button
          type="button"
          onClick={dismiss}
          className="t-small t-muted grid h-11 w-11 shrink-0 place-items-center -m-2.5"
          aria-label="Hide this video"
        >
          ✕
        </button>
      </div>
      <HelpVideo src={src} poster={poster} title={title} />
    </section>
  );
}
