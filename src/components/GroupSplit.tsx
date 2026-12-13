"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { api } from "@/lib/api";
import type { Lesson, TranscriptSegment } from "@/lib/types";

const UNKNOWN = "unknown";

function draftKey(id: string) {
  return `tutor-signal:group:${id}`;
}

/**
 * Review learning observations (UI/UX V2, prototype 10b; formerly "Who said
 * what"): what each child's own lesson will be built from - the tutor's words
 * about them - and, where the lesson was transcribed, whose each part was,
 * suggested from the names the tutor used, for the tutor to check. Nothing reaches a child or a parent from here: this makes each child's
 * own lesson, and those are reviewed and sent one at a time as usual.
 *
 * "Not sure" is a fine answer. Those lines simply go to nobody, and each child's
 * summary still has the tutor's debrief.
 */
export function GroupSplit({
  lessonId,
  title,
  students,
  transcript,
  hasTranscript,
  notes,
}: {
  lessonId: string;
  title: string;
  students: { id: string; name: string }[];
  /** What the tutor's debrief says about each child, by student id: it goes to that child only. */
  notes: Record<string, string>;
  transcript: TranscriptSegment[];
  hasTranscript: boolean;
}) {
  const router = useRouter();
  const lines = transcript.length;
  const labelled = transcript.some((seg) => seg.who);
  /** The tutor's corrections, by line. Kept on the phone until they are used. */
  const [edits, setEdits] = useState<Record<number, string>>({});
  const [reading, setReading] = useState(hasTranscript && lines > 0 && !labelled);
  const [busy, setBusy] = useState(false);
  /** Runs the tutor took apart, by their first line. */
  const [opened, setOpened] = useState<Set<number>>(new Set());
  const [error, setError] = useState<string | null>(null);

  const read = useRef(false);
  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(draftKey(lessonId));
      // Device storage only exists after hydration, so this cannot be read
      // during render; restoring it here is a one-time sync from outside React.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      if (saved) setEdits(JSON.parse(saved) as Record<number, string>);
    } catch {
      // nothing saved, or nothing readable
    }
    if (read.current || !hasTranscript || lines === 0 || labelled) return;
    read.current = true;
    void api(`/api/lessons/${lessonId}/group/labels`, { method: "POST" }, "Could not read the lesson.").then(
      (result) => {
        setReading(false);
        if (!result.ok) setError(result.error);
        router.refresh();
      },
    );
    // one-shot on mount
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Trips to WeChat reload pages on a phone; corrections must survive them.
  useEffect(() => {
    try {
      window.localStorage.setItem(draftKey(lessonId), JSON.stringify(edits));
    } catch {
      // the corrections on screen still count
    }
  }, [edits, lessonId]);

  const whoOf = (i: number) => edits[i] ?? transcript[i]?.who ?? UNKNOWN;
  // Whether anything is left unassigned - a fact to mention, never a count to chase.
  const unsure = transcript.some((_, i) => whoOf(i) === UNKNOWN);

  // One person talking in a row is one thing to check, not one per sentence:
  // an hour of lessons is hundreds of lines, and nobody checks hundreds.
  const runs: { lines: number[] }[] = [];
  transcript.forEach((_, i) => {
    const last = runs[runs.length - 1];
    if (last && whoOf(last.lines[0]) === whoOf(i)) last.lines.push(i);
    else runs.push({ lines: [i] });
  });

  async function split() {
    setBusy(true);
    setError(null);
    const result = await api<{ lesson: Lesson }>(
      `/api/lessons/${lessonId}/group/split`,
      { method: "POST", json: { who: transcript.map((_, i) => whoOf(i)) } },
      "Could not make the lessons. Try again.",
    );
    if (!result.ok) {
      setError(result.error);
      setBusy(false);
      return;
    }
    try {
      window.localStorage.removeItem(draftKey(lessonId));
    } catch {
      // nothing to clean
    }
    router.refresh();
  }

  return (
    <div className="stack-lg">
      <header>
        <h1 className="t-display">Review learning observations</h1>
        <p className="t-body t-muted mt-2">
          {title} · what each child&apos;s own lesson is built from.
          {hasTranscript && lines > 0 && " Check the suggestions from the recording; leave what you are unsure of."}
        </p>
      </header>

      <section className="space-y-3" aria-label="About each child">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="t-subtitle">From your debrief</h2>
          <a href={`/lesson/${lessonId}/debrief`} className="btn btn-quiet btn-sm">
            Edit the debrief
          </a>
        </div>
        <ul className="v2-obs">
          {students.map((s) => {
            const note = notes[s.id]?.trim();
            return (
              <li key={s.id} className="card card-pad space-y-1">
                <p className="t-small font-semibold">{s.name}</p>
                {note ? (
                  <p className="t-small whitespace-pre-wrap">{note}</p>
                ) : (
                  <p className="t-small t-muted">
                    Nothing about {s.name} yet, so their summary will have
                    {hasTranscript && lines > 0 ? " only their part of the recording" : " little"} to go on. A few words in
                    the debrief make it theirs.
                  </p>
                )}
              </li>
            );
          })}
        </ul>
        <p className="t-caption t-muted">
          Each child sees only what is about them. What you said about the group, and your private note, stay here.
        </p>
      </section>

      {!hasTranscript && (
        <p className="note note-quiet">
          No transcript for this lesson: not every parent has consented to recording.
        </p>
      )}
      {hasTranscript && lines === 0 && (
        <p className="note note-quiet">No speech was transcribed in this lesson.</p>
      )}

      {reading ? (
        <p className="note note-quiet">Reading who said what…</p>
      ) : (
        lines > 0 && (
          <>
            <div>
              <h2 className="t-subtitle">From the lesson recording</h2>
              <p className="t-caption t-muted mt-1">
                Suggested from the names you used. Change whose a part is where it is wrong.
                {unsure && " Parts left as \u201cNot sure\u201d go to no child."}
              </p>
            </div>
            <ul className="card rows">
              {runs.map((run) => {
                const open = run.lines.length > 1 && !opened.has(run.lines[0]);
                const who = whoOf(run.lines[0]);
                const tutor = who === "tutor";
                // Taken apart: one line, one choice.
                const blocks = open || run.lines.length === 1 ? [run.lines] : run.lines.map((i) => [i]);
                return blocks.map((lineIds) => (
                  <li
                    key={lineIds[0]}
                    className={`p-3 ${who === UNKNOWN ? "bg-warn-soft" : ""} ${
                      tutor ? "flex items-start justify-between gap-3" : "space-y-2"
                    }`}
                  >
                    <p className={`min-w-0 t-small ${tutor ? "t-muted" : "font-medium"}`}>
                      {lineIds.map((i) => transcript[i].text).join(" ")}
                    </p>
                    <span className="flex shrink-0 flex-wrap items-center gap-2">
                      <label>
                        <span className="sr-only">Who said this</span>
                        <select
                          value={whoOf(lineIds[0])}
                          onChange={(e) =>
                            setEdits((prev) => ({
                              ...prev,
                              ...Object.fromEntries(lineIds.map((i) => [i, e.target.value])),
                            }))
                          }
                          disabled={busy}
                          className={`cursor-pointer rounded-[var(--radius)] border border-line-strong bg-surface px-2 t-small ${
                            tutor ? "min-h-8 t-muted" : "min-h-9 font-semibold"
                          }`}
                        >
                          <option value="tutor">You</option>
                          {students.map((s) => (
                            <option key={s.id} value={s.id}>
                              {s.name}
                            </option>
                          ))}
                          <option value={UNKNOWN}>Not sure</option>
                        </select>
                      </label>
                      {open && !tutor && (
                        <button
                          type="button"
                          onClick={() =>
                            setOpened((prev) => new Set(prev).add(run.lines[0]))
                          }
                          className="t-caption t-muted underline"
                        >
                          More than one person?
                        </button>
                      )}
                    </span>
                  </li>
                ));
              })}
            </ul>
          </>
        )
      )}

      {error && <p className="note note-warn">{error}</p>}

      <div className="space-y-2">
        <button
          onClick={() => void split()}
          disabled={busy || reading}
          className="btn btn-primary btn-lg btn-block"
        >
          {busy ? "Finishing…" : "Confirm & finish"}
        </button>
        <p className="hint">
          This makes each child&rsquo;s own lesson. Their homework then goes out as usual; parent messages wait
          for you to check and send them.
        </p>
      </div>
    </div>
  );
}
