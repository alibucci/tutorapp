"use client";

import { useState } from "react";
import { api } from "@/lib/api";

/** What the child's page is given of a reading or watching task: the tutor's words and the video link, nothing else. */
export type ReadingForChild = {
  kind: "book" | "video" | "file";
  title: string;
  part: string;
  note?: string;
  url?: string;
  done: boolean;
};

/**
 * A reading or watching task with the homework (D34, F09-T06), on the
 * child's screen: what to read or watch, the tutor's note, the video's link,
 * and "I did it" - confirmed on its own, apart from the games. Once said, it
 * stays said; only the tutor can undo it.
 */
export function ReadingTask({
  lessonId,
  linkKey,
  reading,
  preview,
}: {
  lessonId: string;
  linkKey?: string;
  reading: ReadingForChild;
  preview?: boolean;
}) {
  const [done, setDone] = useState(reading.done);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function confirm() {
    setBusy(true);
    setError(null);
    const res = await api(`/api/lessons/${lessonId}/homework/reading`, { method: "POST", json: { done: true, key: linkKey } }, "Could not save that. Try again.");
    setBusy(false);
    if (!res.ok) setError(res.error);
    else setDone(true);
  }

  return (
    <div className="game-tip mt-3" role="group" aria-label={reading.kind === "video" ? "Something to watch" : "Something to read"}>
      <p>
        <span className="game-small">{reading.kind === "video" ? "Also watch" : "Also read"}</span> “{reading.title}”
        {reading.part ? `, ${reading.part}` : ""}
      </p>
      {reading.note && <p className="mt-1">{reading.note}</p>}
      {reading.url && (
        <p className="mt-1">
          <a href={reading.url} target="_blank" rel="noopener noreferrer nofollow" className="underline">
            Open the video
          </a>
        </p>
      )}
      {done ? (
        <p className="mt-2" role="status">
          Done - well done!
        </p>
      ) : (
        <button onClick={() => void confirm()} disabled={busy || preview} className="game-button game-button-small mt-2">
          I did it
        </button>
      )}
      {error && (
        <p className="game-error mt-2" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
