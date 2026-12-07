/**
 * The tutor's roster filter (F14-T02, roster.ts): name search and one-group
 * narrowing. Fictional names only. Run with `npm test`.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { filterRoster, groupNamesFor } from "../src/lib/roster.ts";

const kids = [
  { id: "a", name: "Zoë Example" },
  { id: "b", name: "Ben Sample" },
  { id: "c", name: "Mia Test" },
];
const groups = [
  { id: "g1", name: "Tuesday, little ones", studentIds: ["a", "c"] },
  { id: "g2", name: "Empty", studentIds: [] },
];

test("no query and no group keeps everyone in order", () => {
  assert.deepEqual(filterRoster(kids, groups, "  ", null).map((k) => k.id), ["a", "b", "c"]);
});

test("the search ignores case, accents and spacing", () => {
  assert.deepEqual(filterRoster(kids, groups, " ZOE  ex", null).map((k) => k.id), ["a"]);
  assert.deepEqual(filterRoster(kids, groups, "sam", null).map((k) => k.id), ["b"]);
});

test("a group narrows to today's members, and combines with the search", () => {
  assert.deepEqual(filterRoster(kids, groups, "", "g1").map((k) => k.id), ["a", "c"]);
  assert.deepEqual(filterRoster(kids, groups, "mia", "g1").map((k) => k.id), ["c"]);
  assert.deepEqual(filterRoster(kids, groups, "ben", "g1"), []);
  assert.deepEqual(filterRoster(kids, groups, "", "g2"), []);
});

test("a deleted group is ignored, never hides the roster", () => {
  assert.equal(filterRoster(kids, groups, "", "gone").length, 3);
});

test("group labels list the groups a child is in", () => {
  assert.deepEqual(groupNamesFor("a", groups), ["Tuesday, little ones"]);
  assert.deepEqual(groupNamesFor("b", groups), []);
});

import { groupMembers } from "../src/lib/roster.ts";

test("group members link to each listed child's own page", () => {
  const m = groupMembers(groups[0], kids);
  assert.deepEqual(m.map((x) => [x.name, x.href]), [
    ["Zoë Example", "/student/a"],
    ["Mia Test", "/student/c"],
  ]);
});

test("a child no longer on the list is named plainly, with no link", () => {
  const m = groupMembers({ studentIds: ["a", "gone"] }, kids);
  assert.equal(m[1].name, "(archived child)");
  assert.equal(m[1].href, null);
});

test("an empty group has no members", () => {
  assert.deepEqual(groupMembers(groups[1], kids), []);
});
