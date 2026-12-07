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
