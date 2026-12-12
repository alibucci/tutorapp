/**
 * The Groups page as one list (UI/UX V2): the overview counts each child
 * once, "today" is the tutor's weekday, and the search finds a group by a
 * child's name. Fictional groups only. Run with `npm test`.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { filterGroups, groupOverview, meetsOn, namesText, readGroupTab } from "../src/lib/groupList.ts";

const g = (id, name, members, extra = {}) => ({
  id,
  name,
  members: members.map((n) => ({ id: n.toLowerCase(), name: n })),
  archived: false,
  tooFew: members.length < 2,
  slots: [],
  lessons: 0,
  ...extra,
});

const story = g("a", "Story club", ["Mia Chen", "Tom Reed", "Leo Fischer"], { slots: [{ day: 3, time: "17:15" }] });
const reading = g("b", "Reading circle", ["Mia Chen", "Noah Baker"], { slots: [{ day: 5, time: "15:00" }, { day: 3, time: "09:00" }] });
const old = g("c", "Old group", ["Amara Okafor", "Ivy Test"], { archived: true });

test("a group meets on a weekday when one of its usual times falls on it, the earliest first", () => {
  assert.deepEqual(meetsOn(reading, 3), { meets: true, at: "09:00" });
  assert.deepEqual(meetsOn(reading, 1), { meets: false });
  assert.deepEqual(meetsOn(reading, null), { meets: false }, "before the browser knows the day, nothing is today");
  assert.deepEqual(meetsOn(undefined, 3), { meets: false });
});

test("the overview counts active groups, each child once, and today's groups", () => {
  assert.deepEqual(groupOverview([story, reading, old], 3), { groups: 2, children: 4, today: 2 });
  assert.deepEqual(groupOverview([story, reading, old], 5), { groups: 2, children: 4, today: 1 });
  assert.deepEqual(groupOverview([story, reading, old], null), { groups: 2, children: 4, today: 0 });
});

test("the list is by shelf, finds a child's name, and puts today's groups first by time", () => {
  assert.deepEqual(filterGroups([story, reading, old], { shelf: "active", day: 3 }).map((x) => x.id), ["b", "a"]);
  assert.deepEqual(filterGroups([story, reading, old], { shelf: "active", day: 1 }).map((x) => x.id), ["b", "a"]);
  assert.deepEqual(filterGroups([story, reading, old], { shelf: "active", day: 5 }).map((x) => x.id), ["b", "a"]);
  assert.deepEqual(filterGroups([story, reading, old], { shelf: "active", day: 0 }).map((x) => x.name), ["Reading circle", "Story club"]);
  assert.deepEqual(filterGroups([story, reading, old], { shelf: "active", query: "leo" }).map((x) => x.id), ["a"]);
  assert.deepEqual(filterGroups([story, reading, old], { shelf: "archived" }).map((x) => x.id), ["c"]);
});

test("names read as a sentence, first names only", () => {
  assert.equal(namesText(["Mia Chen", "Tom Reed", "Leo Fischer"]), "Mia, Tom and Leo");
  assert.equal(namesText(["Mia Chen", "Tom Reed"]), "Mia and Tom");
  assert.equal(namesText(["Mia Chen"]), "Mia");
  assert.equal(namesText([]), "");
});

test("an unknown tab opens the overview", () => {
  assert.equal(readGroupTab("homework"), "homework");
  assert.equal(readGroupTab("nope"), "overview");
  assert.equal(readGroupTab(undefined), "overview");
});
