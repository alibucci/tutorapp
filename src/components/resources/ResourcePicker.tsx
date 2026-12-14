"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import type { ResourceView } from "@/lib/resourceAccess";
import type { CardResource, ResourceUse, SourceGap, SourceRef } from "@/lib/types";

const STATUS: Record<SourceRef["status"], string> = {
  used: "quoted",
  unreadable: "no text could be read",
  "no-match": "nothing in it fitted this lesson",
  unavailable: "not available",
  deleted: "deleted",
};

const ROLES: { value: ResourceUse; label: string }[] = [
  { value: "mandatory", label: "Must use" },
  { value: "optional", label: "May use" },
  { value: "supplement", label: "Supplement only" },
  { value: "excluded", label: "Excluded" },
];

/** One attachment with one activity's role set, or put back to the card-wide one. */
function withActivityRole(a: CardResource, activityId: string, role: ResourceUse | ""): CardResource {
  const blocks = { ...(a.blocks ?? {}) };
  if (!role || role === a.use) delete blocks[activityId];
  else blocks[activityId] = role;
  const { blocks: _old, ...rest } = a;
  void _old;
  return Object.keys(blocks).length ? { ...rest, blocks } : rest;
}

/**
 * The resources a lesson card is built from (F09): pick from the tutor's
 * library, give each a role (must use, may use, supplement only, excluded),
 * a different role in single activities of the lesson outline where needed
 * (D32/D04), and name pages if only some are meant. Saved at once; the next
 * build of the lesson uses them. Above them, what the last build could not
 * take from a must-use source, said plainly. Below, the sources the last
 * build was given, so the tutor can check the lesson against the book.
 */
export function ResourcePicker({
  planId,
  cardId,
  attached,
  sources,
  gaps,
  activities = [],
  building,
}: {
  planId: string;
  cardId: string;
  attached: CardResource[];
  sources?: SourceRef[];
  /** What the last build could not take from a must-use source (D32/D04). */
  gaps?: SourceGap[];
  /** The lesson outline's activities, in order: where a resource can take its own role. */
  activities?: { id: string; title: string }[];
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
  /** A resource another tutor shared with this agency: a supplement only (F17-T04). */
  const isShared = (id: string) => offered?.find((o) => o.id === id)?.owned === false;
  const canAdd = (offered ?? []).filter((r) => !list.some((a) => a.id === r.id));

  return (
    <section className="card card-pad stack-sm" aria-label="Teaching resources">
      <div>
        <h2 className="t-subtitle">Teaching resources</h2>
        <p className="t-small t-muted">
          Build this lesson from your own textbook or worksheet. Must use: the lesson is made from it. May use: used where it
          fits. Supplement only: added on top, never the basis. Excluded: kept here, not used. Once the lesson has an outline, a
          resource can have its own role in single activities. Changes count from the next build.
        </p>
        <p className="t-small t-muted mt-1">
          A resource a colleague shares with your agency is always a supplement: it is added on top and never replaces your plan,
          an approved mandatory objective, a student&apos;s own requirements, or your and the student&apos;s personalization.
        </p>
      </div>

      {gaps && gaps.length > 0 && (
        <div className="stack-sm" role="status">
          {gaps.some((g) => g.kind !== "details-only") && (
            <div className="note note-warn">
              <p className="font-semibold">Source material was missing or not enough in the last build</p>
              <ul className="mt-1 list-disc pl-5 space-y-1">
                {gaps
                  .filter((g) => g.kind !== "details-only")
                  .map((g, i) => (
                    <li key={`w${i}`}>{g.text}</li>
                  ))}
              </ul>
              <p className="mt-1">Check the lesson before you teach it: attach the right pages or another source, or change the role, then build again.</p>
            </div>
          )}
          {gaps
            .filter((g) => g.kind === "details-only")
            .map((g, i) => (
              <p key={`d${i}`} className="note note-quiet">
                {g.text}
              </p>
            ))}
        </div>
      )}

      {list.length > 0 && (
        <ul className="rows">
          {list.map((a, i) => (
            <li key={a.id} className="py-2 flex flex-wrap items-center gap-2">
              <span className="min-w-0 flex-1 font-semibold t-small">{nameOf(a.id)}</span>
              {isShared(a.id) ? (
                <span className="tag tag-info" title="A colleague's resource shared with your agency: added on top, never the basis.">
                  Shared - supplement only
                </span>
              ) : (
                <select
                  className="field w-auto"
                  value={a.use}
                  disabled={busy || building}
                  onChange={(e) => void save(list.map((x, k) => (k === i ? { ...x, use: e.target.value as CardResource["use"] } : x)))}
                  aria-label="How the lesson uses it"
                >
                  {ROLES.map((r) => (
                    <option key={r.value} value={r.value}>
                      {r.label}
                    </option>
                  ))}
                </select>
              )}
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
              <a className="btn btn-quiet btn-sm" href={`/resources/${a.id}`} target="_blank" rel="noopener">
                View
              </a>
              <button className="btn btn-ghost btn-sm" disabled={busy || building} onClick={() => void save(list.filter((_, k) => k !== i))}>
                Remove
              </button>
              {activities.length > 0 && !isShared(a.id) && (
                <details className="w-full t-small">
                  <summary className="cursor-pointer t-muted">
                    By activity
                    {Object.keys(a.blocks ?? {}).filter((id) => activities.some((x) => x.id === id)).length > 0 &&
                      ` (${Object.keys(a.blocks ?? {}).filter((id) => activities.some((x) => x.id === id)).length} set)`}
                  </summary>
                  <ul className="mt-2 space-y-1">
                    {activities.map((act) => (
                      <li key={act.id} className="flex flex-wrap items-center gap-2">
                        <span className="min-w-0 flex-1">{act.title}</span>
                        <select
                          className="field w-auto"
                          value={a.blocks?.[act.id] ?? ""}
                          disabled={busy || building}
                          onChange={(e) => void save(list.map((x, k) => (k === i ? withActivityRole(x, act.id, e.target.value as ResourceUse | "") : x)))}
                          aria-label={`How "${act.title}" uses it`}
                        >
                          <option value="">Same as above ({ROLES.find((r) => r.value === a.use)?.label})</option>
                          {ROLES.filter((r) => r.value !== a.use).map((r) => (
                            <option key={r.value} value={r.value}>
                              {r.label}
                            </option>
                          ))}
                        </select>
                      </li>
                    ))}
                  </ul>
                </details>
              )}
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
                {r.owned === false ? " (shared with your agency - supplement only)" : ""}
              </option>
            ))}
          </select>
          <button
            className="btn btn-quiet btn-sm"
            disabled={!adding || busy || building || list.length >= 5}
            onClick={() => {
              const shared = offered?.find((r) => r.id === adding)?.owned === false;
              void save([...list, { id: adding, use: shared ? "supplement" : "mandatory" }]);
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
