import type { Face } from "./avatarLook";
import type { LessonPlan, PlanCard } from "./types";

/**
 * The Plans page as one list (UI/UX V2, prototype 11): which shelf a plan is
 * on, how ready its next lesson is, and how far it has been taught. No
 * imports beyond types, so the browser can filter with it too.
 *
 * Everything is read from the plan record. "Taught" counts lessons given,
 * never what the children have mastered (D35), and a plan without lessons
 * yet shows a count, not an invented total.
 */

export type PlanShelf = "active" | "paused" | "completed" | "archived";

export const PLAN_SHELVES: { id: PlanShelf; label: string }[] = [
  { id: "active", label: "Active" },
  { id: "paused", label: "Paused" },
  { id: "completed", label: "Completed" },
  { id: "archived", label: "Archived" },
];

/**
 * Archived wins over everything; a plan replaced by a newer one is history,
 * so it sits with the archived; a draft is being made, so it is active.
 */
export function planShelf(p: Pick<LessonPlan, "archivedAt" | "lifecycle">): PlanShelf {
  if (p.archivedAt || p.lifecycle === "superseded") return "archived";
  if (p.lifecycle === "completed") return "completed";
  if (p.lifecycle === "paused") return "paused";
  return "active";
}

export type Readiness = { text: string; tone: "done" | "info" | "warn" | "quiet" };

/** The next lesson's materials, as they really are. */
export function cardReadiness(card: Pick<PlanCard, "materials" | "building" | "buildError"> | undefined): Readiness | null {
  if (!card) return null;
  if (card.building) return { text: "Preparing…", tone: "info" };
  if (card.buildError) return { text: "Needs a look", tone: "warn" };
  if (card.materials) return { text: "Next ready", tone: "done" };
  return { text: "Not prepared yet", tone: "quiet" };
}

/** Lessons taught out of the lessons planned; moved ones were never going to be taught here. */
export function taughtOf(cards: Pick<PlanCard, "status">[]): { taught: number; planned: number } {
  return {
    taught: cards.filter((c) => c.status === "done").length,
    planned: cards.filter((c) => c.status !== "moved").length,
  };
}

/**
 * The next lesson's first slide, as the plan card's cover (UI/UX V2 screen
 * 05): its drawn picture or story art where there is one, else its title and
 * emoji as the slide shows them. None before the slides are written - never
 * a made-up cover.
 */
export type SlideCover = { title: string; emoji?: string; src?: string };

export function slideCover(card: Pick<PlanCard, "materials"> | undefined): SlideCover | undefined {
  const first = card?.materials?.slides?.[0];
  if (!first) return undefined;
  const src = first.image
    ? `/api/plan-images/${encodeURIComponent(first.image)}`
    : first.art && /^\/christianity\/[\w-]+\.svg$/.test(first.art)
      ? first.art
      : undefined;
  return { title: first.title, ...(first.emoji && { emoji: first.emoji }), ...(src && { src }) };
}

export type PlanItem = {
  id: string;
  href: string;
  name: string;
  kind: "one" | "group";
  /** Who the plan is for, by id: the child, or every child in the group (FF-006). */
  studentIds?: string[];
  /** "Group · Mia, Tom, Leo" or "A1". */
  detail: string;
  shelf: PlanShelf;
  /** "Draft", "Replaced": a word about the plan's state where the shelf does not say it. */
  note?: string;
  next?: { topic: string; ready: Readiness; cover?: SlideCover };
  /** The child's face (avatarLook.ts); a group shows its name's initial. */
  face?: Face;
  taught: number;
  planned: number;
  createdAt: string;
};

export function filterPlans(
  items: PlanItem[],
  opts: { shelf: PlanShelf; query?: string; kind?: "all" | "one" | "group"; students?: string[] },
): PlanItem[] {
  const q = opts.query?.trim().toLowerCase() ?? "";
  // Picked children (FF-006): a plan for any of them, or a group with any of
  // them in it. None picked is everyone.
  const picked = new Set(opts.students ?? []);
  return items
    .filter((p) => p.shelf === opts.shelf)
    .filter((p) => !picked.size || (p.studentIds ?? []).some((id) => picked.has(id)))
    .filter((p) => !opts.kind || opts.kind === "all" || p.kind === opts.kind)
    .filter((p) => !q || `${p.name} ${p.detail} ${p.next?.topic ?? ""}`.toLowerCase().includes(q))
    .sort((a, b) => a.name.localeCompare(b.name));
}
