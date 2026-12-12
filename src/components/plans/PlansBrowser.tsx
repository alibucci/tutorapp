"use client";

import Link from "next/link";
import { useState } from "react";
import { PLAN_SHELVES, filterPlans, type PlanItem, type PlanShelf } from "@/lib/planList";

/**
 * Your plans (UI/UX V2, prototype 11): Active / Paused / Completed /
 * Archived, a search, and one child or a group. Each card says who it is
 * for, the next lesson and whether it is ready, and how many lessons have
 * been taught - lessons given, not what was learned.
 */
export function PlansBrowser({ items }: { items: PlanItem[] }) {
  const [shelf, setShelf] = useState<PlanShelf>("active");
  const [query, setQuery] = useState("");
  const [kind, setKind] = useState<"all" | "one" | "group">("all");
  const shown = filterPlans(items, { shelf, query, kind });
  const count = (s: PlanShelf) => items.filter((p) => p.shelf === s).length;
  const hasGroups = items.some((p) => p.kind === "group");

  return (
    <section className="stack" aria-labelledby="your-plans">
      <h2 id="your-plans" className="sr-only">
        Your plans
      </h2>
      <div className="v2-tabs" role="tablist" aria-label="Plans by state">
        {PLAN_SHELVES.map((s) => (
          <button
            key={s.id}
            type="button"
            role="tab"
            aria-selected={shelf === s.id}
            onClick={() => setShelf(s.id)}
          >
            {s.label} <span className="t-muted font-medium">{count(s.id)}</span>
          </button>
        ))}
      </div>

      {items.length > 3 && (
        <div className="v2-mat-tools">
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search plans and lessons"
            aria-label="Search plans"
            className="field"
          />
          {hasGroups && (
            <div className="v2-seg" role="group" aria-label="Who the plans are for">
              {(
                [
                  ["all", "All"],
                  ["one", "One child"],
                  ["group", "Groups"],
                ] as const
              ).map(([id, label]) => (
                <button key={id} type="button" aria-pressed={kind === id} onClick={() => setKind(id)}>
                  {label}
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {shown.length === 0 ? (
        <p className="note note-quiet">
          {query.trim() || kind !== "all"
            ? "No plan matches. Clear the search to see them all."
            : shelf === "active"
              ? "No active plans yet. Start one with New plan."
              : `No ${PLAN_SHELVES.find((s) => s.id === shelf)!.label.toLowerCase()} plans.`}
        </p>
      ) : (
        <ul className="v2-plan-grid">
          {shown.map((p) => (
            <li key={p.id} className="card card-pad v2-plan-card">
              <div className="flex items-center gap-3">
                <span className="v2-who-avatar" aria-hidden>
                  {p.name.charAt(0).toUpperCase()}
                </span>
                <span className="min-w-0">
                  <span className="block font-semibold truncate">{p.name}</span>
                  <span className="block t-caption t-muted truncate">
                    {p.detail}
                    {p.note ? ` · ${p.note}` : ""}
                  </span>
                </span>
              </div>
              <p className="t-small">
                {p.next ? (
                  <>
                    Next: <strong>{p.next.topic || "untitled lesson"}</strong>
                  </>
                ) : (
                  <span className="t-muted">{p.planned ? "Every planned lesson is taught." : "No lessons planned yet."}</span>
                )}
              </p>
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-3">
                  <span className="t-caption t-muted">
                    {p.planned ? `${p.taught} of ${p.planned} lessons taught` : `${p.taught} taught`}
                  </span>
                  {p.next && <span className={`v2-state v2-state-${p.next.ready.tone}`}>{p.next.ready.text}</span>}
                </div>
                {p.planned > 0 && (
                  <span className="v2-progress" aria-hidden>
                    <span style={{ width: `${Math.round((p.taught / p.planned) * 100)}%` }} />
                  </span>
                )}
              </div>
              <Link href={p.href} className="btn btn-quiet btn-sm self-start">
                Open plan
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
