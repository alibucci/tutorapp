"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { api } from "@/lib/api";
import { DIFFICULTIES, LEARNING_MAX, PARENT_WISH_MAX, cleanLearning, readParentWish } from "@/lib/profile";
import type { LearningDifficulty, LearningPrefs } from "@/lib/types";

/** The programme as the form holds it: every box a string, the switch a tick. */
type Draft = Required<Omit<LearningPrefs, "difficulty" | "approval">> & {
  difficulty: LearningDifficulty;
  approval: boolean;
};

function draftOf(learning: LearningPrefs | undefined): Draft {
  return {
    objectives: learning?.objectives ?? "",
    curriculum: learning?.curriculum ?? "",
    include: learning?.include ?? "",
    avoid: learning?.avoid ?? "",
    requirements: learning?.requirements ?? "",
    preferences: learning?.preferences ?? "",
    instructions: learning?.instructions ?? "",
    workload: learning?.workload ?? "",
    difficulty: learning?.difficulty ?? "level",
    approval: Boolean(learning?.approval),
  };
}

/**
 * What the family wants taught, set once. Every lesson plan, slide and
 * homework made from now on reads it, so the tutor does not type the parents'
 * wishes again each time. Separate from the game theme on purpose: the theme
 * is how homework looks, this is what it teaches. Saved on its own, so the
 * "About" form above and this one never overwrite each other.
 *
 * Two groups, as the models read them (PROGRAMME in profile.ts): what must
 * hold, and what is worked in where it fits. The parents' requirement is
 * kept on the profile but edited here, with the other mandatory lines.
 */
export function LearningPanel({
  studentId,
  learning,
  parentWish,
  adult,
}: {
  studentId: string;
  learning?: LearningPrefs;
  parentWish?: string;
  /** No parent to ask: the parents' box is left out. */
  adult: boolean;
}) {
  const router = useRouter();
  const [draft, setDraft] = useState(() => draftOf(learning));
  const [wish, setWish] = useState(parentWish ?? "");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ warn: boolean; text: string } | null>(null);
  const set = (patch: Partial<Draft>) => setDraft((d) => ({ ...d, ...patch }));

  // Compared as they would be stored, so a stray space is not a change.
  const wishChanged = !adult && readParentWish(wish) !== readParentWish(parentWish ?? "");
  const changed =
    wishChanged || JSON.stringify(cleanLearning(draft) ?? {}) !== JSON.stringify(cleanLearning(learning) ?? {});

  async function save() {
    setBusy(true);
    setNote(null);
    const result = await api(`/api/students/${studentId}`, {
      method: "PATCH",
      json: { learning: draft, ...(wishChanged && { parentWish: wish }) },
    });
    setBusy(false);
    if (!result.ok) {
      setNote({ warn: true, text: result.error });
      return;
    }
    setNote({ warn: false, text: "Saved. New lessons and homework follow this; what was already sent stays as it is." });
    router.refresh();
  }

  const box = (
    key: keyof typeof LEARNING_MAX,
    label: string,
    placeholder: string,
    hint?: string,
    rows = 1,
  ) => (
    <label className="block">
      <span className="label">{label}</span>
      {rows > 1 ? (
        <textarea
          value={draft[key]}
          onChange={(e) => set({ [key]: e.target.value })}
          maxLength={LEARNING_MAX[key]}
          rows={rows}
          placeholder={placeholder}
          className="field"
        />
      ) : (
        <input
          value={draft[key]}
          onChange={(e) => set({ [key]: e.target.value })}
          maxLength={LEARNING_MAX[key]}
          placeholder={placeholder}
          className="field"
        />
      )}
      {hint && <span className="hint">{hint}</span>}
    </label>
  );

  return (
    <section className="card space-y-4 p-4">
      <div>
        <h2 className="font-semibold">Learning programme</h2>
        <p className="t-small t-muted mt-1">
          What the family wants taught. Lesson plans and homework follow it, so
          you do not repeat it each time. Leave any box empty.
        </p>
      </div>

      <div className="space-y-4">
        <div>
          <h3 className="font-semibold">Must be followed</h3>
          <p className="hint mt-1">Every lesson and homework keeps to these. Where two clash, the higher one wins.</p>
        </div>
        {box("avoid", "Topics to avoid", "e.g. scary stories, Halloween", "Never used, in lessons or homework.")}
        {box(
          "requirements",
          "Content requirements",
          "e.g. Homework uses only what was covered in lessons; earlier Bible stories may be revised.",
          undefined,
          2,
        )}
        {box(
          "curriculum",
          "Curriculum",
          "e.g. Bible stories, or the school's Year 4 book",
          "What the content is about. The game theme only changes the look, never this.",
        )}
        {!adult && (
          <label className="block">
            <span className="label">What the parents require</span>
            <input
              value={wish}
              onChange={(e) => setWish(e.target.value)}
              maxLength={PARENT_WISH_MAX}
              placeholder="e.g. Wants more speaking"
              className="field"
            />
            <span className="hint">
              Only what you have agreed with them. The message to the parent
              mentions it when a lesson shows a step towards it. Nobody in the
              family sees it here.
            </span>
          </label>
        )}
      </div>

      <div className="space-y-4 border-t border-line pt-4">
        <div>
          <h3 className="font-semibold">Aims and preferences</h3>
          <p className="hint mt-1">Worked in where they fit, never in place of what must be followed.</p>
        </div>
        {box("objectives", "Objectives", "e.g. Conversational English, vocabulary, grammar and sentence building", undefined, 2)}
        {box(
          "instructions",
          "Your instructions for this student",
          "e.g. Start every lesson with a short chat about their week.",
          "How you want their lessons and homework made, every time.",
          2,
        )}
        <div className="grid gap-4 sm:grid-cols-2">
          {box("include", "Topics to include", "e.g. animals, cooking")}
          {box("preferences", "How they like to learn", "e.g. Pictures help; likes speaking more than writing")}
        </div>
        {box("workload", "Workload agreed", "e.g. About 10 minutes of homework, no more", "What the homework is sized to.")}

        <label className="block">
          <span className="label">Difficulty</span>
          <select
            value={draft.difficulty}
            onChange={(e) => set({ difficulty: e.target.value as LearningDifficulty })}
            className="field"
          >
            {DIFFICULTIES.map((d) => (
              <option key={d.id} value={d.id}>
                {d.label}
              </option>
            ))}
          </select>
          <span className="hint">One step at most, from the level set above.</span>
        </label>
      </div>

      <label className="flex items-start gap-3 border-t border-line pt-4">
        <input
          type="checkbox"
          checked={draft.approval}
          onChange={(e) => set({ approval: e.target.checked })}
          className="mt-1 h-5 w-5 shrink-0"
        />
        <span>
          <span className="block font-medium">I approve practice first</span>
          <span className="hint">Practice the app makes by itself waits for your OK before the family gets it.</span>
        </span>
      </label>

      {note && <p className={`note ${note.warn ? "note-warn" : "note-quiet"}`}>{note.text}</p>}

      <button onClick={() => void save()} disabled={busy || !changed} className="btn btn-primary">
        {busy ? "Saving…" : "Save"}
      </button>
    </section>
  );
}
