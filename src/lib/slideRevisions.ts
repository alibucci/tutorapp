import { createHash, randomUUID } from "crypto";
import { canon } from "./slideEdit";
import { dropUnused } from "./planImages";
import { getCardRevisions, listPlanRevisions, updateCardRevisions } from "./store";
import type { HeldSlide, LessonMaterials, Sheet, Slide, VideoIdea } from "./types";
import { heldAfter, type OpIn } from "./slideSave";

/**
 * Kept versions of a lesson's slides (F06-T04, PE-06): earlier states of a
 * card's materials, taken at moments that matter, so a tutor can look back
 * and put one back. Approved in F06-T01: ten per lesson, never one per
 * keystroke. The version a lesson was taught from is kept for good (taughtAt)
 * and does not count against the ten.
 *
 * Only what the tutor sees and teaches from: slides, sheets and video ideas.
 * Never the children's answers, results or measurements, and never the slides
 * held aside (LessonMaterials.held). Stored apart from the plan, one file per
 * card (store.ts), and deleted with the card, the plan or the child.
 */

/** Unpinned versions kept per lesson; older ones go. */
export const REVISIONS_KEPT = 10;
/** Manual edits after at least this long without one keep the version they start from. */
export const EDIT_PAUSE_MS = 10 * 60_000;

/**
 * When the version was kept, which says what it is:
 * - built: the lesson as a build left it (pictures drawn);
 * - before-build: as it was just before a rebuild replaced it;
 * - before-ai: just before the tutor accepted an AI rewrite;
 * - before-fit: just before the app shortened slides that did not fit;
 * - before-edits: just before the tutor started editing after a pause;
 * - before-restore: just before an earlier version was put back;
 * - taught: as it was when a lesson was started from the card.
 */
export type RevisionWhy = "built" | "before-build" | "before-ai" | "before-fit" | "before-edits" | "before-restore" | "taught";

export type SlideRevision = {
  id: string;
  at: string;
  why: RevisionWhy;
  /** The content's fingerprint: the same lesson twice is kept once. */
  hash: string;
  /** First taught from at this time: kept for good, outside the ten. */
  taughtAt?: string;
  /** The lessons taught from it; a lesson deleted for good leaves the list. */
  lessonIds?: string[];
  slides: Slide[];
  sheets: Sheet[];
  videos: VideoIdea[];
  builtAt: string;
  blueprintVersion?: number;
};

/** A card's kept versions, newest first. */
export type CardRevisions = {
  /** The card's id. */
  id: string;
  planId: string;
  revisions: SlideRevision[];
  /** The tutor's last manual edit, to tell a pause from editing on. */
  lastEditAt?: string;
};

/** What of the materials a version keeps. */
function content(m: LessonMaterials) {
  return {
    slides: m.slides,
    sheets: m.sheets,
    videos: m.videos,
    builtAt: m.builtAt,
    ...(m.blueprintVersion !== undefined && { blueprintVersion: m.blueprintVersion }),
  };
}

/** The materials' fingerprint: slides, sheets and video ideas, keys in order. */
export function materialsHash(m: Pick<LessonMaterials, "slides" | "sheets" | "videos">): string {
  return createHash("sha256")
    .update(canon({ slides: m.slides, sheets: m.sheets, videos: m.videos }))
    .digest("base64url")
    .slice(0, 22);
}

export function isPinned(r: SlideRevision): boolean {
  return Boolean(r.taughtAt);
}

/**
 * The list with this state kept, and the versions it pushed out.
 *
 * - The same content as the newest version is not kept twice.
 * - Taught: the version with the same content, wherever it is, is pinned and
 *   names the lesson; otherwise a new pinned one.
 * - At most REVISIONS_KEPT unpinned versions; the oldest go.
 */
export function withRevision(
  list: readonly SlideRevision[],
  m: LessonMaterials,
  why: RevisionWhy,
  opts: { now: string; id?: string; lessonId?: string },
): { revisions: SlideRevision[]; dropped: SlideRevision[]; changed: boolean } {
  const hash = materialsHash(m);
  let revisions = [...list];
  if (why === "taught") {
    const at = revisions.findIndex((r) => r.hash === hash);
    if (at >= 0) {
      const r = revisions[at];
      const lessonIds = opts.lessonId && !r.lessonIds?.includes(opts.lessonId) ? [...(r.lessonIds ?? []), opts.lessonId] : r.lessonIds;
      if (r.taughtAt && lessonIds === r.lessonIds) return { revisions, dropped: [], changed: false };
      revisions[at] = { ...r, taughtAt: r.taughtAt ?? opts.now, ...(lessonIds && { lessonIds }) };
      return { revisions, dropped: [], changed: true };
    }
  } else if (revisions[0]?.hash === hash) {
    return { revisions, dropped: [], changed: false };
  }
  const fresh: SlideRevision = {
    id: opts.id ?? randomUUID(),
    at: opts.now,
    why,
    hash,
    ...(why === "taught" && { taughtAt: opts.now, ...(opts.lessonId && { lessonIds: [opts.lessonId] }) }),
    ...content(m),
  };
  revisions = [fresh, ...revisions];
  const dropped: SlideRevision[] = [];
  let unpinned = 0;
  revisions = revisions.filter((r) => {
    if (isPinned(r)) return true;
    unpinned += 1;
    if (unpinned <= REVISIONS_KEPT) return true;
    dropped.push(r);
    return false;
  });
  return { revisions, dropped, changed: true };
}

/** Whether a manual edit now starts after a pause, so the state it starts from is worth keeping. */
export function editStartsAfterPause(lastEditAt: string | undefined, now: string): boolean {
  if (!lastEditAt) return true;
  return Date.parse(now) - Date.parse(lastEditAt) >= EDIT_PAUSE_MS;
}

/**
 * Whether a batch of the workspace's operations accepts an AI proposal: it
 * brings in a slide the AI proposed and the lesson held aside (F06-T03).
 */
export function acceptsProposal(ops: readonly OpIn[], held: readonly HeldSlide[] | undefined): boolean {
  const proposed = new Set((held ?? []).filter((h) => h.why === "proposed").map((h) => h.slide.id));
  return ops.some((op) => op.op === "add" && op.id !== undefined && proposed.has(op.id));
}

/** The list without these lessons, which were deleted for good. Taught versions stay pinned. */
export function withoutLessons(list: readonly SlideRevision[], gone: ReadonlySet<string>): SlideRevision[] | null {
  if (!list.some((r) => r.lessonIds?.some((id) => gone.has(id)))) return null;
  return list.map((r) => {
    if (!r.lessonIds?.some((id) => gone.has(id))) return r;
    const lessonIds = r.lessonIds.filter((id) => !gone.has(id));
    const out = { ...r, lessonIds };
    if (!lessonIds.length) delete (out as Partial<SlideRevision>).lessonIds;
    return out;
  });
}

/** What the editor's Versions panel shows of a version: never its slides, which the preview draws. */
export type VersionSummary = {
  id: string;
  at: string;
  why: RevisionWhy;
  /** Kept for good: a lesson was taught from it. */
  taughtAt?: string;
  /** Its slides' ids, in order: the preview steps through them. */
  slideIds: string[];
  /** The first slides' titles, to tell versions apart. */
  titles: string[];
  /** The same as the lesson is now. */
  current: boolean;
};

export function summaries(list: readonly SlideRevision[], now: LessonMaterials | undefined): VersionSummary[] {
  const hash = now ? materialsHash(now) : undefined;
  return list.map((r) => ({
    id: r.id,
    at: r.at,
    why: r.why,
    ...(r.taughtAt && { taughtAt: r.taughtAt }),
    slideIds: r.slides.map((s) => s.id),
    titles: r.slides
      .map((s) => s.title)
      .filter(Boolean)
      .slice(0, 3),
    current: r.hash === hash,
  }));
}

/** The materials with a version's slides, sheets and video ideas in place of the lesson's own. */
export function withVersion(m: LessonMaterials, v: SlideRevision): LessonMaterials {
  const out: LessonMaterials = { ...m, slides: v.slides, sheets: v.sheets, videos: v.videos, builtAt: v.builtAt };
  if (v.blueprintVersion === undefined) delete out.blueprintVersion;
  else out.blueprintVersion = v.blueprintVersion;
  return out;
}

/**
 * The lesson with an earlier version put back (F06-T04). Its slides come
 * back exactly as kept - ids, quizzes with their own id and version, so
 * answers given on them still point at them, and pictures. Slides of the
 * lesson as it is that the version does not have are held aside like any
 * slide taken out, so Undo in the editor can bring one back.
 */
export function restoredMaterials(m: LessonMaterials, v: SlideRevision, at: string): LessonMaterials {
  const next = withVersion(m, v);
  const inVersion = new Set(v.slides.map((s) => s.id));
  const out = m.slides.filter((s) => !inVersion.has(s.id)).map((slide) => ({ why: "removed" as const, at, slide }));
  return { ...next, held: heldAfter(m.held, out, next.slides) };
}

// ---------------------------------------------------------------------------
// Keeping a version (after the plan's own write, under the versions' lock)
// ---------------------------------------------------------------------------

/**
 * Keep this state of a card's materials. Never fails the change it follows:
 * a version that could not be kept is said in the log. Pictures only the
 * pushed-out versions showed are deleted, as any other unused picture.
 */
export async function keepVersion(
  ref: { tutorId: string; planId: string; cardId: string },
  m: LessonMaterials | undefined,
  why: RevisionWhy,
  opts: { lessonId?: string; edit?: boolean } = {},
): Promise<void> {
  if (!m?.slides.length) return;
  try {
    const now = new Date().toISOString();
    let dropped: SlideRevision[] = [];
    await updateCardRevisions(ref.planId, ref.cardId, (current) => {
      const next = withRevision(current.revisions, m, why, { now, lessonId: opts.lessonId });
      dropped = next.dropped;
      if (!next.changed && !opts.edit) return null;
      return { ...current, revisions: next.revisions, ...(opts.edit && { lastEditAt: now }) };
    });
    if (dropped.length) {
      await dropUnused(ref.tutorId, {
        slides: dropped.flatMap((r) => r.slides),
        sheets: dropped.flatMap((r) => r.sheets),
        videos: [],
        builtAt: "",
      });
    }
  } catch (e) {
    console.error(`[revisions] ${why} ${ref.cardId}`, e);
  }
}

/**
 * Before a manual edit: the state it starts from is kept when the tutor
 * starts again after a pause (EDIT_PAUSE_MS), and the edit time is noted
 * either way. Continuous editing keeps one version, not one per save.
 */
export async function keepBeforeEdits(ref: { tutorId: string; planId: string; cardId: string }, before: LessonMaterials | undefined) {
  if (!before?.slides.length) return;
  const current = await getCardRevisions(ref.planId, ref.cardId);
  const now = new Date().toISOString();
  if (editStartsAfterPause(current?.lastEditAt, now)) {
    await keepVersion(ref, before, "before-edits", { edit: true });
  } else {
    await updateCardRevisions(ref.planId, ref.cardId, (c) => ({ ...c, lastEditAt: now })).catch((e) =>
      console.error(`[revisions] edit time ${ref.cardId}`, e),
    );
  }
}

/**
 * Lessons deleted for good leave the taught versions that named them; the
 * versions stay, still pinned. Returns how many lessons' versions changed.
 */
export async function forgetLessons(planIds: readonly string[], gone: ReadonlySet<string>): Promise<number> {
  if (!gone.size) return 0;
  let changed = 0;
  for (const planId of planIds) {
    for (const kept of await listPlanRevisions(planId)) {
      if (!withoutLessons(kept.revisions, gone)) continue;
      await updateCardRevisions(planId, kept.id, (current) => {
        const revisions = withoutLessons(current.revisions, gone);
        return revisions ? { ...current, revisions } : null;
      });
      changed += 1;
    }
  }
  return changed;
}
