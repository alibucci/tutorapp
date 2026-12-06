/**
 * The tutor's roster filter (F14-T02): find a child by name, or narrow to one
 * saved group. Pure, so the screen and the tests share one rule.
 *
 * A group only narrows the list to the children who are in it today. It says
 * nothing about what any child knows: no score, no label, nothing inferred
 * from a group lesson (those stay on the group's own page).
 */

export type RosterEntry = { id: string; name: string };
export type RosterGroup = { id: string; name: string; studentIds: string[] };

/** Lower-case, accents folded, whitespace collapsed: "  Zoë " matches "zoe". */
function fold(text: string): string {
  return text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/\s+/g, " ").trim();
}

/**
 * The entries that match, in their given order. An empty query and no group
 * keep everyone. A group id that is not in `groups` (deleted meanwhile) keeps
 * nobody back: it is ignored, never a reason to hide the roster.
 */
export function filterRoster<T extends RosterEntry>(
  entries: T[],
  groups: RosterGroup[],
  query: string,
  groupId: string | null,
): T[] {
  const q = fold(query);
  const group = groupId ? groups.find((g) => g.id === groupId) : undefined;
  const members = group ? new Set(group.studentIds) : null;
  return entries.filter((e) => (!members || members.has(e.id)) && (!q || fold(e.name).includes(q)));
}

/** The names of the groups a child is in today, for a small label on their card. */
export function groupNamesFor(studentId: string, groups: RosterGroup[]): string[] {
  return groups.filter((g) => g.studentIds.includes(studentId)).map((g) => g.name);
}

export type GroupMember = { id: string; name: string; href: string | null };

/**
 * A group's members as they should be listed on the groups page: each child
 * still on the tutor's list links to their own page; a child who is no longer
 * listed (archived) is named plainly with no link, and no id is exposed.
 */
export function groupMembers(group: { studentIds: string[] }, students: RosterEntry[]): GroupMember[] {
  return group.studentIds.map((id) => {
    const s = students.find((k) => k.id === id);
    return s
      ? { id, name: s.name, href: `/student/${encodeURIComponent(id)}` }
      : { id, name: "(archived child)", href: null };
  });
}

/** How many cards the roster shows at first; a long roster grows by this much per "Show more". */
export const ROSTER_PAGE = 24;

/**
 * The first `pages` pages of an already filtered list, and how many are left.
 * Filtering happens first, so a search always reaches every child, however
 * long the roster is: the page only limits what is drawn.
 */
export function pageRoster<T>(items: T[], pages: number, size: number = ROSTER_PAGE): { shown: T[]; hidden: number } {
  const n = Math.max(1, Math.floor(pages)) * Math.max(1, Math.floor(size));
  return { shown: items.slice(0, n), hidden: Math.max(0, items.length - n) };
}

/**
 * "In group: A, B" for a card, or null when the child is on their own. Says
 * only where the child sits today, never what they know.
 */
export function groupLabel(studentId: string, groups: RosterGroup[]): string | null {
  const names = groupNamesFor(studentId, groups);
  return names.length ? `In group: ${names.join(", ")}` : null;
}
