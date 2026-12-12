"use client";

import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { api } from "@/lib/api";
import { LEVELS } from "@/lib/profile";

export type LibraryRow = {
  planId: string;
  cardId: string;
  topic: string;
  words: string[];
  goal: string;
  ages: number[];
  level?: string;
  mark?: "worked" | "not";
  slides: number;
  /** The plan's lesson length. */
  minutes: number;
  /** The first slide, as the cover: what the lesson opens with. */
  cover: { title: string; emoji?: string };
  fresh: boolean;
  builtAt: string;
};

const AGES = [
  { id: "", label: "Any age" },
  { id: "young", label: "Up to 6" },
  { id: "mid", label: "7 to 9" },
  { id: "old", label: "10 and up" },
];

function fitsAge(row: LibraryRow, band: string): boolean {
  if (!band) return true;
  if (!row.ages.length) return false;
  const youngest = Math.min(...row.ages);
  return band === "young" ? youngest <= 6 : band === "mid" ? youngest >= 7 && youngest <= 9 : youngest >= 10;
}

type Sort = "recent" | "name";

/**
 * The Lesson library (UI/UX V2, prototype 17): every lesson with slides, as
 * cards - the first slide as the cover, level, length, slides and the
 * tutor's own note on how it went. Use lesson copies it into a plan the
 * tutor picks and opens the copy in the editor; the original is never
 * changed. Nothing about a child is shown or copied.
 */
export function LibraryList({ rows, plans }: { rows: LibraryRow[]; plans: { id: string; name: string }[] }) {
  const router = useRouter();
  const [q, setQ] = useState("");
  const [age, setAge] = useState("");
  const [level, setLevel] = useState("");
  const [mark, setMark] = useState("");
  const [sort, setSort] = useState<Sort>("recent");
  const [picked, setPicked] = useState<string[]>([]);
  const [using, setUsing] = useState<string | null>(null);
  const [target, setTarget] = useState(plans[0]?.id ?? "");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const list = rows.filter(
      (r) =>
        (!needle || [r.topic, r.goal, ...r.words].some((t) => t.toLowerCase().includes(needle))) &&
        fitsAge(r, age) &&
        (!level || r.level === level) &&
        (!mark || (mark === "none" ? !r.mark : r.mark === mark)),
    );
    return sort === "name" ? [...list].sort((a, b) => a.topic.localeCompare(b.topic)) : list;
  }, [rows, q, age, level, mark, sort]);

  const key = (r: LibraryRow) => `${r.planId}:${r.cardId}`;

  async function setMarkOf(r: LibraryRow, value: "worked" | "not" | "none") {
    await api(`/api/plans/${r.planId}/cards/${r.cardId}`, { method: "PATCH", json: { mark: value } });
    router.refresh();
  }

  async function use(r: LibraryRow) {
    if (!target || busy) return;
    setBusy(true);
    setNote(null);
    const result = await api<{ id: string }>(`/api/plans/${target}/cards`, {
      method: "POST",
      json: { copyFrom: { planId: r.planId, cardId: r.cardId } },
    });
    if (!result.ok) {
      setBusy(false);
      setNote(result.error);
      return;
    }
    // The copy, open for review and changes; the library lesson stays as it was.
    router.push(`/plans/${target}/${result.data.id}`);
  }

  if (!rows.length) {
    return <p className="note note-quiet">Nothing here yet. Lessons appear once their slides are written.</p>;
  }

  return (
    <div className="stack">
      <div className="v2-mat-tools">
        <input
          type="search"
          className="field"
          placeholder="Search titles, topics and words"
          aria-label="Search the library"
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
        <select className="field" aria-label="Level" value={level} onChange={(e) => setLevel(e.target.value)}>
          <option value="">Any level</option>
          {LEVELS.map((l) => <option key={l.id} value={l.id}>{l.label}</option>)}
        </select>
        <select className="field" aria-label="Age" value={age} onChange={(e) => setAge(e.target.value)}>
          {AGES.map((a) => <option key={a.id} value={a.id}>{a.label}</option>)}
        </select>
        <select className="field" aria-label="How it went" value={mark} onChange={(e) => setMark(e.target.value)}>
          <option value="">Any note</option>
          <option value="worked">Worked</option>
          <option value="not">Did not suit</option>
          <option value="none">No note yet</option>
        </select>
        <select className="field" aria-label="Sort" value={sort} onChange={(e) => setSort(e.target.value as Sort)}>
          <option value="recent">Newest first</option>
          <option value="name">A to Z</option>
        </select>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="t-small t-muted" aria-live="polite">
          {shown.length === rows.length ? `${rows.length} ${rows.length === 1 ? "lesson" : "lessons"}` : `${shown.length} of ${rows.length} lessons`}
        </p>
        <a
          className={`btn btn-quiet btn-sm ${picked.length ? "" : "pointer-events-none opacity-50"}`}
          href={`/api/library/pack?${picked.map((p) => `c=${encodeURIComponent(p)}`).join("&")}`}
          aria-disabled={!picked.length}
          download
        >
          Save {picked.length || ""} for offline
        </a>
      </div>
      {note && <p className="note note-warn" role="alert">{note}</p>}
      <ul className="v2-lib-grid">
        {shown.map((r) => (
          <li key={key(r)} className="card v2-lib-card">
            <a href={`/plans/${r.planId}/${r.cardId}`} className="v2-lib-cover" aria-label={`Open "${r.topic}"`}>
              {r.cover.emoji && <span className="v2-lib-emoji" aria-hidden>{r.cover.emoji}</span>}
              <span className="v2-lib-cover-title">{r.cover.title}</span>
            </a>
            <div className="card-pad stack-sm">
              <div className="flex items-start gap-2">
                <span className="min-w-0 flex-1">
                  <span className="block font-semibold">{r.topic}</span>
                  <span className="block t-caption t-muted">
                    {[
                      r.level && (LEVELS.find((l) => l.id === r.level)?.label ?? r.level),
                      `${r.minutes} min`,
                      `${r.slides} slides`,
                      r.ages.length ? `age ${Math.min(...r.ages)}${r.ages.length > 1 ? `-${Math.max(...r.ages)}` : ""}` : "",
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                    {r.fresh ? " · saved offline" : ""}
                  </span>
                </span>
                <input
                  type="checkbox"
                  className="mt-1 h-5 w-5"
                  aria-label={`Pick "${r.topic}" for the offline file`}
                  checked={picked.includes(key(r))}
                  onChange={(e) =>
                    setPicked((all) => (e.target.checked ? [...all, key(r)] : all.filter((x) => x !== key(r))).slice(0, 12))
                  }
                />
              </div>
              {r.words.length > 0 && <p className="t-small t-muted">{r.words.join(" · ")}</p>}
              <div className="v2-lib-marks" role="group" aria-label="How it went">
                <button type="button" aria-pressed={r.mark === "worked"} onClick={() => void setMarkOf(r, r.mark === "worked" ? "none" : "worked")}>
                  Worked
                </button>
                <button type="button" aria-pressed={r.mark === "not"} onClick={() => void setMarkOf(r, r.mark === "not" ? "none" : "not")}>
                  Did not suit
                </button>
              </div>
              {using === key(r) ? (
                <div className="stack-sm border-t border-line pt-3">
                  <label className="block">
                    <span className="label">Into whose plan?</span>
                    <select className="field" value={target} onChange={(e) => setTarget(e.target.value)}>
                      {plans.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                    </select>
                  </label>
                  <p className="hint">A copy is added and opened for you to check. This library lesson stays as it is.</p>
                  <div className="flex gap-2">
                    <button type="button" className="btn btn-primary btn-sm" disabled={busy || !target} onClick={() => void use(r)}>
                      {busy ? "Copying…" : "Add and open"}
                    </button>
                    <button type="button" className="btn btn-ghost btn-sm" onClick={() => setUsing(null)}>
                      Cancel
                    </button>
                  </div>
                </div>
              ) : plans.length > 0 ? (
                <button type="button" className="btn btn-primary btn-sm self-start" onClick={() => setUsing(key(r))}>
                  Use lesson
                </button>
              ) : (
                <p className="hint">Start a plan for a child or group to use it again.</p>
              )}
            </div>
          </li>
        ))}
      </ul>
      {!shown.length && <p className="note note-quiet">No lesson fits. Change the search or the filters.</p>}
    </div>
  );
}
