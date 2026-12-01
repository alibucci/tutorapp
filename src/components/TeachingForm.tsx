"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { api } from "@/lib/api";
import { TEACHING_LABELS, TEACHING_MAX, WORKLOADS, readTeaching, type TeachingText } from "@/lib/teaching";
import type { HomeworkWorkload, TeachingPrefs } from "@/lib/types";

/** Every box a string, the workload "" when not set. */
type Draft = Record<TeachingText, string> & { workload: HomeworkWorkload | "" };

function draftOf(saved: TeachingPrefs | undefined): Draft {
  return {
    approach: saved?.approach ?? "",
    structure: saved?.structure ?? "",
    activities: saved?.activities ?? "",
    visuals: saved?.visuals ?? "",
    explanationLanguage: saved?.explanationLanguage ?? "",
    workload: saved?.workload ?? "",
    instructions: saved?.instructions ?? "",
  };
}

const EXAMPLES: Record<TeachingText, string> = {
  approach: "e.g. Communicative: lots of talking; correct gently by saying it back the right way",
  structure: "e.g. Start with a song, new words before the game, end with a quick quiz",
  activities: "e.g. Role-play and movement games; few worksheets",
  visuals: "e.g. Simple, bright drawings; one big picture per slide",
  explanationLanguage: "e.g. Russian",
  instructions: "e.g. British spelling",
};

const HINTS: Partial<Record<TeachingText, string>> = {
  explanationLanguage: "Only your notes on the slides. What the learners see stays in English.",
};

/**
 * How the tutor usually teaches, set once so they do not type it at every
 * build. The same form changes it for one learner ("learner"), where an empty
 * box means the tutor's own default applies. A wish typed at a build is for
 * that build only and never lands here.
 */
export function TeachingForm({
  scope,
  endpoint,
  saved,
  defaults,
}: {
  scope: "tutor" | "learner";
  endpoint: string;
  saved?: TeachingPrefs;
  /** The tutor's own defaults, shown in the learner's empty boxes. */
  defaults?: TeachingPrefs;
}) {
  const router = useRouter();
  const [draft, setDraft] = useState(() => draftOf(saved));
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ warn: boolean; text: string } | null>(null);
  const set = (patch: Partial<Draft>) => setDraft((d) => ({ ...d, ...patch }));

  // Compared as they would be stored, so a stray space is not a change.
  const stored = (t: unknown) => JSON.stringify(readTeaching(t) ?? {});
  const changed = stored(draft) !== stored(saved ?? {});
  const learner = scope === "learner";

  async function save() {
    setBusy(true);
    setNote(null);
    const result = await api(endpoint, { method: "PUT", json: { teaching: draft } });
    setBusy(false);
    if (!result.ok) {
      setNote({ warn: true, text: result.error });
      return;
    }
    setNote({ warn: false, text: "Saved. New lesson plans and homework follow this; what was already made stays as it is." });
    router.refresh();
  }

  async function clear() {
    setBusy(true);
    setNote(null);
    const result = await api(endpoint, { method: "DELETE" });
    setBusy(false);
    if (!result.ok) {
      setNote({ warn: true, text: result.error });
      return;
    }
    setDraft(draftOf(undefined));
    setNote({ warn: false, text: learner ? "Cleared. Your own defaults apply again." : "Cleared. Lessons and homework are made the usual way." });
    router.refresh();
  }

  const placeholder = (key: TeachingText) =>
    learner && defaults?.[key] ? `Your default: ${defaults[key]}` : EXAMPLES[key];

  const box = (key: TeachingText, rows = 1) => (
    <label key={key} className="block">
      <span className="label">{TEACHING_LABELS[key]}</span>
      {rows > 1 ? (
        <textarea
          value={draft[key]}
          onChange={(e) => set({ [key]: e.target.value })}
          maxLength={TEACHING_MAX[key]}
          rows={rows}
          placeholder={placeholder(key)}
          className="field"
        />
      ) : (
        <input
          value={draft[key]}
          onChange={(e) => set({ [key]: e.target.value })}
          maxLength={TEACHING_MAX[key]}
          placeholder={placeholder(key)}
          className="field"
        />
      )}
      {HINTS[key] && <span className="hint">{HINTS[key]}</span>}
    </label>
  );

  const defaultWorkload = WORKLOADS.find((w) => w.id === defaults?.workload)?.label;

  return (
    <div className="space-y-4">
      <p className="t-small t-muted">
        {learner
          ? "Change any of your teaching defaults for this learner only. An empty box keeps your default."
          : "How you usually teach. Lesson plans and homework follow it, so you do not type it each time. Every box is optional; leave what you do not need empty."}{" "}
        A wish you type when you rebuild a lesson is for that lesson only and does not change these. The learning
        programme - above all topics to avoid - always comes first.
      </p>

      {box("approach", 2)}
      {box("structure", 2)}
      {box("activities")}
      {box("visuals")}
      {box("explanationLanguage")}
      <label className="block">
        <span className="label">Homework size</span>
        <select
          value={draft.workload}
          onChange={(e) => set({ workload: e.target.value as HomeworkWorkload | "" })}
          className="field"
        >
          <option value="">{learner ? `Your default${defaultWorkload ? ` (${defaultWorkload})` : ""}` : "Not set"}</option>
          {WORKLOADS.map((w) => (
            <option key={w.id} value={w.id}>
              {w.label}
            </option>
          ))}
        </select>
        <span className="hint">A learner who needs short tasks always gets them.</span>
      </label>
      {box("instructions", 2)}

      {note && <p className={`note ${note.warn ? "note-warn" : "note-quiet"}`}>{note.text}</p>}

      <div className="flex flex-wrap gap-2">
        <button onClick={() => void save()} disabled={busy || !changed} className="btn btn-primary">
          {busy ? "Saving…" : "Save"}
        </button>
        {saved && (
          <button onClick={() => void clear()} disabled={busy} className="btn btn-quiet">
            {learner ? "Use my defaults" : "Clear all"}
          </button>
        )}
      </div>
    </div>
  );
}
