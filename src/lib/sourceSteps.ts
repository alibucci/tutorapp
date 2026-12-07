import { randomUUID } from "crypto";
import { usableFor } from "./resources";
import { getResource } from "./store";
import type { HomeworkReading, LessonPlan, PlanSourceStep, Resource, SourceBasis, SourceStep } from "./types";

/**
 * A plan's way through books and videos (D33, F09-T06), and the reading or
 * watching task a homework can carry from it (D34).
 *
 * A step names a section of a book or a segment of a video in the tutor's
 * words, in the tutor's order, with a stable id. It never holds the book's
 * or the video's contents: a book or video kept as details stays details
 * ("details"), and only a file the tutor uploaded with the right to use it
 * has text the app can quote ("excerpt"). The two are always said apart.
 *
 * Nothing here is sent to a model.
 */

/** Steps on one plan: a long series of books, chapter by chapter. */
export const SOURCE_STEPS_MAX = 80;
const PART_MAX = 80;
const NOTE_MAX = 300;
const STEP_ID = /^st_[A-Za-z0-9-]{6,40}$/;

export function newStepId(): string {
  return `st_${randomUUID()}`;
}

/** What the app holds of a resource: its details only, or text it may quote. */
export function basisOf(r: Pick<Resource, "sourceKind" | "text">): SourceBasis {
  if (r.sourceKind === "book" || r.sourceKind === "video") return "details";
  return r.text === "none" ? "details" : "excerpt";
}

export function kindOf(r: Pick<Resource, "sourceKind">): HomeworkReading["kind"] {
  return r.sourceKind === "book" || r.sourceKind === "video" ? r.sourceKind : "file";
}

/** A video's own link, only when it is plainly http or https. */
export function safeUrl(url: string | undefined): string | undefined {
  if (!url) return undefined;
  try {
    const u = new URL(url);
    return u.protocol === "https:" || u.protocol === "http:" ? u.toString() : undefined;
  } catch {
    return undefined;
  }
}

function text(v: unknown, max: number): string | null | undefined {
  if (v === undefined || v === null) return undefined;
  if (typeof v !== "string") return null;
  return v.replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, max);
}

/**
 * The tutor's steps, checked, in the order given. A step that already exists
 * keeps its id and its createdAt; one without an id (or with an id the plan
 * never had) gets a new one, so an id can't be made up or moved onto another
 * step. Null when anything is the wrong shape.
 */
export function cleanSteps(raw: unknown, existing: SourceStep[] = [], cardIds: string[] = []): SourceStep[] | null {
  if (!Array.isArray(raw) || raw.length > SOURCE_STEPS_MAX) return null;
  const known = new Map(existing.map((s) => [s.id, s]));
  const used = new Set<string>();
  const out: SourceStep[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") return null;
    const r = item as Record<string, unknown>;
    if (typeof r.resourceId !== "string" || !/^[A-Za-z0-9_-]{1,80}$/.test(r.resourceId)) return null;
    const part = text(r.part, PART_MAX);
    if (!part) return null;
    const note = text(r.note, NOTE_MAX);
    if (note === null) return null;
    if (r.cardId !== undefined && r.cardId !== null && (typeof r.cardId !== "string" || !cardIds.includes(r.cardId))) return null;
    if (r.coverage !== undefined && r.coverage !== null && r.coverage !== "partial" && r.coverage !== "covered") return null;
    const before = typeof r.id === "string" && STEP_ID.test(r.id) && !used.has(r.id) ? known.get(r.id) : undefined;
    const id = before?.id ?? newStepId();
    used.add(id);
    out.push({
      id,
      resourceId: r.resourceId,
      part,
      ...(note && { note }),
      ...(typeof r.cardId === "string" && { cardId: r.cardId }),
      ...((r.coverage === "partial" || r.coverage === "covered") && { coverage: r.coverage }),
      createdAt: before?.createdAt ?? new Date().toISOString(),
    });
  }
  return out;
}

/** One step as the tutor's page shows it: numbered, with what the app holds of its source. */
export type StepView = SourceStep & {
  n: number;
  title: string;
  kind: HomeworkReading["kind"];
  /** Null: the resource is archived, deleted or no longer for this plan. */
  basis: SourceBasis | null;
  url?: string;
};

export function viewSteps(steps: SourceStep[], resources: Map<string, Resource | null>, plan: Pick<LessonPlan, "tutorId" | "studentId" | "groupId">): StepView[] {
  return steps.map((s, i) => {
    const r = resources.get(s.resourceId) ?? null;
    const ok = usableFor(r, plan);
    return {
      ...s,
      n: i + 1,
      title: ok ? r.title : "Unavailable resource",
      kind: ok ? kindOf(r) : "file",
      basis: ok ? basisOf(r) : null,
      ...(ok && r.sourceKind === "video" && safeUrl(r.video?.url) && { url: safeUrl(r.video?.url) }),
    };
  });
}

export async function stepViewsFor(plan: LessonPlan): Promise<StepView[]> {
  const steps = plan.sourceSteps ?? [];
  const ids = [...new Set(steps.map((s) => s.resourceId))];
  const rows = new Map(await Promise.all(ids.map(async (id) => [id, await getResource(id)] as const)));
  return viewSteps(steps, rows, plan);
}

/** How far a plan has got through its steps: "3 of 7 covered, 1 started". */
export function progressOf(steps: Pick<SourceStep, "coverage">[]): { covered: number; partial: number; total: number } {
  return {
    covered: steps.filter((s) => s.coverage === "covered").length,
    partial: steps.filter((s) => s.coverage === "partial").length,
    total: steps.length,
  };
}

/**
 * The source steps a source-led plan is drafted from (F08-T02): the plan's
 * own steps, in the tutor's order, that are not marked done and not already
 * carried by a live milestone, up to the engine's limit. Labels are the
 * tutor's words and the resource's own title - never the book's or the
 * video's contents. A step whose source is archived, deleted or out of
 * scope stops the draft instead of being planned around: the tutor fixes the
 * steps first.
 */
export async function briefSources(plan: LessonPlan, max: number): Promise<{ sourceSteps: PlanSourceStep[] } | { error: string }> {
  const steps = plan.sourceSteps ?? [];
  if (!steps.length) return { error: "This plan has no book or video steps yet. Add them first." };
  const carried = new Set((plan.milestones ?? []).filter((m) => !m.retiredAt).flatMap((m) => (m.sourceStepId ? [m.sourceStepId] : [])));
  const next = steps.filter((s) => s.coverage !== "covered" && !carried.has(s.id));
  if (!next.length) return { error: "Every source step already has its milestone. Add the next part of the book or video first." };
  const chosen = next.slice(0, Math.max(1, max));
  const views = new Map((await stepViewsFor(plan)).map((v) => [v.id, v]));
  const out: PlanSourceStep[] = [];
  for (const s of chosen) {
    const view = views.get(s.id);
    if (!view || view.basis === null) return { error: "One of the source steps points at a resource that is no longer available. Fix the steps first." };
    // One line each for the prompt: the title is the tutor's own, and may have a line break in it.
    const title = view.title.replace(/\s+/g, " ").trim();
    out.push({ id: s.id, label: `${title}, ${s.part}` });
  }
  return { sourceSteps: out };
}

/** A reading or watching task made from a resource the tutor may use here. */
export function readingFrom(
  r: Resource,
  input: { part: string; note?: string; stepId?: string },
  now = new Date().toISOString(),
): HomeworkReading {
  const url = r.sourceKind === "video" ? safeUrl(r.video?.url) : undefined;
  return {
    ...(input.stepId && { stepId: input.stepId }),
    resourceId: r.id,
    revision: r.revision,
    title: r.title,
    kind: kindOf(r),
    basis: basisOf(r),
    part: input.part,
    ...(input.note && { note: input.note }),
    ...(url && { url }),
    setAt: now,
  };
}

/** The tutor's part and note for a task, checked. Null where something is the wrong shape. */
export function cleanReadingInput(raw: Record<string, unknown>): { part: string; note?: string } | null {
  const part = text(raw.part, PART_MAX);
  const note = text(raw.note, NOTE_MAX);
  if (part === null || note === null) return null;
  return { part: part ?? "", ...(note && { note }) };
}

/** "Read The Kind Fox, Chapter 2" / "Watch Sharing song, 00:30-02:10": what the child is asked. */
export function readingLine(r: Pick<HomeworkReading, "kind" | "title" | "part">): string {
  const verb = r.kind === "video" ? "Watch" : "Read";
  return `${verb} "${r.title}"${r.part ? `, ${r.part}` : ""}`;
}
