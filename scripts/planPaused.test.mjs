/**
 * A paused plan builds nothing (F08-T06 finding, 8 Dec 2026): it keeps its
 * slot, its history and its visibility, but it spends no model call and adds
 * no cards until the tutor resumes it. Fictional ids only. Run with `npm test`.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { generationOpen, isOpenPlan } from "../src/lib/plans.ts";

const plan = (over = {}) => ({ id: "pl-1", archivedAt: undefined, lifecycle: "active", ...over });

test("an active plan generates; a paused one does not", () => {
  assert.equal(generationOpen(plan()), true);
  assert.equal(generationOpen(plan({ lifecycle: "paused" })), false);
});

test("a legacy plan without a lifecycle is open, and generates", () => {
  const legacy = { id: "pl-legacy" };
  assert.equal(isOpenPlan(legacy), true);
  assert.equal(generationOpen(legacy), true);
});

test("paused still holds its slot: the plan stays open for isOpenPlan", () => {
  // The two questions are different on purpose: a paused plan occupies the
  // one-plan slot (so a second plan cannot be created) but generates nothing.
  const paused = plan({ lifecycle: "paused" });
  assert.equal(isOpenPlan(paused), true);
  assert.equal(generationOpen(paused), false);
});

test("completed, superseded and archived plans do not generate", () => {
  assert.equal(generationOpen(plan({ lifecycle: "completed" })), false);
  assert.equal(generationOpen(plan({ lifecycle: "superseded" })), false);
  assert.equal(generationOpen(plan({ archivedAt: "2026-12-01T00:00:00.000Z" })), false);
});

test("a draft-lifecycle plan still generates its structure", () => {
  // "draft" is a plan being built; only "paused" is the stop.
  assert.equal(generationOpen(plan({ lifecycle: "draft" })), true);
});
