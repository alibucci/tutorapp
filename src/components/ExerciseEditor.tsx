"use client";

import { useState } from "react";
import { api } from "@/lib/api";
import type { EnglishKind, Exercise } from "@/lib/types";

/**
 * Change one game's words and answers by hand (F11-T04). The server checks
 * it again (exerciseEdit.ts) and refuses once the child has started.
 */

type Field =
  | { key: string; label: string; type: "text"; long?: boolean; hint?: string }
  | { key: string; label: string; type: "words"; hint?: string }
  | { key: string; label: string; type: "bool" }
  | { key: "options"; label: string; type: "options"; answerKey: "answer" };

const FIELDS: Record<EnglishKind, Field[]> = {
  choose: [
    { key: "sentence", label: "Sentence", type: "text", hint: "Write the gap as ___" },
    { key: "options", label: "Options - tick the right one", type: "options", answerKey: "answer" },
    { key: "why", label: "Shown after the tap", type: "text", long: true },
  ],
  words: [
    { key: "meaning", label: "Meaning", type: "text" },
    { key: "options", label: "Options - tick the right one", type: "options", answerKey: "answer" },
    { key: "why", label: "Shown after the tap", type: "text", long: true },
  ],
  build: [
    { key: "answer", label: "The sentence, in the right order", type: "words", hint: "The game shuffles the words" },
    { key: "why", label: "Shown after", type: "text", long: true },
  ],
  catch: [
    { key: "word", label: "Word", type: "text" },
    { key: "keep", label: "Keep it", type: "bool" },
  ],
  repeat: [
    { key: "sentence", label: "Sentence to say back", type: "text" },
    { key: "tip", label: "Tip", type: "text" },
  ],
  dialogue: [
    { key: "them", label: "They say", type: "text" },
    { key: "you", label: "The child says", type: "text" },
  ],
  speak: [
    { key: "question", label: "Question", type: "text" },
    { key: "example", label: "A good answer could be", type: "text", long: true },
  ],
};

type Round = Record<string, unknown>;

export function ExerciseEditor({
  lessonId,
  index,
  exercise,
  onDone,
}: {
  lessonId: string;
  index: number;
  exercise: Exercise & { kind: EnglishKind };
  onDone: (saved: boolean) => void;
}) {
  const [title, setTitle] = useState(exercise.title);
  const [rule, setRule] = useState(exercise.kind === "catch" ? exercise.rule : "");
  const [setting, setSetting] = useState(exercise.kind === "dialogue" ? exercise.setting : "");
  const [rounds, setRounds] = useState<Round[]>(() => (exercise.rounds as Round[]).map((r) => ({ ...r })));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [wish, setWish] = useState("");
  const [asking, setAsking] = useState(false);
  const [fromAi, setFromAi] = useState(false);
  const fields = FIELDS[exercise.kind];

  // The AI's version fills the form; nothing is kept until "Save the game".
  async function ask() {
    setAsking(true);
    setError(null);
    const result = await api<{ title: string; rule?: string; setting?: string; rounds: Round[] }>(
      `/api/lessons/${lessonId}/homework/exercises/ask`,
      { method: "POST", json: { index, instruction: wish } },
      "The AI could not change it just now. Try again.",
    );
    setAsking(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    const draft = result.data;
    setTitle(draft.title);
    if (draft.rule) setRule(draft.rule);
    if (draft.setting) setSetting(draft.setting);
    setRounds(draft.rounds.map((r) => ({ ...r })));
    setFromAi(true);
  }

  const set = (i: number, key: string, value: unknown) =>
    setRounds((all) => all.map((r, j) => (j === i ? { ...r, [key]: value } : r)));

  async function save() {
    setBusy(true);
    setError(null);
    const result = await api(
      `/api/lessons/${lessonId}/homework/exercises`,
      {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          index,
          title,
          ...(exercise.kind === "catch" && { rule }),
          ...(exercise.kind === "dialogue" && { setting }),
          // A sentence typed as text goes back as its words.
          rounds: rounds.map((r) =>
            typeof r.answer === "string" ? { ...r, answer: r.answer.split(/\s+/).filter(Boolean) } : r,
          ),
        }),
      },
      "Could not save it. Try again.",
    );
    setBusy(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    onDone(true);
  }

  return (
    <div className="mt-3 space-y-3 border-t border-line pt-3">
      <div className="space-y-2 rounded-[var(--radius)] bg-sunken p-3">
        <label className="block">
          <span className="label">Or ask the AI to change it</span>
          <input
            value={wish}
            onChange={(e) => setWish(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && wish.trim().length >= 3 && !asking) {
                e.preventDefault();
                void ask();
              }
            }}
            placeholder="e.g. Make it about football. Easier words. Only go/went and eat/ate."
            className="field"
            maxLength={300}
            disabled={asking || busy}
          />
        </label>
        <button
          type="button"
          className="btn btn-soft btn-sm"
          disabled={asking || busy || wish.trim().length < 3}
          onClick={() => void ask()}
        >
          {asking ? "Changing it…" : "Change it"}
        </button>
        {fromAi && (
          <p className="hint">
            The AI&apos;s version is in the fields below. Read it through: nothing is kept
            until you save, and Cancel leaves the game as it was.
          </p>
        )}
      </div>
      <label className="block">
        <span className="label">Title</span>
        <input value={title} onChange={(e) => setTitle(e.target.value)} className="field" maxLength={120} />
      </label>
      {exercise.kind === "catch" && (
        <label className="block">
          <span className="label">What the child catches</span>
          <input value={rule} onChange={(e) => setRule(e.target.value)} className="field" maxLength={160} />
        </label>
      )}
      {exercise.kind === "dialogue" && (
        <label className="block">
          <span className="label">Where it happens, and who they talk to</span>
          <input value={setting} onChange={(e) => setSetting(e.target.value)} className="field" maxLength={160} />
        </label>
      )}

      <ol className="space-y-3">
        {rounds.map((round, i) => (
          <li key={i} className="space-y-2 rounded-[var(--radius)] border border-line p-3">
            <div className="flex items-center justify-between gap-2">
              <span className="t-caption t-muted">Round {i + 1}</span>
              {rounds.length > 1 && (
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => setRounds((all) => all.filter((_, j) => j !== i))}
                >
                  Remove
                </button>
              )}
            </div>
            {fields.map((field) => (
              <RoundField key={field.key} field={field} round={round} onChange={(k, v) => set(i, k, v)} />
            ))}
          </li>
        ))}
      </ol>

      <p className="hint">
        The game stays the same kind and keeps practising the same skills. Only
        what it says changes.
      </p>
      {error && <p className="note note-warn">{error}</p>}
      <div className="flex flex-wrap gap-2">
        <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void save()}>
          {busy ? "Saving..." : "Save the game"}
        </button>
        <button type="button" className="btn btn-quiet" disabled={busy} onClick={() => onDone(false)}>
          Cancel
        </button>
      </div>
    </div>
  );
}

function RoundField({
  field,
  round,
  onChange,
}: {
  field: Field;
  round: Round;
  onChange: (key: string, value: unknown) => void;
}) {
  if (field.type === "bool") {
    return (
      <label className="flex items-center gap-2 t-small">
        <input
          type="checkbox"
          checked={Boolean(round[field.key])}
          onChange={(e) => onChange(field.key, e.target.checked)}
        />
        {field.label}
      </label>
    );
  }
  if (field.type === "options") {
    const options = (round.options as string[]) ?? [];
    const answer = round[field.answerKey] as number;
    return (
      <fieldset className="space-y-1">
        <legend className="label">{field.label}</legend>
        {options.map((option, j) => (
          <span key={j} className="flex items-center gap-2">
            <input
              type="radio"
              aria-label={`Option ${j + 1} is right`}
              checked={answer === j}
              onChange={() => onChange(field.answerKey, j)}
            />
            <input
              value={option}
              onChange={(e) =>
                onChange(
                  "options",
                  options.map((o, k) => (k === j ? e.target.value : o)),
                )
              }
              aria-label={`Option ${j + 1}`}
              className="field"
              maxLength={40}
            />
          </span>
        ))}
      </fieldset>
    );
  }
  if (field.type === "words") {
    // Kept as typed while editing, so a space can be typed; split on save.
    const raw = round[field.key];
    const value = Array.isArray(raw) ? raw.join(" ") : ((raw as string) ?? "");
    return (
      <label className="block">
        <span className="label">{field.label}</span>
        <input
          value={value}
          onChange={(e) => onChange(field.key, e.target.value)}
          className="field"
        />
        {field.hint && <span className="hint">{field.hint}</span>}
      </label>
    );
  }
  const value = (round[field.key] as string) ?? "";
  return (
    <label className="block">
      <span className="label">{field.label}</span>
      {field.long ? (
        <textarea value={value} onChange={(e) => onChange(field.key, e.target.value)} rows={2} className="field" />
      ) : (
        <input value={value} onChange={(e) => onChange(field.key, e.target.value)} className="field" />
      )}
      {field.hint && <span className="hint">{field.hint}</span>}
    </label>
  );
}
