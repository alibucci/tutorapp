import type { LessonTimes } from "./types";
import type { Face } from "./avatarLook";
import type { Readiness } from "./planList";

/**
 * The Groups page as one list (UI/UX V2, prototype 16): the overview line,
 * the search, and what each group card says. No imports beyond types, so the
 * browser can filter with it too.
 *
 * Everything is read from the saved records. A plan's progress counts the
 * lessons taught, never what the children have mastered (D35), and the page
 * makes no claim about recording: whether a group lesson may record is
 * checked when it starts, child by child.
 */

export type GroupItem = {
  id: string;
  name: string;
  /** With each child's drawn face or photo, where they have one. */
  members: { id: string; name: string; face?: Face }[];
  /** "Wed 17:15–18:00", or absent when no times are set. */
  times?: string;
  objectives?: string;
  archived: boolean;
  /** Fewer children than a group lesson needs: it cannot start until one is added. */
  tooFew: boolean;
  /** Its usual times; which of them is today is decided in the browser, in the tutor's own day. */
  slots: { day: number; time: string }[];
  plan?: { id: string; taught: number; planned: number; next?: { topic: string; ready: Readiness } };
  /** The last group lesson started, ISO. */
  lastLessonAt?: string;
  lessons: number;
};

export type GroupShelf = "active" | "archived";

/** Whether the usual times include this weekday, and the earliest time that day. */
export function meetsOn(times: Pick<LessonTimes, "slots"> | undefined, day: number | null): { meets: boolean; at?: string } {
  if (day === null) return { meets: false };
  const slots = (times?.slots ?? []).filter((s) => s.day === day).sort((a, b) => a.time.localeCompare(b.time));
  return slots.length ? { meets: true, at: slots[0].time } : { meets: false };
}

/** The line over the cards: active groups, how many children are in them (each once), lessons today. */
export function groupOverview(items: Pick<GroupItem, "archived" | "members" | "slots">[], day: number | null): {
  groups: number;
  children: number;
  today: number;
} {
  const live = items.filter((g) => !g.archived);
  return {
    groups: live.length,
    children: new Set(live.flatMap((g) => g.members.map((m) => m.id))).size,
    today: live.filter((g) => meetsOn(g, day).meets).length,
  };
}

/** By group name or a child's name; the group meeting today first, then by name. */
export function filterGroups(items: GroupItem[], opts: { shelf: GroupShelf; query?: string; day?: number | null }): GroupItem[] {
  const q = opts.query?.trim().toLowerCase() ?? "";
  const today = (g: GroupItem) => meetsOn(g, opts.day ?? null);
  return items
    .filter((g) => (opts.shelf === "archived") === g.archived)
    .filter((g) => !q || [g.name, ...g.members.map((m) => m.name)].join(" ").toLowerCase().includes(q))
    .sort(
      (a, b) =>
        Number(today(b).meets) - Number(today(a).meets) ||
        (today(a).at ?? "").localeCompare(today(b).at ?? "") ||
        a.name.localeCompare(b.name),
    );
}

/** "Mia, Tom and Leo". */
export function namesText(names: string[]): string {
  const first = names.map((n) => n.split(/\s+/)[0]);
  if (first.length <= 1) return first.join("");
  return `${first.slice(0, -1).join(", ")} and ${first[first.length - 1]}`;
}

export const GROUP_TABS = [
  { id: "overview", label: "Overview" },
  { id: "students", label: "Students" },
  { id: "plan", label: "Learning plan" },
  { id: "lessons", label: "Lessons" },
  { id: "homework", label: "Homework" },
  { id: "materials", label: "Materials" },
  { id: "settings", label: "Settings" },
] as const;
export type GroupTab = (typeof GROUP_TABS)[number]["id"];

export function readGroupTab(raw: string | undefined): GroupTab {
  return GROUP_TABS.find((t) => t.id === raw)?.id ?? "overview";
}
