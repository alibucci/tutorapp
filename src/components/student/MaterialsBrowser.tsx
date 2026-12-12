"use client";

import Link from "next/link";
import { useState } from "react";
import {
  MATERIAL_CATEGORIES,
  filterMaterials,
  type MaterialCategory,
  type MaterialItem,
  type MaterialSort,
} from "@/lib/materialList";

const DATE = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric" });
/** Rows shown at first; more on a tap, so a long record stays quick on a phone. */
const STEP = 24;

const LABEL: Record<MaterialCategory, string> = Object.fromEntries(MATERIAL_CATEGORIES.map((c) => [c.id, c.label])) as Record<
  MaterialCategory,
  string
>;

/**
 * The learner's materials as one list (UI/UX V2, Student Materials):
 * categories with their counts, a search, "needs you", an order and a list or
 * grid. Everything here is a link to where the material already lives;
 * nothing is edited or sent from this list.
 */
export function MaterialsBrowser({ items, name }: { items: MaterialItem[]; name: string }) {
  const [category, setCategory] = useState<MaterialCategory | "all">("all");
  const [query, setQuery] = useState("");
  const [needsYou, setNeedsYou] = useState(false);
  const [sort, setSort] = useState<MaterialSort>("newest");
  const [view, setView] = useState<"list" | "grid">("list");
  const [limit, setLimit] = useState(STEP);

  const counts = new Map<string, number>();
  for (const i of items) counts.set(i.category, (counts.get(i.category) ?? 0) + 1);
  const waiting = items.filter((i) => i.state.tone === "warn").length;
  const shown = filterMaterials(items, { category, query, needsYou, sort });
  const page = shown.slice(0, limit);
  const reset = () => setLimit(STEP);

  if (!items.length) {
    return (
      <p className="empty">
        Nothing yet. Lessons, homework, Smart Reviews, summaries and weekly notes made for {name} appear here, newest first.
      </p>
    );
  }

  return (
    <div className="stack">
      <div className="v2-mat-cats" role="group" aria-label="Kind of material">
        <button type="button" aria-pressed={category === "all"} onClick={() => {
            setCategory("all");
            reset();
          }}>
          All <span>{items.length}</span>
        </button>
        {MATERIAL_CATEGORIES.filter((c) => counts.get(c.id)).map((c) => (
          <button key={c.id} type="button" aria-pressed={category === c.id} onClick={() => {
            setCategory(c.id);
            reset();
          }}>
            {c.label} <span>{counts.get(c.id)}</span>
          </button>
        ))}
      </div>

      <div className="v2-mat-tools">
        <input
          type="search"
          className="field"
          placeholder="Search titles and topics"
          aria-label="Search materials"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            reset();
          }}
        />
        {waiting > 0 && (
          <label className="flex items-center gap-2 t-small whitespace-nowrap">
            <input type="checkbox" checked={needsYou} onChange={(e) => {
              setNeedsYou(e.target.checked);
              reset();
            }} />
            Needs you ({waiting})
          </label>
        )}
        <select className="field" aria-label="Order" value={sort} onChange={(e) => setSort(e.target.value as MaterialSort)}>
          <option value="newest">Newest first</option>
          <option value="oldest">Oldest first</option>
          <option value="name">By name</option>
        </select>
        <div className="v2-seg" role="group" aria-label="Show as">
          <button type="button" aria-pressed={view === "list"} onClick={() => setView("list")}>
            List
          </button>
          <button type="button" aria-pressed={view === "grid"} onClick={() => setView("grid")}>
            Grid
          </button>
        </div>
      </div>

      <p className="t-small t-muted" aria-live="polite">
        {shown.length === items.length ? `${items.length} materials` : `${shown.length} of ${items.length} materials`}
      </p>

      {shown.length === 0 ? (
        <p className="note note-quiet">Nothing matches. Try another word or kind.</p>
      ) : (
        <ul className={view === "grid" ? "v2-mat-grid" : "card rows"}>
          {page.map((i) => (view === "grid" ? <Tile key={i.key} item={i} /> : <Row key={i.key} item={i} />))}
        </ul>
      )}

      {shown.length > page.length && (
        <button type="button" className="btn btn-quiet self-center" onClick={() => setLimit((n) => n + STEP)}>
          Show more ({shown.length - page.length})
        </button>
      )}
    </div>
  );
}

function State({ item }: { item: MaterialItem }) {
  return <span className={`v2-state v2-state-${item.state.tone}`}>{item.state.text}</span>;
}

/** A report opens in its panel on this page; everything else is a page of its own. */
function Open({ item, className, children }: { item: MaterialItem; className?: string; children: React.ReactNode }) {
  return item.href.startsWith("#") ? (
    <a href={item.href} className={className}>
      {children}
    </a>
  ) : (
    <Link href={item.href} className={className}>
      {children}
    </Link>
  );
}

function Preview({ item }: { item: MaterialItem }) {
  if (!item.preview) return null;
  return (
    <a href={item.preview} target="_blank" rel="noopener" className="btn btn-quiet btn-sm" title="Opens it as the learner sees it. Nothing you tap there is saved.">
      Preview
    </a>
  );
}

function Row({ item }: { item: MaterialItem }) {
  return (
    <li className="v2-mat-row">
      {item.thumb ? (
        // eslint-disable-next-line @next/next/no-img-element -- the tutor-only homework image route, sized by CSS
        <img src={item.thumb} alt="" className="v2-mat-thumb" loading="lazy" />
      ) : (
        <span className="v2-mat-thumb v2-mat-icon" aria-hidden>
          {LABEL[item.category].slice(0, 1)}
        </span>
      )}
      <span className="min-w-0 flex-1">
        <Open item={item} className="block truncate font-semibold underline-offset-2 hover:underline">
          {item.title}
        </Open>
        <span className="block truncate t-small t-muted">
          {LABEL[item.category]} · {DATE.format(new Date(item.date))} · {item.kind}
        </span>
      </span>
      <State item={item} />
      <Preview item={item} />
    </li>
  );
}

function Tile({ item }: { item: MaterialItem }) {
  return (
    <li className="card v2-mat-tile">
      {item.thumb ? (
        // eslint-disable-next-line @next/next/no-img-element -- the tutor-only homework image route, sized by CSS
        <img src={item.thumb} alt="" className="v2-mat-cover" loading="lazy" />
      ) : (
        <span className="v2-mat-cover v2-mat-icon" aria-hidden>
          {LABEL[item.category]}
        </span>
      )}
      <div className="stack-sm p-3">
        <Open item={item} className="block font-semibold underline-offset-2 hover:underline">
          {item.title}
        </Open>
        <span className="block t-caption t-muted">
          {DATE.format(new Date(item.date))} · {item.kind}
        </span>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <State item={item} />
          <Preview item={item} />
        </div>
      </div>
    </li>
  );
}
