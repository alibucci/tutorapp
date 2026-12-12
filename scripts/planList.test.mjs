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
