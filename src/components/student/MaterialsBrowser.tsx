"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { api } from "@/lib/api";
import {
  MATERIAL_CATEGORIES,
  MATERIAL_TITLE_MAX,
  filterMaterials,
  type MaterialCategory,
  type MaterialItem,
  type MaterialSort,
  type ReuseTarget,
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
 * nothing is sent from this list. The tutor may give a material their own
 * name here, or archive it off the list (and restore it): the record itself
 * - what the learner did, what the family saw - stays as it was.
 */
export function MaterialsBrowser({
  items: all,
  name,
  studentId,
  reuseTargets = [],
}: {
  items: MaterialItem[];
  name: string;
  studentId?: string;
  /** Other open plans a lesson can be copied into (Materials 9). */
  reuseTargets?: ReuseTarget[];
}) {
  const [shelf, setShelf] = useState<"active" | "archived">("active");
  const archivedCount = all.filter((i) => i.archived).length;
  const onShelf = shelf === "archived" && archivedCount > 0 ? "archived" : "active";
  const items = all.filter((i) => Boolean(i.archived) === (onShelf === "archived"));
  const [category, setCategory] = useState<MaterialCategory | "all">("all");
  const [query, setQuery] = useState("");
  const [needsYou, setNeedsYou] = useState(false);
  const [sort, setSort] = useState<MaterialSort>("newest");
  const [view, setView] = useState<"list" | "grid">("list");
  const [limit, setLimit] = useState(STEP);

  const counts = new Map<string, number>();
  for (const i of items) counts.set(i.category, (counts.get(i.category) ?? 0) + 1);
  const waiting = items.filter((i) => i.state.tone === "warn").length;
  const shown = filterMaterials(items, { category, query, needsYou, sort, archived: onShelf === "archived" });
  const page = shown.slice(0, limit);
  const reset = () => setLimit(STEP);

  if (!all.length) {
    return (
      <p className="empty">
        Nothing yet. Lessons, homework, Smart Reviews, summaries and weekly notes made for {name} appear here, newest first.
      </p>
    );
  }

  return (
    <div className="stack">
      {archivedCount > 0 && (
        <div className="v2-tabs" role="tablist" aria-label="Shelf">
          <button type="button" role="tab" aria-selected={onShelf === "active"} onClick={() => { setShelf("active"); setCategory("all"); reset(); }}>
            Active
          </button>
          <button type="button" role="tab" aria-selected={onShelf === "archived"} onClick={() => { setShelf("archived"); setCategory("all"); reset(); }}>
            Archived ({archivedCount})
          </button>
        </div>
      )}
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
        <p className="note note-quiet">
          {items.length === 0 ? "Everything is archived. Restore something from Archived." : "Nothing matches. Try another word or kind."}
        </p>
      ) : (
        <ul className={view === "grid" ? "v2-mat-grid" : "card rows"}>
          {page.map((i) =>
            view === "grid" ? <Tile key={i.key} item={i} studentId={studentId} targets={reuseTargets} /> : <Row key={i.key} item={i} studentId={studentId} targets={reuseTargets} />,
          )}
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

/**
 * Rename, archive and restore one material (UI/UX V2). Saved at once; the
 * list is then read again from the records.
 */
function useMaterialEdit(item: MaterialItem, studentId?: string, targets: ReuseTarget[] = []) {
  const router = useRouter();
  const [reusing, setReusing] = useState(false);
  const [target, setTarget] = useState(targets[0]?.planId ?? "");
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(item.title);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function save(change: { title?: string | null; archived?: boolean }) {
    if (!studentId) return;
    setBusy(true);
    setError(null);
    const result = await api(
      `/api/students/${encodeURIComponent(studentId)}/materials`,
      { method: "PATCH", json: { key: item.key, ...change } },
      "Could not save that. Try again.",
    );
    setBusy(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setEditing(false);
    router.refresh();
  }
  /** A copy of the plan lesson in another learner's plan, opened for the tutor to check (the library's own copy). */
  async function reuse() {
    if (!item.reuse || !target) return;
    setBusy(true);
    setError(null);
    const result = await api<{ id: string }>(
      `/api/plans/${encodeURIComponent(target)}/cards`,
      { method: "POST", json: { copyFrom: item.reuse } },
      "Could not make the copy. Try again.",
    );
    if (!result.ok) {
      setBusy(false);
      setError(result.error);
      return;
    }
    router.push(`/plans/${encodeURIComponent(target)}/${result.data.id}`);
  }
  const canReuse = Boolean(studentId && item.reuse && targets.length);
  return {
    editing, setEditing, draft, setDraft, busy, error, save, enabled: Boolean(studentId),
    reusing, setReusing, target, setTarget, reuse, canReuse, targets,
  };
}

type Edit = ReturnType<typeof useMaterialEdit>;

function Actions({ item, edit }: { item: MaterialItem; edit: Edit }) {
  if (!edit.enabled) return null;
  return (
    <details className="v2-create v2-mat-more">
      <summary className="btn btn-quiet btn-sm" aria-label={`More for ${item.title}`}>
        ⋯
      </summary>
      <ul className="v2-create-menu">
        <li>
          <button type="button" onClick={(e) => { (e.currentTarget.closest("details") as HTMLDetailsElement | null)?.removeAttribute("open"); edit.setDraft(item.title); edit.setEditing(true); }}>
            Rename
          </button>
        </li>
        {item.original && (
          <li>
            <button type="button" disabled={edit.busy} onClick={() => void edit.save({ title: null })}>
              Use the original name
            </button>
          </li>
        )}
        {edit.canReuse && (
          <li>
            <button type="button" onClick={(e) => { (e.currentTarget.closest("details") as HTMLDetailsElement | null)?.removeAttribute("open"); edit.setReusing(true); }}>
              Use for another learner
            </button>
          </li>
        )}
        <li>
          <button type="button" disabled={edit.busy} onClick={() => void edit.save({ archived: !item.archived })}>
            {item.archived ? "Restore to the list" : "Archive"}
          </button>
        </li>
      </ul>
    </details>
  );
}

function RenameForm({ item, edit }: { item: MaterialItem; edit: Edit }) {
  return (
    <form
      className="flex flex-wrap items-center gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        void edit.save({ title: edit.draft });
      }}
    >
      <input
        className="field min-w-0 flex-1"
        value={edit.draft}
        maxLength={MATERIAL_TITLE_MAX}
        onChange={(e) => edit.setDraft(e.target.value)}
        aria-label={`New name for ${item.original ?? item.title}`}
        autoFocus
      />
      <button className="btn btn-primary btn-sm" disabled={edit.busy || !edit.draft.trim()}>
        Save
      </button>
      <button type="button" className="btn btn-quiet btn-sm" onClick={() => edit.setEditing(false)}>
        Cancel
      </button>
    </form>
  );
}

/**
 * Use a lesson for someone else (UI/UX V2 Materials 9): the library's own
 * copy into another open plan. The copy keeps the teaching material and
 * leaves this learner behind (no learner letters, nothing held aside), and it
 * opens for the tutor to check before anything is taught or sent.
 */
function ReuseForm({ item, edit }: { item: MaterialItem; edit: Edit }) {
  return (
    <span className="v2-mat-reuse">
      <label className="block">
        <span className="label">Copy “{item.title}” into</span>
        <select className="field" value={edit.target} onChange={(e) => edit.setTarget(e.target.value)}>
          {edit.targets.map((t) => (
            <option key={t.planId} value={t.planId}>
              {t.name}&rsquo;s plan
            </option>
          ))}
        </select>
      </label>
      <span className="block hint">
        A copy of the lesson&rsquo;s slides and notes, opened for you to check. Nothing about this learner goes with it, and
        this lesson stays as it is.
      </span>
      <span className="flex flex-wrap gap-2">
        <button type="button" className="btn btn-primary btn-sm" disabled={edit.busy || !edit.target} onClick={() => void edit.reuse()}>
          {edit.busy ? "Copying…" : "Make the copy"}
        </button>
        <button type="button" className="btn btn-ghost btn-sm" disabled={edit.busy} onClick={() => edit.setReusing(false)}>
          Cancel
        </button>
      </span>
    </span>
  );
}

function Row({ item, studentId, targets }: { item: MaterialItem; studentId?: string; targets?: ReuseTarget[] }) {
  const edit = useMaterialEdit(item, studentId, targets);
  return (
    <li className="v2-mat-row">
      {item.thumb ? (
        // eslint-disable-next-line @next/next/no-img-element -- the tutor-only homework image route, sized by CSS
        <img src={item.thumb} alt="" className="v2-mat-thumb" loading="lazy" />
      ) : (
        <span className={`v2-mat-thumb v2-mat-icon v2-mat-c-${item.category}`} aria-hidden>
          {LABEL[item.category].slice(0, 1)}
        </span>
      )}
      <span className="min-w-0 flex-1">
        {edit.editing ? (
          <RenameForm item={item} edit={edit} />
        ) : (
          <Open item={item} className="block truncate font-semibold underline-offset-2 hover:underline">
            {item.title}
          </Open>
        )}
        <span className="block truncate t-small t-muted">
          {LABEL[item.category]} · {DATE.format(new Date(item.date))} · {item.kind}
          {item.original && ` · was “${item.original}”`}
        </span>
        {edit.error && <span className="block t-small text-warn">{edit.error}</span>}
        {edit.reusing && <ReuseForm item={item} edit={edit} />}
      </span>
      <State item={item} />
      <Preview item={item} />
      <Actions item={item} edit={edit} />
    </li>
  );
}

function Tile({ item, studentId, targets }: { item: MaterialItem; studentId?: string; targets?: ReuseTarget[] }) {
  const edit = useMaterialEdit(item, studentId, targets);
  return (
    <li className="card v2-mat-tile">
      {item.thumb ? (
        // eslint-disable-next-line @next/next/no-img-element -- the tutor-only homework image route, sized by CSS
        <img src={item.thumb} alt="" className="v2-mat-cover" loading="lazy" />
      ) : (
        // The kind's own colour, with the material's own name as the cover.
        <span className={`v2-mat-cover v2-mat-hero v2-mat-c-${item.category}`} aria-hidden>
          <span>{item.title}</span>
        </span>
      )}
      <div className="stack-sm p-3">
        {edit.editing ? (
          <RenameForm item={item} edit={edit} />
        ) : (
          <Open item={item} className="block font-semibold underline-offset-2 hover:underline">
            {item.title}
          </Open>
        )}
        <span className="block t-caption t-muted">
          {DATE.format(new Date(item.date))} · {item.kind}
          {item.original && ` · was “${item.original}”`}
        </span>
        {edit.error && <span className="block t-small text-warn">{edit.error}</span>}
        {edit.reusing && <ReuseForm item={item} edit={edit} />}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <State item={item} />
          <span className="flex items-center gap-2">
            <Preview item={item} />
            <Actions item={item} edit={edit} />
          </span>
        </div>
      </div>
    </li>
  );
}
