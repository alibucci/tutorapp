"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";

const noSubscribe = () => () => {};

/**
 * The homework as the learner sees it, inside the tutor's review page
 * (FF-013): the real game, playable, in a frame. Full screen and back with
 * Esc, the page keeping its place; "Start again" reloads it. Nothing answered
 * here is saved: the frame runs the tutor's preview, and the server refuses a
 * tutor's answers, scores and voice consent.
 *
 * `version` changes whenever the homework does (a new picture, rebuilt
 * games, the focus line), so the frame shows the stored homework, never an
 * older copy.
 */
export function HomeworkPreviewFrame({
  lessonId,
  learner,
  version,
  note,
}: {
  lessonId: string;
  learner: string;
  version: string;
  /** One line on which version this is, e.g. sent on a day. */
  note: string;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [round, setRound] = useState(0);
  const [full, setFull] = useState(false);
  // Known only in the browser: the server renders the fallback link.
  const fullscreenEnabled = useSyncExternalStore(noSubscribe, () => Boolean(document.fullscreenEnabled), () => false);
  const [refused, setRefused] = useState(false);
  const canFull = fullscreenEnabled && !refused;

  useEffect(() => {
    const on = () => setFull(document.fullscreenElement === box.current);
    document.addEventListener("fullscreenchange", on);
    return () => document.removeEventListener("fullscreenchange", on);
  }, []);

  async function toggleFull() {
    if (document.fullscreenElement) await document.exitFullscreen();
    else await box.current?.requestFullscreen().catch(() => setRefused(true));
  }

  const src = `/preview/homework/${lessonId}`;
  return (
    <section className="v2-hw-preview stack-sm min-w-0" aria-labelledby="hw-preview-title">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="hw-preview-title" className="t-subtitle font-semibold">
          As {learner} sees it
        </h2>
        <p className="t-small t-muted">{note}</p>
      </div>
      <div ref={box} className={`v2-hw-preview-box${full ? " is-full" : ""}`}>
        <div className="v2-hw-preview-bar">
          <span className="t-small">Preview: nothing you answer here is saved.</span>
          <span className="flex flex-wrap gap-2">
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setRound((n) => n + 1)}>
              Start again
            </button>
            {canFull ? (
              <button type="button" className="btn btn-quiet btn-sm" onClick={() => void toggleFull()}>
                {full ? "Back to the review" : "Full screen"}
              </button>
            ) : (
              <a className="btn btn-quiet btn-sm" href={src} target="_blank" rel="noopener">
                Open on its own
              </a>
            )}
          </span>
        </div>
        <iframe key={`${version}-${round}`} src={src} title={`The homework as ${learner} sees it`} className="v2-hw-preview-frame" />
      </div>
    </section>
  );
}
