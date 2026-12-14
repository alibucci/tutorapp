"use client";

import { useEffect, useId, useRef, useState } from "react";

export type RosterEntry = { id: string; name: string; hint?: string };

/**
 * Students: pick one or several children to see only their plans (FF-006).
 * A button with the count opens a searchable list of checkboxes; the picks
 * show as chips, each removable, with Clear all. Nothing picked is everyone.
 */
export function StudentFilter({
  roster,
  value,
  onChange,
}: {
  roster: RosterEntry[];
  value: string[];
  onChange: (ids: string[]) => void;
}) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const box = useRef<HTMLDivElement>(null);
  const listId = useId();
  const picked = new Set(value);
  const shown = roster.filter((r) => `${r.name} ${r.hint ?? ""}`.toLowerCase().includes(q.trim().toLowerCase()));

  // Closes on a click outside or Escape, like any menu.
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => {
      if (box.current && !box.current.contains(e.target as Node)) setOpen(false);
    };
    const esc = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", away);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", away);
      document.removeEventListener("keydown", esc);
    };
  }, [open]);

  const toggle = (id: string) => onChange(picked.has(id) ? value.filter((v) => v !== id) : [...value, id]);
  const label = (r: RosterEntry) => (r.hint ? `${r.name} (${r.hint})` : r.name);

  return (
    <div className="v2-stufilter" ref={box}>
      <button
        type="button"
        className="btn btn-quiet btn-sm"
        aria-expanded={open}
        aria-controls={listId}
        onClick={() => setOpen((o) => !o)}
      >
        Students{value.length ? ` · ${value.length}` : ""}
        <span aria-hidden>▾</span>
      </button>
      {open && (
        <div className="v2-stufilter-pop card" id={listId}>
          <input
            type="search"
            className="field"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Find a student"
            aria-label="Find a student to filter by"
            autoFocus
          />
          <ul className="v2-stufilter-list">
            {shown.map((r) => (
              <li key={r.id}>
                <label>
                  <input type="checkbox" checked={picked.has(r.id)} onChange={() => toggle(r.id)} />
                  <span className="min-w-0">
                    <span className="block truncate">{r.name}</span>
                    {r.hint && <span className="block t-caption t-muted">{r.hint}</span>}
                  </span>
                </label>
              </li>
            ))}
            {shown.length === 0 && <li className="t-small t-muted px-2 py-1">No student called &ldquo;{q}&rdquo;.</li>}
          </ul>
        </div>
      )}
      {value.length > 0 && (
        <ul className="v2-stufilter-chips" aria-label="Filtered by">
          {value.map((id) => {
            const r = roster.find((x) => x.id === id);
            if (!r) return null;
            return (
              <li key={id}>
                <button type="button" className="v2-stufilter-chip" onClick={() => toggle(id)} aria-label={`Remove ${label(r)} from the filter`}>
                  {label(r)} <span aria-hidden>×</span>
                </button>
              </li>
            );
          })}
          <li>
            <button type="button" className="t-small underline" onClick={() => onChange([])}>
              Clear all
            </button>
          </li>
        </ul>
      )}
    </div>
  );
}
