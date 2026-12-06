"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import type { ResourceView } from "@/lib/resourceAccess";
import type { CardResource, SourceRef } from "@/lib/types";

const STATUS: Record<SourceRef["status"], string> = {
  used: "quoted",
  unreadable: "no text could be read",
  "no-match": "nothing in it fitted this lesson",
  unavailable: "not available",
  deleted: "deleted",
};

/**
 * The resources a lesson card is built from (F09): pick from the tutor's
 * library, mark each mandatory or optional, and name pages if only some are
 * meant. Saved at once; the next build of the lesson uses them. Below, the
 * sources the last build was given, so the tutor can check the lesson
 * against the book.
 */
export function ResourcePicker({
  planId,
  cardId,
  attached,
  sources,
  building,
}: {
  planId: string;
  cardId: string;
  attached: CardResource[];
  sources?: SourceRef[];
  building?: boolean;
}) {
  const [list, setList] = useState<CardResource[]>(attached);
  const [offered, setOffered] = useState<ResourceView[] | null>(null);
  const [adding, setAdding] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    void api<{ resources: ResourceView[] }>(`/api/resources?planId=${encodeURIComponent(planId)}&cardId=${encodeURIComponent(cardId)}`).then((res) => {
      if (!live) return;
      if (res.ok) setOffered(res.data.resources);
      else setError(res.error);
    });
    return () => {
      live = false;
    };
  }, [planId, cardId]);

  async function save(next: CardResource[]) {
    setBusy(true);
    setError(null);
    const res = await api<{ resources: CardResource[] }>(`/api/plans/${planId}/cards/${cardId}/resources`, {
      method: "PUT",
      json: { resources: next },
    });
    setBusy(false);
    if (!res.ok) {
      setError(res.error);
      return;
    }
    setList(res.data.resources);
    if (res.data.resources.length < next.length) setError("A resource that is archived or not for this plan was left out.");
  }

  const nameOf = (id: string) => {
    const r = offered?.find((o) => o.id === id);
    return r ? `${r.title}${r.edition ? `, ${r.edition}` : ""}${r.revision > 1 ? ` (version ${r.revision})` : ""}` : "Unavailable resource";
  };
  const canAdd = (offered ?? []).filter((r) => !list.some((a) => a.id === r.id));

  return (
    <section className="card card-pad stack-sm" aria-label="Teaching resources">
      <div>
        <h2 className="t-subtitle">Teaching resources</h2>
        <p className="t-small t-muted">
          Build this lesson from your own textbook or worksheet. Must use: the lesson is made from it. May use: used where it
          fits. Supplement only: added on top, never the basis. Excluded: kept here, not used. Changes count from the next build.
        </p>
      </div>

      {list.length > 0 && (
        <ul className="rows">
          {list.map((a, i) => (
            <li key={a.id} className="py-2 flex flex-wrap items-center gap-2">
              <span className="min-w-0 flex-1 font-semibold t-small">{nameOf(a.id)}</span>
              <select
                className="field w-auto"
                value={a.use}
                disabled={busy || building}
                onChange={(e) => void save(list.map((x, k) => (k === i ? { ...x, use: e.target.value as CardResource["use"] } : x)))}
                aria-label="How the lesson uses it"
              >
                <option value="mandatory">Must use</option>
                <option value="optional">May use</option>
                <option value="supplement">Supplement only</option>
                <option value="excluded">Excluded</option>
              </select>
              <input
                className="field w-28"
                defaultValue={a.pages ?? ""}
                placeholder="Pages: 34-36"
                maxLength={60}
                disabled={busy || building}
                aria-label="Pages to use"
                onBlur={(e) => {
                  const pages = e.target.value.trim();
                  if (pages !== (a.pages ?? "")) void save(list.map((x, k) => (k === i ? { ...x, pages: pages || undefined } : x)));
                }}
              />
              <button className="btn btn-ghost btn-sm" disabled={busy || building} onClick={() => void save(list.filter((_, k) => k !== i))}>
                Remove
              </button>
            </li>
          ))}
        </ul>
      )}

      {offered === null ? (
        <p className="t-small t-muted">Loading your resources…</p>
      ) : canAdd.length ? (
        <div className="flex flex-wrap gap-2">
          <select className="field w-auto flex-1" value={adding} onChange={(e) => setAdding(e.target.value)} disabled={busy || building || list.length >= 5}>
            <option value="">Choose a resource…</option>
            {canAdd.map((r) => (
              <option key={r.id} value={r.id}>
                {r.title}
                {r.edition ? `, ${r.edition}` : ""}
                {r.sourceKind === "book" ? " (book, details only)" : r.sourceKind === "video" ? " (video, details only)" : r.text === "none" ? " (no text read)" : ""}
              </option>
            ))}
          </select>
          <button
            className="btn btn-quiet btn-sm"
            disabled={!adding || busy || building || list.length >= 5}
            onClick={() => {
              void save([...list, { id: adding, use: "mandatory" }]);
              setAdding("");
            }}
          >
            Attach
          </button>
        </div>
      ) : (
        <p className="t-small t-muted">
          {offered.length ? "Every resource for this plan is attached." : "No resources for this plan yet."}{" "}
          <Link href="/resources" className="underline">
            Your resources
          </Link>
        </p>
      )}

      {error && <p className="note note-warn">{error}</p>}

      {sources && sources.length > 0 && (
        <details className="t-small">
          <summary className="cursor-pointer t-muted">Sources the last build was given ({sources.filter((s) => s.status === "used").length} excerpts)</summary>
          <ul className="mt-2 space-y-1">
            {sources.map((s, i) => (
              <li key={`${s.ref}-${s.resourceId}-${i}`}>
                {s.ref && <span className="font-semibold">[{s.ref}] </span>}
                {s.label}
                <span className="t-muted">
                  {" "}
                  · {s.use} · {STATUS[s.status]}
                </span>
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}
