import type { LessonBlueprint, Lesson, PlanPoint, ShownSlide, Slide } from "./types";

/**
 * Planned, shown and taught, side by side (F10-T02 part 3): what the lesson
 * page puts under "Against the plan".
 *
 * - Planned: the plan's points as they were when the lesson started
 *   (Lesson.taughtFrom), never the card as edited since.
 * - Shown: the slides that were on screen (Lesson.shown, shownSlides.ts).
 *   A delivery signal only. When nothing was reported - the saved file, the
 *   slides not opened in the app - it says "not known", never "not shown".
 * - Taught: the after-lesson check's verdict (Lesson.planCheck), from the
 *   transcript and the tutor's notes. A slide shown never makes a point taught.
 *
 * Pure, and plain data out, so a client component can draw it. Null for a
 * lesson that did not record what it was taught from (before part 1).
 */

export type Taught = "done" | "partial" | "missed" | "unclear" | "unchecked";
export type SlideSeen = "class" | "tutor" | "no" | "unknown";

export type DeliverySlide = {
  id: string;
  /** 1-based, in the version the lesson ended on. */
  n: number;
  title: string;
  seen: SlideSeen;
  /** Taken out during the lesson: in the version it started from only. */
  removed?: true;
};

export type DeliveryPoint = {
  text: string;
  kind: PlanPoint["kind"];
  taught: Taught;
  /** The slides that teach this point, and how many of them were shown; absent when the plan does not say. */
  slides?: { total: number; shown: number };
};

export type Delivery = {
  /** Null: taught without the app's slides. */
  version: null | {
    slides: number;
    /** The kept version, for "see the slides as taught" (deck ?version=). */
    revisionId?: string;
    /** Changed during the lesson: "look" only, or what was taught ("teaching"). */
    changed?: "look" | "teaching";
    end?: { slides: number; revisionId?: string };
  };
  shown: "recorded" | "unknown" | "no_slides";
  counts: { slides: number; shown: number; onClass: number };
  slides: DeliverySlide[];
  points: DeliveryPoint[];
};

/** What the delivery view needs of a kept version. */
export type KeptVersion = { id: string; hash: string; slides: Pick<Slide, "id" | "title" | "activityId">[] };

export function deliveryOf(
  lesson: Pick<Lesson, "taughtFrom" | "shown" | "planCheck">,
  kept: readonly KeptVersion[],
  blueprint?: Pick<LessonBlueprint, "version" | "activities">,
): Delivery | null {
  const from = lesson.taughtFrom;
  if (!from) return null;
  const find = (hash?: string) => (hash ? kept.find((r) => r.hash === hash) : undefined);
  const start = find(from.start?.hash);
  const end = find(from.end?.hash);

  // The slides as the lesson ended, then any it started with that were taken out.
  const last = end ?? start;
  const list: (KeptVersion["slides"][number] & { removed?: true })[] = [...(last?.slides ?? [])];
  if (end && start) for (const s of start.slides) if (!list.some((x) => x.id === s.id)) list.push({ ...s, removed: true });

  const state: Delivery["shown"] = !from.start ? "no_slides" : lesson.shown ? "recorded" : "unknown";
  const byId = new Map<string, ShownSlide>((lesson.shown ?? []).map((s) => [s.id, s]));
  const seenOf = (id: string): SlideSeen => (state !== "recorded" ? "unknown" : (byId.get(id)?.screen ?? "no"));
  let n = 0;
  const slides: DeliverySlide[] = list.map((s) => ({
    id: s.id,
    n: s.removed ? 0 : ++n,
    title: s.title || "Untitled slide",
    seen: seenOf(s.id),
    ...(s.removed && { removed: true as const }),
  }));

  // Which slides teach a point: an activity's own slides; an objective's
  // through the activities that serve it, read from the plan only when it is
  // still the version the lesson was taught from.
  const sameBlueprint = blueprint && from.blueprintVersion !== undefined && blueprint.version === from.blueprintVersion;
  function slidesFor(p: PlanPoint): string[] | undefined {
    if (!p.ref || !list.length) return undefined;
    if (p.kind === "activity") return list.filter((s) => s.activityId === p.ref).map((s) => s.id);
    if (p.kind === "objective" && sameBlueprint) {
      const acts = new Set(blueprint.activities.filter((a) => a.objectives.includes(p.ref!)).map((a) => a.id));
      return list.filter((s) => s.activityId && acts.has(s.activityId)).map((s) => s.id);
    }
    return undefined;
  }

  const check = lesson.planCheck;
  function taughtOf(p: PlanPoint): Taught {
    if (!check) return "unchecked";
    const byRef = p.ref ? check.byRef?.[p.ref] : undefined;
    if (byRef) return byRef;
    if (check.done.includes(p.text)) return "done";
    if (check.partial.includes(p.text)) return "partial";
    if (check.missed.includes(p.text)) return "missed";
    // A point the check has no word on needs the tutor's word, as lessonContext reads it.
    return "unclear";
  }

  const points: DeliveryPoint[] = from.points.map((p) => {
    const ids = slidesFor(p);
    return {
      text: p.text,
      kind: p.kind,
      taught: taughtOf(p),
      ...(ids?.length && { slides: { total: ids.length, shown: ids.filter((id) => byId.has(id)).length } }),
    };
  });

  const counted = slides.filter((s) => !s.removed);
  return {
    version: from.start
      ? {
          slides: from.start.slides,
          ...(start && { revisionId: start.id }),
          ...(from.end && {
            changed: from.end.teaching !== from.start.teaching ? ("teaching" as const) : ("look" as const),
            end: { slides: from.end.slides, ...(end && { revisionId: end.id }) },
          }),
        }
      : null,
    shown: state,
    counts: {
      slides: counted.length,
      shown: counted.filter((s) => s.seen === "class" || s.seen === "tutor").length,
      onClass: counted.filter((s) => s.seen === "class").length,
    },
    slides,
    points,
  };
}
