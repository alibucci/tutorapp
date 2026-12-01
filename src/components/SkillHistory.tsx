"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { api } from "@/lib/api";
import type { SkillMemory } from "@/lib/learningMemory";
import { SKILL_STATUS_LABEL, type SkillStatus } from "@/lib/types";

const DATE = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short" });
const day = (iso: string) => DATE.format(new Date(iso));

const SOURCE_WORD: Record<SkillMemory["changes"][number]["source"], string> = {
  automatic: "recorded by itself",
  tutor_edit: "your edit",
  accepted_suggestion: "suggestion you accepted",
  correction: "your correction",
  undo: "undone",
};

const TYPE_WORD = { knowledge_gap: "keeps coming back", slip: "slip", technical: "technical", unclear: "" } as const;

/**
 * Under one skill on the student page: where its state comes from, and the
 * tutor's ways to put it right. Each correction keeps the original results;
 * the server decides (memoryPolicy.ts), this only asks.
 */
export function SkillHistory({
  studentId,
  view,
  editable,
  open = false,
}: {
  studentId: string;
  view: SkillMemory;
  editable: boolean;
  /** Start open: the tutor followed a link to this skill's reasons. */
  open?: boolean;
}) {
  const router = useRouter();
  const [shown, setShown] = useState(open);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [status, setStatus] = useState<SkillStatus>(view.interpretation.status);
  const [note, setNote] = useState(view.recommendation.note);
  const [why, setWhy] = useState("");
  const [removing, setRemoving] = useState<number | null>(null);
  const [removeWhy, setRemoveWhy] = useState("");

  async function send(json: Record<string, unknown>): Promise<boolean> {
    setBusy(true);
    setError(null);
    const r = await api(`/api/students/${studentId}/skills/correct`, { method: "POST", json: { skillId: view.id, ...json } });
    setBusy(false);
    if (!r.ok) {
      setError(r.error);
      return false;
    }
    router.refresh();
    return true;
  }

  async function saveStatus() {
    const ok = await send({ action: "status", status, note: note.trim() || undefined, reason: why.trim() || undefined });
    if (ok) setEditing(false);
  }

  async function remove(i: number) {
    const ok = await send({ action: "remove", evidence: view.evidence[i].ref, reason: removeWhy.trim() });
    if (ok) {
      setRemoving(null);
      setRemoveWhy("");
    }
  }

  const a = view.interpretation;
  return (
    <details className="mt-2" open={shown} onToggle={(e) => setShown(e.currentTarget.open)}>
      <summary className="t-caption t-muted cursor-pointer">Where this comes from</summary>
      <div className="stack-sm mt-2 rounded-[var(--radius)] bg-sunken px-3 py-3 t-small">
        <p>
          <span className="t-muted">Why: </span>
          {a.why}
          <span className="t-caption t-muted"> · rules v{a.rulesVersion} · your status: {SKILL_STATUS_LABEL[a.status]}</span>
        </p>

        <div>
          <p className="t-eyebrow">What happened</p>
          {view.evidence.length === 0 && <p className="t-muted">Nothing recorded yet.</p>}
          <ul className="stack-sm mt-1">
            {view.evidence.map((e, i) => (
              <li key={`${e.source}${e.at}${e.ref.kind ?? ""}`}>
                <span className="t-muted">{day(e.at)} · {e.label}{e.shared ? " (same game as another topic)" : ""}: </span>
                {e.result}
                {e.note && <span className="block t-caption t-muted italic">{e.note}</span>}
                {/* The tutor's own correction is changed by correcting again, not taken out. */}
                {editable && e.source !== "tutor" && removing !== i && (
                  <button className="btn btn-ghost btn-sm ml-1" disabled={busy} onClick={() => setRemoving(i)}>
                    Shouldn&rsquo;t count
                  </button>
                )}
                {editable && removing === i && (
                  <span className="mt-1 flex flex-wrap items-center gap-2">
                    <input
                      className="field w-auto flex-1"
                      placeholder="Why (kept with it): e.g. a sibling played"
                      value={removeWhy}
                      maxLength={300}
                      onChange={(ev) => setRemoveWhy(ev.target.value)}
                    />
                    <button className="btn btn-quiet btn-sm" disabled={busy || removeWhy.trim().length < 3} onClick={() => void remove(i)}>
                      Take it out
                    </button>
                    <button className="btn btn-ghost btn-sm" disabled={busy} onClick={() => setRemoving(null)}>
                      Cancel
                    </button>
                  </span>
                )}
              </li>
            ))}
          </ul>
        </div>

        {view.mistakes.length > 0 && (
          <div>
            <p className="t-eyebrow">Mistakes</p>
            <ul className="stack-sm mt-1">
              {view.mistakes.slice(0, 6).map((m) => (
                <li key={`${m.at}${m.asked}${m.answered}`}>
                  <span className="t-muted">{day(m.at)}: </span>“{m.answered}”{m.correct ? ` → ${m.correct}` : ""}
                  {TYPE_WORD[m.type] && <span className="tag tag-quiet ml-1">{TYPE_WORD[m.type]}</span>}
                  {editable && (
                    <button
                      className="btn btn-ghost btn-sm ml-1"
                      disabled={busy}
                      onClick={() =>
                        void send({
                          action: "mistake",
                          mistake: { at: m.at, lessonId: m.lessonId, asked: m.asked, answered: m.answered },
                          // A slip the tutor set goes back to the rules; anything else becomes a slip.
                          type: m.type === "slip" && m.typedBy === "tutor" ? null : "slip",
                        })
                      }
                    >
                      {m.type === "slip" && m.typedBy === "tutor" ? "Not a slip" : "Just a slip"}
                    </button>
                  )}
                </li>
              ))}
            </ul>
          </div>
        )}

        {view.removed.length > 0 && (
          <div>
            <p className="t-eyebrow">Taken out</p>
            <ul className="stack-sm mt-1">
              {view.removed.map((r) => (
                <li key={`${r.at}${r.what}`}>
                  <span className="t-muted">{day(r.at)}: </span>
                  {r.what} <span className="t-caption t-muted">- {r.reason}</span>
                </li>
              ))}
            </ul>
          </div>
        )}

        {view.changes.length > 0 && (
          <div>
            <p className="t-eyebrow">Changes</p>
            <ul className="stack-sm mt-1">
              {view.changes.slice(0, 5).map((c, i) => (
                <li key={`${c.at}${i}`}>
                  <span className="t-muted">{day(c.at)} · {SOURCE_WORD[c.source]}: </span>
                  {c.summary}
                  {c.reason && <span className="t-caption t-muted"> - {c.reason}</span>}
                </li>
              ))}
            </ul>
          </div>
        )}

        {editable && !editing && (
          <button className="btn btn-quiet btn-sm self-start" onClick={() => setEditing(true)}>
            Correct status or note
          </button>
        )}
        {editable && editing && (
          <div className="stack-sm">
            <select className="field w-auto" value={status} onChange={(e) => setStatus(e.target.value as SkillStatus)}>
              {(Object.keys(SKILL_STATUS_LABEL) as SkillStatus[]).map((s) => (
                <option key={s} value={s}>
                  {SKILL_STATUS_LABEL[s]}
                </option>
              ))}
            </select>
            <input className="field" value={note} maxLength={400} onChange={(e) => setNote(e.target.value)} aria-label="Note the learner sees" />
            <input className="field" placeholder="Why (optional, only you see it)" value={why} maxLength={300} onChange={(e) => setWhy(e.target.value)} />
            <p className="t-caption t-muted">Results stay as they are; your word becomes the newest observation.</p>
            <div className="flex gap-2">
              <button className="btn btn-primary btn-sm" disabled={busy} onClick={() => void saveStatus()}>
                {busy ? "Saving…" : "Save"}
              </button>
              <button className="btn btn-quiet btn-sm" disabled={busy} onClick={() => setEditing(false)}>
                Cancel
              </button>
            </div>
          </div>
        )}
        {error && <p className="note note-warn">{error}</p>}
      </div>
    </details>
  );
}
