"use client";

import Link from "next/link";
import { FaceIcon } from "@/components/ui";
import { useSearchParams } from "next/navigation";
import { useState } from "react";
import { StudentFilter, type RosterEntry } from "@/components/plans/StudentFilter";
import { PLAN_SHELVES, filterPlans, type PlanItem, type PlanShelf } from "@/lib/planList";

/**
 * Your plans (UI/UX V2, prototype 11): Active / Paused / Completed /
 * Archived, a search, and one child or a group. Each card says who it is
 * for, the next lesson and whether it is ready, and how many lessons have
 * been taught - lessons given, not what was learned.
 */
export function PlansBrowser({
  items,
  roster = [],
}: {
  items: PlanItem[];
  roster?: RosterEntry[];
}) {
  // Read from the address, not the server's render: coming back from a plan
  // restores a cached page drawn before the pick was made.
  const params = useSearchParams();
  const [shelf, setShelf] = useState<PlanShelf>("active");
  const [query, setQuery] = useState("");
  const [kind, setKind] = useState<"all" | "one" | "group">("all");
  const [students, setStudents] = useState<string[]>(() =>
    (params.get("students") ?? "").split(",").filter((id) => roster.some((r) => r.id === id)),
  );
  const shown = filterPlans(items, { shelf, query, kind, students });
  const filtering = Boolean(query.trim()) || kind !== "all" || students.length > 0;

  // In the address, so opening a plan and coming back keeps the pick (FF-006).
  function pickStudents(ids: string[]) {
    setStudents(ids);
    const url = new URL(window.location.href);
    if (ids.length) url.searchParams.set("students", ids.join(","));
    else url.searchParams.delete("students");
    window.history.replaceState(null, "", url);
  }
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

      {(items.length > 3 || roster.length > 1) && (
        <div className="v2-mat-tools">
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search plans and lessons"
            aria-label="Search plans"
            className="field"
          />
          {roster.length > 1 && <StudentFilter roster={roster} value={students} onChange={pickStudents} />}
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
          {filtering
            ? "No plan matches. Clear the search and filters to see them all."
            : shelf === "active"
              ? "No active plans yet. Start one with New plan."
              : `No ${PLAN_SHELVES.find((s) => s.id === shelf)!.label.toLowerCase()} plans.`}
        </p>
      ) : (
        <ul className="v2-plan-grid">
          {shown.map((p) => (
            <li key={p.id} className="card card-pad v2-plan-card">
              {p.next?.cover && (
                <Link href={p.href} className="v2-plan-cover" aria-label={`Open the plan for ${p.name}`} tabIndex={-1}>
                  {p.next.cover.src ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={p.next.cover.src} alt="" loading="lazy" />
                  ) : (
                    <>
                      {p.next.cover.emoji && <span className="v2-lib-emoji" aria-hidden>{p.next.cover.emoji}</span>}
                      <span className="v2-lib-cover-title">{p.next.cover.title}</span>
                    </>
                  )}
                </Link>
              )}
              <div className="flex items-center gap-3">
                <FaceIcon face={p.face ?? { name: p.name }} className="v2-who-avatar" />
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
                <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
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
