/**
 * The Help Center (UI/UX V2): every topic has one of the approved categories,
 * and search finds by any word, titles first. Run with `npm test`.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { HELP_CATEGORIES, HELP_FILMS, categoryOf, helpEntries, helpFor, searchHelp } from "../src/lib/help.ts";

const everything = { plans: true, stories: true, quote: true, copilot: true };

test("every topic sits in one of the approved categories", () => {
  const ids = new Set(HELP_CATEGORIES.map((c) => c.id));
  for (const f of HELP_FILMS) assert.ok(ids.has(categoryOf(f.id)), `${f.id} has no category`);
  assert.equal(HELP_CATEGORIES.length, 8);
});

test("search needs every word, puts title matches first, and is empty for nothing typed", () => {
  const entries = helpEntries(helpFor(everything));
  assert.deepEqual(searchHelp(entries, "  "), []);
  const group = searchHelp(entries, "group lessons");
  assert.ok(group.length > 0);
  assert.equal(group[0].title, "Group lessons");
  assert.ok(group.every((e) => `${e.title} ${e.text}`.toLowerCase().includes("group")));
  assert.deepEqual(searchHelp(entries, "zebra helicopter"), []);
});

test("a topic for a feature the tutor does not have is not searchable", () => {
  const entries = helpEntries(helpFor({ plans: false, stories: false, quote: false, copilot: false }));
  assert.ok(!entries.some((e) => e.id.startsWith("P")));
  assert.ok(entries.some((e) => e.href === "/help#c1"));
});

test("T6 (Copilot) needs copilot access; T7 (sheets) needs plans access, like P5", () => {
  const noCopilot = helpFor({ ...everything, copilot: false }).map((f) => f.id);
  assert.ok(!noCopilot.includes("T6"));
  assert.ok(noCopilot.includes("T7"));

  const noPlans = helpFor({ ...everything, plans: false }).map((f) => f.id);
  assert.ok(!noPlans.includes("T7"));
  assert.ok(noPlans.includes("T6"));

  assert.ok(helpFor(everything).map((f) => f.id).includes("T6"));
  assert.ok(helpFor(everything).map((f) => f.id).includes("T7"));
});
