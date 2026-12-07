"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { api } from "@/lib/api";
import { LEVELS } from "@/lib/profile";
import { SUGGESTION_LABEL, SUGGESTION_TARGET } from "@/lib/suggestions";
import { RANKING_RULE, type RankedSuggestion } from "@/lib/suggestionRanking";

const DATE = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short" });

/** Step kinds, labelled for the card. "intro" is never ranked (it has its own button). */
const STEP_LABEL: Record<"lesson" | "review" | "practice", string> = {
  lesson: "Lesson waiting",
  review: "Smart Review waiting",
  practice: "Worth going over",
};

/**
 * The ranked suggestions on the student Overview (F14-T03), in the order
 * suggestionRanking.ts worked out. Each says why it is there, where it came
 * from and what is not known; none shows a score.
 *
 * Accept never changes anything by itself: for a profile change it calls the
 * same suggestions API the Profile tab uses, and for a next step it opens the
 * lesson or the topic. Edit changes the text the profile would get; dismiss
 * keeps the tutor's reason and takes the suggestion off this list.
 */
export function RankedSuggestionList({
  studentId,
  items,
  lessons,
}: {
  studentId: string;
  items: RankedSuggestion[];
  /** Lesson titles by id, to say which lesson a suggestion came from. */
  lessons: Record<string, string>;
}) {
  if (!items.length) return null;
  return (
    <div className="stack-sm">
      <p className="t-caption t-muted">{RANKING_RULE}</p>
      <ul className="stack-sm">
        {items.map((item) => (
          <li key={item.id}>
            <Row studentId={studentId} item={item} lessons={lessons} />
          </li>
        ))}
      </ul>
    </div>
  );
}

function Row({ studentId, item, lessons }: { studentId: string; item: RankedSuggestion; lessons: Record<string, string> }) {
  const router = useRouter();
  const s = item.suggestion;
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(s?.proposed ?? "");
  const [dismissing, setDismissing] = useState(false);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function send(action: "accept" | "dismiss", extra: Record<string, unknown> = {}) {
    if (!s) return;
    setBusy(true);
    setError(null);
    const r = await api(`/api/students/${studentId}/suggestions`, {
      method: "POST",
      json: { suggestionId: s.id, action, ...extra },
    });
    setBusy(false);
    if (!r.ok) return setError(r.error);
    setEditing(false);
    setDismissing(false);
    router.refresh();
  }

  const from = item.evidence.at(-1);
  const where = from?.lessonId ? lessons[from.lessonId] : undefined;
  const label = s
    ? `${SUGGESTION_LABEL[s.kind]} · ${SUGGESTION_TARGET[s.kind]}`
    : STEP_LABEL[(item.step?.kind ?? "lesson") as "lesson" | "review" | "practice"];

  return (
    <div className="stack-sm">
      <div>
        <span className="block t-caption t-muted">
          {label} · {item.timing}
        </span>
        <span className="block font-semibold">{item.text}</span>
        <span className="block t-small t-muted">{item.why}</span>
        <span className="block t-caption t-muted">
          Source: {item.source}
          {where ? ` · ${where}${from?.at ? `, ${DATE.format(new Date(from.at))}` : ""}` : ""}
        </span>
        <span className="block t-caption t-muted">Not certain: {item.uncertainty}</span>
      </div>

      {editing && s && (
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
            <input
              className="field"
              value={value}
              maxLength={80}
              onChange={(e) => setValue(e.target.value)}
              aria-label="What to put on the profile"
            />
          )}
          <button className="btn btn-primary btn-sm" disabled={busy || !value.trim()} onClick={() => void send("accept", { value })}>
            {busy ? "Saving…" : "Accept this"}
          </button>
          <button className="btn btn-quiet btn-sm" disabled={busy} onClick={() => setEditing(false)}>
            Cancel
          </button>
        </div>
      )}

      {dismissing && s && (
        <div className="stack-sm">
          <label className="t-caption t-muted" htmlFor={`dismiss-${s.id}`}>
            Why not? Kept with the dismissal, so the same evidence does not raise it again.
          </label>
          <input
            id={`dismiss-${s.id}`}
            className="field"
            value={note}
            maxLength={160}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Optional: not true, too soon, already covered"
          />
          <div className="flex flex-wrap gap-2">
            <button
              className="btn btn-primary btn-sm"
              disabled={busy}
              onClick={() => void send("dismiss", note.trim() ? { reason: note.trim() } : {})}
            >
              {busy ? "Saving…" : "Dismiss"}
            </button>
            <button className="btn btn-quiet btn-sm" disabled={busy} onClick={() => setDismissing(false)}>
              Cancel
            </button>
          </div>
        </div>
      )}

      {!editing && !dismissing && (
        <div className="flex flex-wrap items-center gap-2">
          {s ? (
            <>
              <button className="btn btn-primary btn-sm" disabled={busy} onClick={() => void send("accept")}>
                Accept
              </button>
              <button className="btn btn-quiet btn-sm" disabled={busy} onClick={() => setEditing(true)}>
                Edit
              </button>
              <button className="btn btn-quiet btn-sm" disabled={busy} onClick={() => setDismissing(true)}>
                Dismiss
              </button>
            </>
          ) : (
            <Link href={item.href} className="btn btn-primary btn-sm">
              Open
            </Link>
          )}
          {item.copilotHref && (
            <Link href={item.copilotHref} className="btn btn-quiet btn-sm">
              Ask the copilot
            </Link>
          )}
        </div>
      )}
      {error && <p className="note note-warn">{error}</p>}
    </div>
  );
}
