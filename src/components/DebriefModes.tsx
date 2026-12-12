"use client";

import { useCallback, useState } from "react";
import { DebriefRecorder } from "@/components/DebriefRecorder";
import { QUICK_PROMPT, type Lesson } from "@/lib/types";

export type DebriefMode = "quick" | "guided";

/**
 * Quick or Guided (UI/UX V2, prototype 08): one reflection in the tutor's own
 * words, or the five questions one at a time. Both go through the same
 * recorder and the same summary; the choice is offered only before anything
 * has been said or saved, so a debrief is never split across the two.
 */
export function DebriefModes({ lesson, initial, switchable }: { lesson: Lesson; initial: DebriefMode; switchable: boolean }) {
  const [mode, setMode] = useState<DebriefMode>(initial);
  // Once anything is said or typed, the debrief stays in the mode it was begun in.
  const [locked, setLocked] = useState(!switchable);
  const lock = useCallback(() => setLocked(true), []);
  return (
    <div className="stack">
      {!locked && (
        <div className="v2-seg self-start" role="group" aria-label="Debrief">
          <button type="button" aria-pressed={mode === "quick"} onClick={() => setMode("quick")}>
            Quick
          </button>
          <button type="button" aria-pressed={mode === "guided"} onClick={() => setMode("guided")}>
            Guided questions
          </button>
        </div>
      )}
      {mode === "quick" ? (
        <DebriefRecorder key="quick" lesson={lesson} prompts={[QUICK_PROMPT]} quick onBegun={lock} />
      ) : (
        <DebriefRecorder key="guided" lesson={lesson} onBegun={lock} />
      )}
    </div>
  );
}
