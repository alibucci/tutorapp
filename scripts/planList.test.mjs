/**
 * The Plans page as one list (UI/UX V2): which shelf a plan sits on, how
 * ready its next lesson is, and lessons taught - never mastery.
 * Fictional plans only. Run with `npm test`.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { cardReadiness, filterPlans, planShelf, taughtOf } from "../src/lib/planList.ts";

test("each plan sits on exactly one shelf, archived and replaced ones with the archive", () => {
  assert.equal(planShelf({}), "active", "a plan from before lifecycles is active while not archived");
  assert.equal(planShelf({ lifecycle: "draft" }), "active");
  assert.equal(planShelf({ lifecycle: "paused" }), "paused");
  assert.equal(planShelf({ lifecycle: "completed" }), "completed");
  assert.equal(planShelf({ lifecycle: "superseded" }), "archived");
  assert.equal(planShelf({ lifecycle: "active", archivedAt: "2026-12-01T00:00:00.000Z" }), "archived");
  assert.equal(planShelf({ lifecycle: "completed", archivedAt: "2026-12-01T00:00:00.000Z" }), "archived");
});

test("readiness says what the next lesson's materials really are", () => {
  assert.equal(cardReadiness(undefined), null);
  assert.equal(cardReadiness({}).text, "Not prepared yet");
  assert.equal(cardReadiness({ materials: { slides: [] } }).text, "Next ready");
  assert.equal(cardReadiness({ building: { since: "x", step: "slides" }, materials: { slides: [] } }).text, "Preparing…");
  assert.equal(cardReadiness({ buildError: "The slides could not be drawn." }).tone, "warn");
});

test("taught counts lessons given out of those still planned; a moved lesson is neither", () => {
  assert.deepEqual(taughtOf([{ status: "done" }, { status: "done" }, { status: "planned" }, { status: "moved" }]), { taught: 2, planned: 3 });
  assert.deepEqual(taughtOf([]), { taught: 0, planned: 0 });
});

test("the list filters by shelf, who it is for, and words, in name order", () => {
  const item = (id, name, shelf, kind, topic) => ({ id, href: `/plans/${id}`, name, kind, detail: kind === "group" ? "Group · Pip, Kai" : "A1", shelf, next: topic ? { topic, ready: { text: "Next ready", tone: "done" } } : undefined, taught: 0, planned: 0, createdAt: "2026-12-01T00:00:00.000Z" });
  const items = [item("1", "Pip", "active", "one", "Past simple"), item("2", "Saturday club", "active", "group", "Animals"), item("3", "Kai", "paused", "one", "Colours")];
  assert.deepEqual(filterPlans(items, { shelf: "active" }).map((p) => p.name), ["Pip", "Saturday club"]);
  assert.deepEqual(filterPlans(items, { shelf: "active", kind: "group" }).map((p) => p.name), ["Saturday club"]);
  assert.deepEqual(filterPlans(items, { shelf: "active", query: "past" }).map((p) => p.name), ["Pip"]);
  assert.deepEqual(filterPlans(items, { shelf: "active", query: "kai" }).map((p) => p.name), ["Saturday club"], "a group is found by a child in it");
  assert.deepEqual(filterPlans(items, { shelf: "paused" }).map((p) => p.name), ["Kai"]);
});

test("picked students (FF-006): their own plans and any group they are in, once each; none picked is all", () => {
  const item = (id, name, kind, studentIds, shelf = "active") => ({ id, href: `/plans/${id}`, name, kind, studentIds, detail: "", shelf, taught: 0, planned: 0, createdAt: "2026-12-01T00:00:00.000Z" });
  const items = [
    item("1", "Pip", "one", ["pip"]),
    item("2", "Saturday club", "group", ["pip", "kai"]),
    item("3", "Kai", "one", ["kai"]),
    item("4", "Mia", "one", ["mia"]),
    item("5", "Pip (old)", "one", ["pip"], "archived"),
    item("6", "Legacy", "one", undefined),
  ];
  const names = (opts) => filterPlans(items, { shelf: "active", ...opts }).map((p) => p.name);
  assert.deepEqual(names({ students: ["pip"] }), ["Pip", "Saturday club"]);
  assert.deepEqual(names({ students: ["pip", "kai"] }), ["Kai", "Pip", "Saturday club"], "a group with both is listed once");
  assert.deepEqual(names({ students: [] }), ["Kai", "Legacy", "Mia", "Pip", "Saturday club"]);
  assert.deepEqual(names({ students: ["pip"], kind: "one" }), ["Pip"], "combines with One child / Groups");
  assert.deepEqual(names({ students: ["kai"], query: "club" }), ["Saturday club"], "combines with the search");
  assert.deepEqual(filterPlans(items, { shelf: "archived", students: ["pip"] }).map((p) => p.name), ["Pip (old)"], "and with the shelf");
  assert.deepEqual(names({ students: ["nobody"] }), []);
});

// --- the plan card's cover (UI/UX V2 screen 05) -------------------------------

test("the cover is the next lesson's first slide: its picture, its story art, or its title and emoji", async () => {
  const { slideCover } = await import("../src/lib/planList.ts");
  const card = (first) => ({ materials: { slides: first ? [first, { title: "Second" }] : [] } });
  assert.equal(slideCover(undefined), undefined);
  assert.equal(slideCover({}), undefined, "no slides written yet: no made-up cover");
  assert.equal(slideCover(card(null)), undefined);
  assert.deepEqual(slideCover(card({ title: "Pets", emoji: "🐶" })), { title: "Pets", emoji: "🐶" });
  assert.deepEqual(slideCover(card({ title: "Zoo", image: "plan-1/a b.png" })), { title: "Zoo", src: "/api/plan-images/plan-1%2Fa%20b.png" });
  assert.equal(slideCover(card({ title: "Noah", art: "/christianity/noah-ark.svg" })).src, "/christianity/noah-ark.svg");
  // Only the programme's own art folder: anything else is not served as a cover.
  assert.equal(slideCover(card({ title: "X", art: "https://example.com/a.svg" })).src, undefined);
});
