"use client";

import { useState, type ReactNode } from "react";
import { filterRoster, pageRoster, type RosterGroup } from "@/lib/roster";

export type RosterCard = { id: string; name: string; card: ReactNode };

/**
 * The tutor's student cards with a name search and a group filter (F14-T02).
 * Only shown when there is enough to search through; the cards themselves are
 * made on the server and come in as they are.
 */
export function StudentRoster({
  cards,
  groups,
  trailing,
}: {
  cards: RosterCard[];
  groups: RosterGroup[];
  /** The "Add student" tile; always last, never filtered away. */
  trailing: ReactNode;
}) {
  const [query, setQuery] = useState("");
  const [groupId, setGroupId] = useState<string | null>(null);
  const [pages, setPages] = useState(1);
  const matched = filterRoster(cards, groups, query, groupId);
  const { shown, hidden } = pageRoster(matched, pages);
  const filtering = query.trim() !== "" || groupId !== null;
  const searchable = cards.length > 6 || groups.length > 0;

  return (
    <div className="space-y-3">
      {searchable && (
        <div className="flex flex-wrap items-center gap-2">
          <input
            type="search"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setPages(1);
            }}
            placeholder="Find a student"
            aria-label="Find a student by name"
            className="field w-full sm:max-w-xs"
          />
          {groups.length > 0 && (
            <div role="group" aria-label="Show one group" className="flex flex-wrap gap-2">
              <button
                type="button"
                aria-pressed={groupId === null}
                onClick={() => {
                  setGroupId(null);
                  setPages(1);
                }}
                className={`btn btn-sm ${groupId === null ? "btn-primary" : "btn-quiet"}`}
              >
                Everyone
              </button>
              {groups.map((g) => (
                <button
                  key={g.id}
                  type="button"
                  aria-pressed={groupId === g.id}
                  onClick={() => {
                    setGroupId(groupId === g.id ? null : g.id);
                    setPages(1);
                  }}
                  className={`btn btn-sm ${groupId === g.id ? "btn-primary" : "btn-quiet"}`}
                >
                  {g.name}
                </button>
              ))}
            </div>
          )}
        </div>
      )}
      {/* One column when a larger browser font leaves no room for two (min-[20em] scales with it). */}
      <ul className="grid grid-cols-1 gap-3 min-[20em]:grid-cols-2 sm:grid-cols-3 lg:grid-cols-4">
        {shown.map((c) => (
          <li key={c.id}>{c.card}</li>
        ))}
        <li>{trailing}</li>
      </ul>
      {hidden > 0 && (
        <button type="button" className="btn btn-sm btn-quiet" onClick={() => setPages(pages + 1)}>
          Show more students ({hidden} more)
        </button>
      )}
      <p className="t-small t-muted" role="status" aria-live="polite">
        {filtering && shown.length === 0 ? "No student matches. Clear the search or pick Everyone." : ""}
      </p>
    </div>
  );
}
