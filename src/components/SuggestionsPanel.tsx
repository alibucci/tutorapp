"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { api } from "@/lib/api";
import { LEVELS } from "@/lib/profile";
import { SUGGESTION_LABEL, SUGGESTION_TARGET, type SuggestionView } from "@/lib/suggestions";

type Lessons = Record<string, string>;

const DATE = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short" });

/** A level id as the tutor reads it; any other value as it is. */
const shown = (kind: string, value: string) => (kind === "level" ? (LEVELS.find((l) => l.id === value)?.label ?? value) : value);

/**
 * Suggestions on the student page: possible changes to the profile the app
 * noticed, each with why and what it rests on. Optional - nothing waits for
 * them - and nothing changes until the tutor accepts one, as it is or edited.
 * Dismissed ones stay one tap away, to bring back.
 */
export function SuggestionsPanel({
  studentId,
  pending,
  dismissed,
  accepted,
  lessons,
}: {
  studentId: string;
  pending: SuggestionView[];
  dismissed: SuggestionView[];
  accepted: number;
  /** Lesson titles by id, to say where a suggestion came from. */
  lessons: Lessons;
}) {
  if (!pending.length && !dismissed.length && !accepted) return null;
  return (
    <section className="space-y-3">
      <h3 className="t-subtitle">Suggested by the app</h3>
      <p className="t-small t-muted">
        Interpretations of what the lessons hint at, not facts. Nothing changes until you accept one, and nothing waits for you; dismiss
        one to reject it.
      </p>
      {pending.length ? (
        <ul className="card rows">
          {pending.map((s) => (
            <li key={s.id} className="px-4 py-3.5">
              <Item studentId={studentId} s={s} lessons={lessons} />
            </li>
          ))}
        </ul>
      ) : (
        <p className="empty">Nothing new to look at.</p>
      )}
      {dismissed.length > 0 && (
        <details className="card group">
          <summary className="flex cursor-pointer items-center justify-between gap-4 p-4 t-small font-semibold">
            Dismissed
            <span className="t-small t-muted font-normal group-open:hidden">{dismissed.length}</span>
          </summary>
          <ul className="rows border-t border-line">
            {dismissed.map((s) => (
              <li key={s.id} className="px-4 py-3">
                <Item studentId={studentId} s={s} lessons={lessons} />
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}

function Item({ studentId, s, lessons }: { studentId: string; s: SuggestionView; lessons: Lessons }) {
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(s.proposed);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function send(action: "accept" | "dismiss" | "reopen", edited?: string) {
    setBusy(true);
    setError(null);
    const r = await api(`/api/students/${studentId}/suggestions`, {
      method: "POST",
      json: { suggestionId: s.id, action, ...(edited !== undefined && { value: edited }) },
    });
    setBusy(false);
    if (!r.ok) return setError(r.error);
    setEditing(false);
    router.refresh();
  }

  const from = s.evidence.at(-1);
  const where = from?.lessonId && lessons[from.lessonId];
  const pending = s.state === "pending";
  return (
    <div className="stack-sm">
      <div>
        <span className="block t-caption t-muted">
          {SUGGESTION_LABEL[s.kind]} · {SUGGESTION_TARGET[s.kind]}
        </span>
        <span className="block font-semibold">{shown(s.kind, s.proposed)}</span>
        <span className="block t-small t-muted">
          {s.reason}
          {where ? ` · ${where}, ${DATE.format(new Date(from!.at))}` : ""}
          {s.reraisedAt ? " · raised again on newer evidence" : ""}
        </span>
        {from?.quote && s.kind !== "level" && <span className="block t-caption mt-1">“{from.quote}”</span>}
        {s.kind === "level" && s.evidence.length > 0 && (
          <span className="block t-caption mt-1">{s.evidence.map((e) => e.quote).filter(Boolean).join(" · ")}</span>
        )}
        {s.stale && <span className="tag tag-warn mt-1">{s.stale}</span>}
        {s.already && <span className="tag tag-quiet mt-1">Already on the profile</span>}
      </div>

      {editing && (
        <div className="flex flex-wrap items-center gap-2">
          {s.kind === "level" ? (
            <select className="field" value={value} onChange={(e) => setValue(e.target.value)} aria-label="Level">
              {LEVELS.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.label}
                </option>
              ))}
            </select>
          ) : (
            <input className="field" value={value} maxLength={80} onChange={(e) => setValue(e.target.value)} aria-label="What to put on the profile" />
          )}
          <button className="btn btn-primary btn-sm" disabled={busy || !value.trim()} onClick={() => void send("accept", value)}>
            {busy ? "Saving…" : "Accept this"}
          </button>
          <button className="btn btn-quiet btn-sm" disabled={busy} onClick={() => setEditing(false)}>
            Cancel
          </button>
        </div>
      )}

      {!editing && (
        <div className="flex flex-wrap gap-2">
          {pending && !s.stale && (
            <>
              <button className="btn btn-primary btn-sm" disabled={busy} onClick={() => void send("accept")}>
                Accept
              </button>
              <button className="btn btn-quiet btn-sm" disabled={busy} onClick={() => setEditing(true)}>
                Edit
              </button>
            </>
          )}
          {pending && (
            <button className="btn btn-quiet btn-sm" disabled={busy} onClick={() => void send("dismiss")}>
              Dismiss
            </button>
          )}
          {s.state === "dismissed" && (
            <button className="btn btn-quiet btn-sm" disabled={busy} onClick={() => void send("reopen")}>
              Bring back
            </button>
          )}
        </div>
      )}
      {error && <p className="note note-warn">{error}</p>}
    </div>
  );
}
