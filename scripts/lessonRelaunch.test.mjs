/**
 * A doubled tap of a lesson's launch button (or a slow page, tapped again)
 * used to create a second, empty lesson record - the History page then
 * shows the same story several times, most of it never taught. See
 * emptyRelaunchOf in src/app/api/lessons/route.ts: it reuses an empty
 * lesson an earlier click already made instead of making another, but
 * never touches one that has anything recorded in it.
 */
import assert from "node:assert/strict";
import { test } from "node:test";

const { emptyRelaunchOf } = await import("../src/app/api/lessons/route.ts");

const NOW = Date.now();
const MOMENTS_AGO = new Date(NOW - 30 * 1000).toISOString();
const LONG_AGO = new Date(NOW - 10 * 60 * 1000).toISOString();

function empty(overrides) {
  return { id: "l1", kind: undefined, mode: "online", createdAt: MOMENTS_AGO, transcript: [], debrief: [], ...overrides };
}

test("an empty lesson made moments ago, same shape, is the relaunch to reuse", () => {
  const found = emptyRelaunchOf([empty({})], undefined, "online", null, NOW);
  assert.equal(found?.id, "l1");
});

test("a lesson with a transcript is never offered as a relaunch - something was actually recorded", () => {
  const found = emptyRelaunchOf([empty({ transcript: [{ t: 0, text: "hi" }] })], undefined, "online", null, NOW);
  assert.equal(found, undefined);
});

test("a lesson with a debrief is never offered as a relaunch", () => {
  const found = emptyRelaunchOf([empty({ debrief: [{ promptId: "p", text: "a" }] })], undefined, "online", null, NOW);
  assert.equal(found, undefined);
});

test("a lesson already started is never offered as a relaunch", () => {
  const found = emptyRelaunchOf([empty({ startedAt: MOMENTS_AGO })], undefined, "online", null, NOW);
  assert.equal(found, undefined);
});

test("an empty lesson from long ago is not a relaunch - teaching the same thing again later gets its own lesson", () => {
  const found = emptyRelaunchOf([empty({ createdAt: LONG_AGO })], undefined, "online", null, NOW);
  assert.equal(found, undefined);
});

test("different mode (online vs. in the room) is never the same relaunch", () => {
  const found = emptyRelaunchOf([empty({ mode: "classroom" })], undefined, "online", null, NOW);
  assert.equal(found, undefined);
});

test("different kind (an intro note vs. an ordinary lesson) is never the same relaunch", () => {
  const found = emptyRelaunchOf([empty({ kind: "intro" })], undefined, "online", null, NOW);
  assert.equal(found, undefined);
});

test("a plan-card lesson only reuses an empty lesson from the very same card", () => {
  const sameCard = empty({ planCard: { planId: "p1", cardId: "c1", storyId: "genesis-day-5" } });
  const otherCard = empty({ id: "l2", planCard: { planId: "p1", cardId: "c2", storyId: "genesis-day-6" } });
  const noCard = empty({ id: "l3" });

  assert.equal(
    emptyRelaunchOf([sameCard], undefined, "online", { planId: "p1", cardId: "c1" }, NOW)?.id,
    "l1",
  );
  assert.equal(emptyRelaunchOf([otherCard], undefined, "online", { planId: "p1", cardId: "c1" }, NOW), undefined);
  assert.equal(emptyRelaunchOf([noCard], undefined, "online", { planId: "p1", cardId: "c1" }, NOW), undefined);
  assert.equal(emptyRelaunchOf([sameCard], undefined, "online", null, NOW), undefined, "an unplanned launch must not reuse a planned one");
});
