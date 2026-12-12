import type { Resource } from "./types";

/**
 * The Resources page as one list (UI/UX V2, prototype 14): which tab a
 * resource is on, what kind it is to the eye, and the search. No imports
 * beyond types, so the browser can filter with it too. One entry is one
 * resource with all its versions, newest first.
 */

type Rev = Pick<Resource, "title" | "kind" | "sourceKind" | "edition" | "unit" | "resourceNotes" | "createdAt" | "archivedAt"> & {
  book?: { author?: string };
};

export type ResourceType = "file" | "book" | "video";

export const RESOURCE_TYPES: { id: ResourceType | "all"; label: string }[] = [
  { id: "all", label: "All" },
  { id: "file", label: "Files" },
  { id: "book", label: "Books" },
  { id: "video", label: "Videos" },
];

export function resourceType(r: Pick<Resource, "sourceKind">): ResourceType {
  return r.sourceKind === "book" ? "book" : r.sourceKind === "video" ? "video" : "file";
}

/** A picture for the row: what the thing is, not a preview of it. */
export function resourceIcon(r: Pick<Resource, "sourceKind" | "kind">): string {
  if (r.sourceKind === "video") return "▶️";
  if (r.sourceKind === "book") return "📗";
  if (r.kind === "textbook") return "📘";
  if (r.kind === "worksheet") return "📝";
  if (r.kind === "curriculum") return "🗂️";
  return "📄";
}

export type ResourceSort = "recent" | "name";

export function filterResources<T extends Rev>(
  families: T[][],
  opts: { archived: boolean; query?: string; type?: ResourceType | "all"; sort?: ResourceSort },
): T[][] {
  const q = opts.query?.trim().toLowerCase() ?? "";
  return families
    .filter((revs) => Boolean(revs[0].archivedAt) === opts.archived)
    .filter((revs) => !opts.type || opts.type === "all" || resourceType(revs[0]) === opts.type)
    .filter((revs) => {
      if (!q) return true;
      const r = revs[0];
      return [r.title, r.edition, r.unit, r.resourceNotes, r.book?.author].filter(Boolean).join(" ").toLowerCase().includes(q);
    })
    .sort((a, b) =>
      opts.sort === "name" ? a[0].title.localeCompare(b[0].title) : b[0].createdAt.localeCompare(a[0].createdAt),
    );
}
