/**
 * The shape of a learner's materials list and its filters (materials.ts
 * builds it). Kept apart with no imports, so the browser's list can use it
 * without the server's records code coming along.
 */

export const MATERIAL_CATEGORIES = [
  { id: "lesson", label: "Lessons" },
  { id: "homework", label: "Homework" },
  { id: "review", label: "Smart Review" },
  { id: "summary", label: "Summaries" },
  { id: "report", label: "Parent reports" },
] as const;

export type MaterialCategory = (typeof MATERIAL_CATEGORIES)[number]["id"];

/** The app's colours for a state: amber waits for the tutor, green is done, the rest is quiet. */
export type MaterialTone = "warn" | "done" | "info" | "quiet";

export type MaterialItem = {
  /** Unique within the list: the category and the record's id. */
  key: string;
  category: MaterialCategory;
  title: string;
  /** ISO: when it was made or, for a weekly note, the week's start. */
  date: string;
  /** What it is, in the tutor's words: "online", "extra homework", "7 – 13 Dec". */
  kind: string;
  state: { text: string; tone: MaterialTone };
  /** Where it is opened and worked on. */
  href: string;
  /** The homework as the learner sees it, where there is something to see. */
  preview?: string;
  /** The homework's picture, through the tutor-only image route. */
  thumb?: string;
  /** The lesson it came from, for grouping. */
  lessonId?: string;
  /** Lower-case words the search looks through: title, topics, kind. */
  search: string;
  /** Archived from the list by the tutor; shown only under Archived. */
  archived?: boolean;
  /** The record's own title, when the tutor named it differently here. */
  original?: string;
  /** A lesson taught from a plan: the plan lesson it can be copied from for someone else. */
  reuse?: { planId: string; cardId: string };
};

/** Another learner's or group's open plan a lesson can be copied into. */
export type ReuseTarget = { planId: string; name: string };

/** A material's key back into its record: "homework:<lesson id>", "report:<report id>". */
export function parseMaterialKey(key: string): { category: MaterialCategory; id: string } | null {
  const at = key.indexOf(":");
  const category = key.slice(0, at);
  const id = key.slice(at + 1);
  if (at < 1 || !id || !MATERIAL_CATEGORIES.some((c) => c.id === category)) return null;
  return { category: category as MaterialCategory, id };
}

/** The longest name a tutor may give a material. */
export const MATERIAL_TITLE_MAX = 120;

/** The new meta from the old and the request: a name ("" or null clears it), archived or not. */
export function nextMaterialMeta(current: { title?: string; archivedAt?: string } | undefined, change: { title?: string | null; archived?: boolean }, at: string): { title?: string; archivedAt?: string } {
  const next: { title?: string; archivedAt?: string } = { ...current };
  if (change.title !== undefined) {
    const title = (change.title ?? "").trim().slice(0, MATERIAL_TITLE_MAX);
    if (title) next.title = title;
    else delete next.title;
  }
  if (change.archived === true) next.archivedAt = current?.archivedAt ?? at;
  if (change.archived === false) delete next.archivedAt;
  return next;
}

export type MaterialSort = "newest" | "oldest" | "name";

/** The list as the tutor asked for it: one category or all, a search, an order. */
export function filterMaterials(
  items: MaterialItem[],
  opts: { category?: MaterialCategory | "all"; query?: string; needsYou?: boolean; sort?: MaterialSort; archived?: boolean },
): MaterialItem[] {
  const q = (opts.query ?? "").trim().toLowerCase().split(/\s+/).filter(Boolean);
  const shown = items.filter(
    (i) =>
      // The archive is its own shelf: what is archived is only there.
      Boolean(i.archived) === Boolean(opts.archived) &&
      (!opts.category || opts.category === "all" || i.category === opts.category) &&
      (!opts.needsYou || i.state.tone === "warn") &&
      q.every((w) => i.search.includes(w)),
  );
  if (opts.sort === "oldest") return [...shown].sort((a, b) => a.date.localeCompare(b.date) || a.key.localeCompare(b.key));
  if (opts.sort === "name") return [...shown].sort((a, b) => a.title.localeCompare(b.title) || b.date.localeCompare(a.date));
  return shown;
}
