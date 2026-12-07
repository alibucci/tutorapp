import { createHash, randomUUID } from "crypto";
import { agencyScopeOf } from "./agency";
import { extractResource, sniffResource } from "./resourceFiles";
import { groundingFor, isIncluded, withDeletedSource, type Grounding, type GroundingDoc } from "./resourceGrounding";
import {
  getGroup,
  getResource,
  getStudent,
  listAllResources,
  listPlans,
  listResources,
  listStudents,
  listTutors,
  readResourceText,
  removeResourceContent,
  saveResource,
  updatePlan,
  updateResource,
  withResourceLock,
} from "./store";
import { resourcesOpenTo } from "./tutorList";
import {
  RESOURCE_KINDS,
  type BookMeta,
  type CardResource,
  type LessonPlan,
  type PlanCard,
  type Resource,
  type ResourceKind,
  type ResourceScope,
  type ResourceUse,
  type VideoMeta,
} from "./types";

/**
 * The tutor's resource library (F09): uploaded textbooks, worksheets and
 * curricula, who may use them, their revisions, and their removal.
 *
 * There is one authority for a resource: its record here. Homework pictures
 * (data/images) and slide pictures (data/plan-images) stay what they are -
 * pictures made for one lesson - and are not resources.
 *
 * Access is the owner's only. A resource scoped to a group or a child is
 * offered only on that group's or that child's plan. An archived one is
 * neither offered nor used; a deleted one is gone, file and text.
 */

export { resourcesOpenTo };

/** Per tutor: enough for a shelf of textbooks, not enough to fill the server's disk. */
export const TUTOR_RESOURCE_MAX = 300;
export const TUTOR_BYTES_MAX = 1024 * 1024 * 1024;
/** Resources on one lesson card. */
export const CARD_RESOURCES_MAX = 5;

const TEXT_MAX = { title: 120, edition: 60, unit: 120, source: 160 } as const;

// ---------------------------------------------------------------------------
// The rules, pure
// ---------------------------------------------------------------------------

/** The tutor's own, and not deleted. Everything else is "not found" - never "not yours". */
export function ownResource(r: Resource | null | undefined, tutorId: string): r is Resource {
  return Boolean(r && r.tutorId === tutorId && !r.deletedAt);
}

/** Whether a resource's scope covers a plan: the tutor's whole library, or this plan's group or child. */
export function scopeFits(scope: ResourceScope, plan: Pick<LessonPlan, "tutorId" | "studentId" | "groupId">): boolean {
  if (scope.kind === "tutor") return scope.id === plan.tutorId;
  if (scope.kind === "group") return Boolean(plan.groupId) && plan.groupId === scope.id;
  return Boolean(plan.studentId) && plan.studentId === scope.id;
}

/** Offered for this plan and used by its builds: owned, in scope, not archived, not deleted. */
export function usableFor(r: Resource | null | undefined, plan: Pick<LessonPlan, "tutorId" | "studentId" | "groupId">): r is Resource {
  return ownResource(r, plan.tutorId) && !r.archivedAt && scopeFits(r.scope, plan);
}

/** The newest revision of each book, from a list of one tutor's resources. */
export function latestRevisions(rows: Resource[]): Resource[] {
  const best = new Map<string, Resource>();
  for (const r of rows) {
    const now = best.get(r.family);
    if (!now || r.revision > now.revision) best.set(r.family, r);
  }
  return rows.filter((r) => best.get(r.family) === r);
}

// ---------------------------------------------------------------------------
// Agency-shared resources (F17-T04)
// ---------------------------------------------------------------------------

/**
 * What the precedent is, said where a shared resource is offered. A shared
 * resource is an additive suggestion: it may be used on top of a lesson, but
 * it never replaces the tutor's plan, an approved mandatory objective, a
 * student's own requirements, or the tutor's and student's personalization.
 * A formal per-agency policy editor is a documented gap, not invented here.
 */
export const SHARED_RESOURCE_NOTE =
  "Shared with your agency. A shared resource is an additive suggestion: it can be added on top of a lesson, but it never overrides your plan, an approved mandatory objective, a student's specific requirements, or your and the student's personalization.";

/**
 * A shared resource on another tutor's card is only ever a supplement: it
 * never becomes the basis of the lesson and cannot be made mandatory for one
 * activity either. Any role the card asked for is replaced here, at attach
 * time and again at build time - never silently honoured.
 */
export function sharedAttachment(a: CardResource): CardResource {
  const { blocks: _blocks, ...rest } = a;
  void _blocks;
  return { ...rest, use: "supplement" };
}

/**
 * What one of this agency's other active tutors has shared: the same records,
 * never copies. Empty while the feature is off, the viewer has no open agency,
 * or the owner has left/suspended or archived the resource. The owner's own
 * resources are not in the pool - they come from their own library, so nothing
 * is listed twice.
 */
export type AgencySharedPool = { agencyId: string; rows: Resource[] };

export async function agencySharedPool(tutorId: string): Promise<AgencySharedPool | null> {
  const agencyId = await agencyScopeOf(tutorId);
  if (!agencyId) return null;
  const members = new Set((await listTutors()).filter((t) => t.agencyId === agencyId && t.active).map((t) => t.id));
  const rows = (await listAllResources()).filter(
    (r) =>
      r.agencyId === agencyId &&
      r.tutorId !== tutorId &&
      members.has(r.tutorId) &&
      r.scope.kind === "tutor" &&
      !r.deletedAt &&
      !r.archivedAt,
  );
  return { agencyId, rows };
}

/**
 * The tutor's own library plus what their agency shares with them, newest
 * first. The one record is the same resource: no duplicate, no second file
 * store. While AGENCY_TENANTS is off this is exactly `libraryOf`.
 */
export async function visibleLibraryOf(tutorId: string): Promise<Resource[]> {
  const own = await libraryOf(tutorId);
  const shared = await agencySharedPool(tutorId);
  if (!shared?.rows.length) return own;
  return [...own, ...shared.rows].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

/**
 * Whether a resource may be attached to this plan: the tutor's own in scope,
 * or one shared to their open agency (`sharedIds` comes from agencySharedPool).
 * Synchronous and pure so the build and the attach route use the same rule.
 */
export function usableByPlan(
  r: Resource | null | undefined,
  plan: Pick<LessonPlan, "tutorId" | "studentId" | "groupId">,
  sharedIds: ReadonlySet<string> = new Set(),
): r is Resource {
  if (!r || r.deletedAt || r.archivedAt) return false;
  if (r.tutorId === plan.tutorId) return scopeFits(r.scope, plan);
  return r.scope.kind === "tutor" && sharedIds.has(r.id);
}

/** Activities one attachment may name a role for: more than any outline has. */
export const BLOCK_ROLES_MAX = 24;

function isUse(v: unknown): v is ResourceUse {
  return v === "mandatory" || v === "optional" || v === "supplement" || v === "excluded";
}

/**
 * A card's attachments, checked: known shape, no repeats, at most
 * CARD_RESOURCES_MAX. Each may carry its role in single activities
 * (`blocks`, by activity id); one the same as its card-wide role says
 * nothing and is dropped. An attachment without `blocks` is exactly what it
 * was before per-activity roles existed.
 */
export function cleanAttachments(raw: unknown): CardResource[] | null {
  if (!Array.isArray(raw)) return null;
  const out: CardResource[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") return null;
    const { id, use, pages, blocks } = item as Record<string, unknown>;
    if (typeof id !== "string" || !/^[A-Za-z0-9_-]{1,80}$/.test(id)) return null;
    if (!isUse(use)) return null;
    if (pages !== undefined && (typeof pages !== "string" || pages.length > 60)) return null;
    let roles: Record<string, ResourceUse> | undefined;
    if (blocks !== undefined && blocks !== null) {
      if (typeof blocks !== "object" || Array.isArray(blocks)) return null;
      const entries = Object.entries(blocks as Record<string, unknown>);
      if (entries.length > BLOCK_ROLES_MAX) return null;
      for (const [activity, role] of entries) {
        if (!/^[A-Za-z0-9_-]{1,40}$/.test(activity) || !isUse(role)) return null;
        if (role !== use) (roles ??= {})[activity] = role;
      }
    }
    if (out.some((o) => o.id === id)) continue;
    const p = typeof pages === "string" ? pages.trim() : "";
    out.push({ id, use, ...(p && { pages: p }), ...(roles && { blocks: roles }) });
  }
  return out.length > CARD_RESOURCES_MAX ? null : out;
}

/**
 * Per-activity roles kept only for activities the card's outline has now:
 * a role for an activity that is gone would only confuse the next build.
 * Without an outline there are no activities to name, so none are kept.
 */
export function blocksFor(a: CardResource, activityIds: string[]): CardResource {
  if (!a.blocks) return a;
  const kept = Object.fromEntries(Object.entries(a.blocks).filter(([id]) => activityIds.includes(id)));
  const { blocks: _gone, ...rest } = a;
  void _gone;
  return Object.keys(kept).length ? { ...rest, blocks: kept } : rest;
}

export type ResourceMeta = {
  title: string;
  kind: ResourceKind;
  edition?: string;
  unit?: string;
  source?: string;
};

/** The tutor's metadata, trimmed and checked. Null where something required is missing or wrong. */
export function cleanMeta(raw: Record<string, unknown>, partial = false): Partial<ResourceMeta> | null {
  const out: Partial<ResourceMeta> = {};
  const text = (key: keyof typeof TEXT_MAX) => {
    const v = raw[key];
    if (v === undefined) return undefined;
    if (typeof v !== "string") return null;
    return v.trim().slice(0, TEXT_MAX[key]);
  };
  const title = text("title");
  if (title === null || (!partial && !title) || (partial && title === "")) return null;
  if (title) out.title = title;
  const kind = raw.kind;
  if (kind !== undefined) {
    if (typeof kind !== "string" || !(RESOURCE_KINDS as readonly string[]).includes(kind)) return null;
    out.kind = kind as ResourceKind;
  } else if (!partial) out.kind = "other";
  for (const key of ["edition", "unit", "source"] as const) {
    const v = text(key);
    if (v === null) return null;
    // An emptied field is cleared, not kept.
    if (v !== undefined) out[key] = v || undefined;
  }
  return out;
}

// ---------------------------------------------------------------------------
// Scope: only the tutor's own group or child
// ---------------------------------------------------------------------------

/** A scope the tutor may set: their library, or one of their own groups or children. */
export async function checkScope(tutorId: string, raw: { kind?: unknown; id?: unknown }): Promise<ResourceScope | null> {
  const kind = raw.kind ?? "tutor";
  if (kind === "tutor") return { kind: "tutor", id: tutorId };
  if (typeof raw.id !== "string") return null;
  if (kind === "group") {
    const g = await getGroup(raw.id);
    return g && g.tutorId === tutorId ? { kind: "group", id: g.id } : null;
  }
  if (kind === "student") {
    const s = await getStudent(raw.id);
    return s && s.tutorId === tutorId ? { kind: "student", id: s.id } : null;
  }
  return null;
}

// ---------------------------------------------------------------------------
// Upload
// ---------------------------------------------------------------------------

export type AddResult =
  | { ok: true; resource: Resource; duplicate: boolean; notes: string[] }
  | { ok: false; status: number; error: string };

/**
 * Keep an uploaded file: checked by its bytes, read for text, stored. The
 * same file again (same bytes) is the resource already there - said, not
 * stored twice. `replaces` makes it the next revision of that book; the old
 * one stays readable.
 */
export async function addResource(input: {
  tutorId: string;
  bytes: Uint8Array;
  name: string;
  meta: ResourceMeta;
  scope: ResourceScope;
  rightsConfirmed: boolean;
  replaces?: string;
}): Promise<AddResult> {
  if (!input.rightsConfirmed) {
    return { ok: false, status: 400, error: "Confirm that you may use this material for your teaching." };
  }
  const sniffed = sniffResource(input.bytes, input.name);
  if (!sniffed.ok) return sniffed;
  const hash = createHash("sha256").update(input.bytes).digest("hex");

  // The same file again: answered before the slow reading, and again under the lock below.
  const same = (rows: Resource[]) => rows.find((r) => r.hash === hash && !r.deletedAt);
  const already = same(await listResources(input.tutorId));
  if (already) return { ok: true, resource: already, duplicate: true, notes: [] };

  let previous: Resource | null = null;
  if (input.replaces) {
    previous = await getResource(input.replaces);
    if (!ownResource(previous, input.tutorId)) return { ok: false, status: 404, error: "No such resource." };
  }

  const started = performance.now();
  const extracted = await extractResource(sniffed.format, input.bytes);
  if ("error" in extracted) return { ok: false, status: 422, error: extracted.error };
  const ms = Math.round(performance.now() - started);

  return withResourceLock(input.tutorId, async (): Promise<AddResult> => {
    const mine = await listResources(input.tutorId);
    const dup = same(mine);
    if (dup) return { ok: true, resource: dup, duplicate: true, notes: [] };
    const live = mine.filter((r) => !r.deletedAt);
    if (live.length >= TUTOR_RESOURCE_MAX) {
      return { ok: false, status: 409, error: `Your library holds ${TUTOR_RESOURCE_MAX} files at most. Delete ones you no longer use first.` };
    }
    if (live.reduce((n, r) => n + r.size, 0) + input.bytes.length > TUTOR_BYTES_MAX) {
      return { ok: false, status: 409, error: "Your library is full (1 GB). Delete files you no longer use first." };
    }
    const id = randomUUID();
    const family = previous?.family ?? id;
    const revision = previous ? Math.max(...mine.filter((r) => r.family === family).map((r) => r.revision)) + 1 : 1;
    const read = extracted.pages.length ? extracted.pages.filter((p) => p.read).length : extracted.chunks.length ? 1 : 0;
    const total = extracted.pages.length || 1;
    const now = new Date().toISOString();
    const resource: Resource = {
      id,
      tutorId: input.tutorId,
      scope: input.scope,
      title: input.meta.title,
      kind: input.meta.kind,
      ...(input.meta.edition && { edition: input.meta.edition }),
      ...(input.meta.unit && { unit: input.meta.unit }),
      ...(input.meta.source && { source: input.meta.source }),
      rightsConfirmedAt: now,
      family,
      revision,
      hash,
      mime: sniffed.mime,
      format: sniffed.format,
      size: input.bytes.length,
      pages: extracted.pageCount,
      text: read === 0 || !extracted.chunks.length ? "none" : read < total ? "partial" : "ok",
      fileName: `${id}.${sniffed.ext}`,
      originalName: input.name.replace(/[\u0000-\u001f\u007f/\\]/g, "").slice(0, 120) || undefined,
      createdAt: now,
    };
    await saveResource(resource, input.bytes, {
      resourceId: id,
      extractedAt: now,
      pages: extracted.pages,
      ...(extracted.pagesApprox && { pagesApprox: true }),
      chunks: extracted.chunks,
      notes: extracted.notes,
      ms,
    });
    return { ok: true, resource, duplicate: false, notes: extracted.notes };
  });
}

// ---------------------------------------------------------------------------
// Metadata-only resources: a physical book or a video link (F09-T06)
// ---------------------------------------------------------------------------

const BOOK_TEXT_MAX = { author: 120, isbn: 32, range: 80, publisherUrl: 300 } as const;
const VIDEO_TEXT_MAX = { url: 300, range: 60 } as const;
const TUTOR_NOTES_MAX = 600;

/** The tutor's book details, trimmed and checked. Null where something is the wrong shape. */
export function cleanBookMeta(raw: Record<string, unknown>): BookMeta | null {
  const out: BookMeta = {};
  for (const key of ["author", "isbn", "range", "publisherUrl"] as const) {
    const v = raw[key];
    if (v === undefined || v === "") continue;
    if (typeof v !== "string") return null;
    const trimmed = v.trim().slice(0, BOOK_TEXT_MAX[key]);
    // publisherUrl isn't shown as a link today, but validate it now so a bad
    // scheme (javascript:, data:) can never become clickable once it is.
    if (key === "publisherUrl") {
      try {
        if (!["http:", "https:"].includes(new URL(trimmed).protocol)) continue;
      } catch {
        continue;
      }
    }
    out[key] = trimmed;
  }
  return out;
}

/** The tutor's video link, trimmed and checked. Null when the link is missing or the wrong shape. */
export function cleanVideoMeta(raw: Record<string, unknown>): VideoMeta | null {
  const url = raw.url;
  if (typeof url !== "string" || !url.trim()) return null;
  let parsed: URL;
  try {
    parsed = new URL(url.trim());
  } catch {
    return null;
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return null;
  const platform = raw.platform;
  const out: VideoMeta = { url: url.trim().slice(0, VIDEO_TEXT_MAX.url) };
  if (platform === "YouTube" || platform === "Bilibili" || platform === "other") out.platform = platform;
  const range = raw.range;
  if (typeof range === "string" && range.trim()) out.range = range.trim().slice(0, VIDEO_TEXT_MAX.range);
  return out;
}

export type MetadataInput = {
  tutorId: string;
  sourceKind: "book" | "video";
  meta: ResourceMeta;
  book?: BookMeta;
  video?: VideoMeta;
  resourceNotes?: string;
  scope: ResourceScope;
  rightsConfirmed: boolean;
};

/**
 * Register a physical book or a video link: no file, no text extraction -
 * title, author and the tutor's own notes only (F09-T06). Never the book's
 * or the video's actual contents: a lesson built from one is told to refer
 * to it, never to invent what it says (resourceGrounding.ts, character.ts).
 *
 * The same family/revision/scope/limits machinery as an uploaded file, so
 * the rest of F09 (the picker, attaching it to a card, deleting it) needs
 * no special case for where a resource's text came from.
 */
export async function addMetadataResource(input: MetadataInput): Promise<AddResult> {
  if (!input.rightsConfirmed) {
    return { ok: false, status: 400, error: "Confirm that you own this book or chose this video yourself." };
  }
  if (input.sourceKind === "video" && !input.video?.url) {
    return { ok: false, status: 400, error: "Add the video's link." };
  }
  // Without an ISBN, two different books that happen to share a title would
  // otherwise merge into one resource - fold in the author too.
  const canonical =
    input.sourceKind === "book"
      ? `book:${input.book?.isbn || `${input.meta.title}|${input.book?.author ?? ""}`}`
      : `video:${input.video?.url}`;
  const hash = createHash("sha256").update(`${input.tutorId}:${canonical}`).digest("hex");
  // A book saved before the author joined the key still carries that older,
  // title-only hash. Recognise it too, so adding the same book again finds
  // it instead of making a duplicate - no migration of old rows needed.
  const legacyHash =
    input.sourceKind === "book" && !input.book?.isbn
      ? createHash("sha256").update(`${input.tutorId}:book:${input.meta.title}`).digest("hex")
      : null;
  // The legacy hash is title-only by definition - it predates the author
  // joining the key - so a row found only through it still needs its
  // author checked by hand, or two different books sharing a title would
  // wrongly collapse into one (H113).
  const sameAuthor = (r: Resource) => (r.book?.author ?? "") === (input.book?.author ?? "");
  const same = (rows: Resource[]) =>
    rows.find(
      (r) => !r.deletedAt && (r.hash === hash || (legacyHash !== null && r.hash === legacyHash && r.sourceKind === "book" && sameAuthor(r))),
    );
  const already = same(await listResources(input.tutorId));
  if (already) return { ok: true, resource: already, duplicate: true, notes: [] };

  return withResourceLock(input.tutorId, async (): Promise<AddResult> => {
    const mine = await listResources(input.tutorId);
    const dup = same(mine);
    if (dup) return { ok: true, resource: dup, duplicate: true, notes: [] };
    const live = mine.filter((r) => !r.deletedAt);
    if (live.length >= TUTOR_RESOURCE_MAX) {
      return { ok: false, status: 409, error: `Your library holds ${TUTOR_RESOURCE_MAX} resources at most. Delete ones you no longer use first.` };
    }
    const id = randomUUID();
    const now = new Date().toISOString();
    const resource: Resource = {
      id,
      tutorId: input.tutorId,
      scope: input.scope,
      title: input.meta.title,
      kind: input.meta.kind,
      ...(input.meta.edition && { edition: input.meta.edition }),
      ...(input.meta.unit && { unit: input.meta.unit }),
      ...(input.meta.source && { source: input.meta.source }),
      sourceKind: input.sourceKind,
      ...(input.book && { book: input.book }),
      ...(input.video && { video: input.video }),
      ...(input.resourceNotes && { resourceNotes: input.resourceNotes.trim().slice(0, TUTOR_NOTES_MAX) }),
      rightsConfirmedAt: now,
      family: id,
      revision: 1,
      hash,
      mime: "text/plain",
      format: "text",
      size: 0,
      pages: 0,
      text: "none",
      fileName: `${id}.txt`,
      createdAt: now,
    };
    // No contents to store: a placeholder file keeps saveResource/deleteResource's
    // own file handling (store.ts) the same for every resource, metadata-only or not.
    await saveResource(resource, new Uint8Array(0), { resourceId: id, extractedAt: now, pages: [], chunks: [], notes: [], ms: 0 });
    return { ok: true, resource, duplicate: false, notes: [] };
  });
}

// ---------------------------------------------------------------------------
// Listing and changing
// ---------------------------------------------------------------------------

/** The tutor's library: every revision not deleted, newest first. */
export async function libraryOf(tutorId: string): Promise<Resource[]> {
  return (await listResources(tutorId)).filter((r) => !r.deletedAt);
}

/**
 * What the picker offers on one plan: the newest revision of each usable
 * book, and an older revision where the card already has it attached (a
 * lesson built from the 1st edition stays on it until the tutor switches).
 * Agency-shared resources are offered too (F17-T04); the attach route and the
 * build keep them supplements only.
 */
export async function offeredFor(
  plan: Pick<LessonPlan, "tutorId" | "studentId" | "groupId">,
  attached: string[] = [],
): Promise<Resource[]> {
  const shared = await agencySharedPool(plan.tutorId);
  const sharedIds = new Set(shared?.rows.map((r) => r.id) ?? []);
  const usable = [...(await listResources(plan.tutorId)), ...(shared?.rows ?? [])].filter((r) => usableByPlan(r, plan, sharedIds));
  const latest = new Set(latestRevisions(usable));
  return usable.filter((r) => latest.has(r) || attached.includes(r.id));
}

/** Metadata, scope or archive. Null when it is not the tutor's. */
export async function changeResource(
  tutorId: string,
  id: string,
  change: Partial<ResourceMeta> & { scope?: ResourceScope; archived?: boolean },
): Promise<Resource | null> {
  const r = await getResource(id);
  if (!ownResource(r, tutorId)) return null;
  return updateResource(id, (current) => {
    if (!ownResource(current, tutorId)) return null;
    const patch: Partial<Resource> = { updatedAt: new Date().toISOString() };
    if (change.title !== undefined) patch.title = change.title;
    if (change.kind !== undefined) patch.kind = change.kind;
    for (const key of ["edition", "unit", "source"] as const) {
      if (key in change) patch[key] = change[key] || undefined;
    }
    if (change.scope) patch.scope = change.scope;
    if (change.archived !== undefined) patch.archivedAt = change.archived ? (current.archivedAt ?? new Date().toISOString()) : undefined;
    return patch;
  });
}

/**
 * Delete for good: the file and its text go, and the record keeps only a
 * marker (no title, no hash, no name) so a card that used it can say "Deleted
 * resource" rather than point at nothing. Cards stop attaching it; the
 * lessons already written from it stay the tutor's. Returns how many cards
 * were changed, or null when it is not the tutor's.
 */
export async function deleteResource(tutorId: string, id: string): Promise<{ cards: number } | null> {
  const r = await getResource(id);
  if (!ownResource(r, tutorId)) return null;
  const marked = await updateResource(id, (current) =>
    ownResource(current, tutorId)
      ? {
          title: "Deleted resource",
          edition: undefined,
          unit: undefined,
          source: undefined,
          originalName: undefined,
          // A deleted resource is nobody's to retrieve, and not the agency's.
          agencyId: undefined,
          sharedAt: undefined,
          sharedBy: undefined,
          hash: "",
          size: 0,
          pages: 0,
          text: "none",
          deletedAt: new Date().toISOString(),
        }
      : null,
  );
  if (!marked?.deletedAt) return null;
  await removeResourceContent(id, r.fileName);
  return { cards: await unlinkFromCards(tutorId, id) };
}

/** Every card of the tutor's that attached or quoted it: unattached, and its references relabelled. */
async function unlinkFromCards(tutorId: string, id: string): Promise<number> {
  let cards = 0;
  for (const plan of await listPlans(tutorId)) {
    if (!plan.cards.some((c) => c.resources?.some((a) => a.id === id) || c.sources?.some((s) => s.resourceId === id))) continue;
    await updatePlan(plan.id, (current) => ({
      cards: current.cards.map((c) => {
        const attached = c.resources?.some((a) => a.id === id);
        const quoted = c.sources?.some((s) => s.resourceId === id);
        if (!attached && !quoted) return c;
        cards += 1;
        const resources = c.resources?.filter((a) => a.id !== id);
        return { ...c, resources: resources?.length ? resources : undefined, sources: withDeletedSource(c.sources, id) };
      }),
    }));
  }
  return cards;
}

/**
 * Everything scoped to one child or group, deleted for good: called when the
 * child is deleted permanently (deleteRun.ts), so a worksheet kept for that
 * child does not outlive them.
 */
export async function deleteResourcesScopedTo(scope: ResourceScope): Promise<number> {
  const rows = (await listAllResources()).filter((r) => !r.deletedAt && r.scope.kind === scope.kind && r.scope.id === scope.id);
  for (const r of rows) await deleteResource(r.tutorId, r.id);
  return rows.length;
}

// ---------------------------------------------------------------------------
// Grounding a build
// ---------------------------------------------------------------------------

/**
 * The excerpts a card's build is given, and the references to record on it.
 * Undefined when the card has nothing attached or resources are not open to
 * the tutor: the prompts are then exactly what they were before F09.
 *
 * Every resource is checked again here, at build time: one archived, deleted,
 * re-scoped or someone else's since it was attached is not sent. Names of
 * all the tutor's children are taken out of the excerpts.
 *
 * An agency-shared resource (F17-T04) is sent only as a supplement, whatever
 * role the card stored: it is added on top and never becomes the basis of the
 * lesson or of one activity, so it cannot silently override the plan, an
 * approved mandatory objective, or the learner's personalization.
 */
export async function resourceContext(
  plan: Pick<LessonPlan, "tutorId" | "studentId" | "groupId">,
  card: Pick<PlanCard, "resources" | "topic" | "words" | "goal" | "brief" | "blueprint" | "carried">,
): Promise<Grounding | undefined> {
  // Excluded resources are not part of a build; with only those attached it is exactly as if nothing were.
  // One excluded for the card but given a role in an activity is still part of it.
  const attached = card.resources?.filter(isIncluded);
  if (!attached?.length || !(await resourcesOpenTo(plan.tutorId))) return undefined;
  const shared = await agencySharedPool(plan.tutorId);
  const sharedIds = new Set(shared?.rows.map((r) => r.id) ?? []);
  const docs: GroundingDoc[] = await Promise.all(
    attached.map(async (attach) => {
      const r = await getResource(attach.id);
      if (!r) return { attach, resource: null, text: null };
      const mine = r.tutorId === plan.tutorId && !r.deletedAt && !r.archivedAt && scopeFits(r.scope, plan);
      if (!mine && !sharedIds.has(r.id)) return { attach, resource: null, text: null };
      // The owner's own card role holds; another tutor's shared one is a supplement only.
      const effective = r.tutorId === plan.tutorId ? attach : sharedAttachment(attach);
      return { attach: effective, resource: r, text: await readResourceText(r.id) };
    }),
  );
  const names = [...(await listStudents(plan.tutorId, "active")), ...(await listStudents(plan.tutorId, "archived"))].map((s) => s.name);
  return groundingFor(docs, card, { names });
}
