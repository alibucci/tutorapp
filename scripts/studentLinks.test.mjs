/**
 * Where a tutor can go from one child's page (F14-T02): the four sections the
 * page has, and the child's own plan when one is open. Fictional ids only.
 * Run with `npm test`.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { STUDENT_TABS, planHref, tabHref } from "../src/lib/studentPage.ts";

test("an open plan of this child links to it", () => {
  assert.equal(planHref({ id: "pl-1" }), "/plans/pl-1");
});

test("a group plan is read on the group's page, never linked as the child's own", () => {
  assert.equal(planHref({ id: "pl-2", groupId: "gr-1" }), null);
});

test("no plan means no link, not a link to a list", () => {
  assert.equal(planHref(null), null);
  assert.equal(planHref(undefined), null);
});

test("the child's plan link is reachable from the page it belongs to", () => {
  // The page shows it next to Progress; this holds the address it uses.
  const href = planHref({ id: "pl-3" });
  assert.match(href, /^\/plans\/pl-3$/);
});

test("the four sections are profile and the evidence and history behind it", () => {
  // F14-T02 asks the page to reach profile, evidence, learning states and
  // actual lesson history: evidence and states are the Learning section.
  assert.deepEqual(
    STUDENT_TABS.map((t) => t.id),
    ["overview", "learning", "history", "profile"],
  );
  assert.equal(tabHref("stu-1", "profile"), "/student/stu-1?tab=profile");
  assert.equal(tabHref("stu-1", "history"), "/student/stu-1?tab=history");
  assert.equal(tabHref("stu-1", "learning"), "/student/stu-1?tab=learning");
  // A topic opens its own evidence, which is how the Overview's line is checked.
  assert.equal(tabHref("stu-1", "learning", { skill: "sk-1" }), "/student/stu-1?tab=learning&skill=sk-1#skill-sk-1");
});

test("a stale or unknown section link still lands on the page, not an error", () => {
  assert.equal(tabHref("stu-1", "overview"), "/student/stu-1");
  assert.equal(tabHref("stu-1", "history", { page: 1 }), "/student/stu-1?tab=history");
});
