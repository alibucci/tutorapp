/**
 * F08 (package F): a plan is paused, resumed or completed by the tutor, each
 * change checked against the plan as stored and logged; and "several lessons
 * at once" is chosen by horizon - weeks, a number of lessons, or ongoing -
 * with the count estimated from the usual lesson times and what is already
 * planned. Fictional ids only; no model is called. Run with `npm test`.
 *
 * The store writes under process.cwd()/data, so this runs in a temp folder.
 */
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

process.chdir(mkdtempSync(path.join(tmpdir(), "aloudli-plan-life-")));

const store = await import("../src/lib/store.ts");
const plans = await import("../src/lib/plans.ts");
const h = await import("../src/lib/planHorizon.ts");

const newPlan = (over = {}) => store.createPlan({ tutorId: "tutor-life", studentId: `student-${Math.random()}`, durationMinutes: 45, ...over });

// --- lifecycle ---------------------------------------------------------------

test("the actions offered follow the state; closed plans offer none", () => {
  const at = (lifecycle, archivedAt) => plans.lifecycleActions({ lifecycle, archivedAt });
  assert.deepEqual(at(undefined), ["pause", "complete"], "a legacy plan is open");
  assert.deepEqual(at("active"), ["pause", "complete"]);
  assert.deepEqual(at("paused"), ["resume", "complete"]);
  assert.deepEqual(at("draft"), ["pause"], "a draft is archived, never completed");
  assert.deepEqual(at("completed"), []);
  assert.deepEqual(at("superseded"), []);
  assert.deepEqual(at("active", "2026-12-01T00:00:00.000Z"), [], "archived: restore first");
});

test("pause, then resume back to where it was; each change is logged with who and when", async () => {
  const plan = await newPlan();
  const paused = await plans.changePlanLifecycle(plan.id, "pause", "tutor-life");
  assert.equal(paused.plan.lifecycle, "paused");
  assert.equal(plans.generationOpen(paused.plan), false, "a paused plan writes nothing");
  assert.equal(plans.isOpenPlan(paused.plan), true, "but still holds its slot");

  const resumed = await plans.changePlanLifecycle(plan.id, "resume", "tutor-life");
  assert.equal(resumed.plan.lifecycle, "active", "a legacy (no lifecycle) plan resumes as active");
  const log = resumed.plan.lifecycleLog;
  assert.equal(log.length, 2);
  assert.deepEqual(
    log.map((e) => [e.from, e.to, e.by]),
    [
      ["active", "paused", "tutor-life"],
      ["paused", "active", "tutor-life"],
    ],
  );
  assert.ok(log.every((e) => !Number.isNaN(Date.parse(e.at))));
});

test("a paused draft resumes as a draft, not as active", async () => {
  const plan = await newPlan();
  await store.updatePlan(plan.id, { lifecycle: "draft" });
  await plans.changePlanLifecycle(plan.id, "pause", "tutor-life");
  const back = await plans.changePlanLifecycle(plan.id, "resume", "tutor-life");
  assert.equal(back.plan.lifecycle, "draft");
});

test("completing frees the slot for good: no resume, pause or second complete", async () => {
  const plan = await newPlan();
  const done = await plans.changePlanLifecycle(plan.id, "complete", "tutor-life");
  assert.equal(done.plan.lifecycle, "completed");
  assert.equal(plans.isOpenPlan(done.plan), false);
  for (const action of ["resume", "pause", "complete"]) {
    const refused = await plans.changePlanLifecycle(plan.id, action, "tutor-life");
    assert.equal(refused.status, 409, action);
    assert.ok(refused.error.length > 0);
  }
  assert.equal((await store.getPlan(plan.id)).lifecycleLog.length, 1, "refusals are not logged");
});

test("a refused change leaves the plan as it was; an unknown plan is 404", async () => {
  const plan = await newPlan();
  const refused = await plans.changePlanLifecycle(plan.id, "resume", "tutor-life");
  assert.equal(refused.status, 409);
  const stored = await store.getPlan(plan.id);
  assert.equal(stored.lifecycle, undefined);
  assert.equal(stored.lifecycleLog, undefined);
  assert.equal((await plans.changePlanLifecycle("no-such-plan", "pause", "tutor-life")).status, 404);
});

test("two pauses at once: exactly one wins, the other is refused", async () => {
  const plan = await newPlan();
  const [a, b] = await Promise.all([
    plans.changePlanLifecycle(plan.id, "pause", "tutor-life"),
    plans.changePlanLifecycle(plan.id, "pause", "tutor-life"),
  ]);
  assert.equal([a, b].filter((r) => r.plan).length, 1);
  assert.equal((await store.getPlan(plan.id)).lifecycleLog.length, 1);
});

test("a paused plan suggests nothing: startMonth refuses before any model call", async () => {
  const plan = await newPlan();
  const { plan: paused } = await plans.changePlanLifecycle(plan.id, "pause", "tutor-life");
  globalThis.fetch = async () => {
    throw new Error("no model call may be made for a paused plan");
  };
  assert.equal(await plans.startMonth(paused, 8, { kind: "weeks", weeks: 4 }), null);
  const stored = await store.getPlan(plan.id);
  assert.equal(stored.suggesting, undefined);
  assert.equal(stored.horizon, undefined, "nothing is stored for a refused request");
});

// --- horizon -----------------------------------------------------------------

test("lessons a week come from the usual times; none set is one a week, and said so", () => {
  assert.deepEqual(h.lessonsPerWeek(undefined), { perWeek: 1, known: false });
  assert.deepEqual(h.lessonsPerWeek({ slots: [] }), { perWeek: 1, known: false });
  assert.deepEqual(h.lessonsPerWeek({ slots: [], perWeek: 3 }), { perWeek: 3, known: true });
  assert.deepEqual(h.lessonsPerWeek({ slots: [{}, {}], perWeek: 5 }), { perWeek: 2, known: true }, "the slots win");
});

test("a stretch of weeks counts what is already planned, so asking twice does not double it", () => {
  assert.deepEqual(h.horizonCount({ kind: "weeks", weeks: 4 }, 2, 0), { fits: 8, toAdd: 8 });
  assert.deepEqual(h.horizonCount({ kind: "weeks", weeks: 4 }, 2, 3), { fits: 8, toAdd: 5 });
  assert.deepEqual(h.horizonCount({ kind: "weeks", weeks: 4 }, 2, 8), { fits: 8, toAdd: 0 });
  assert.deepEqual(h.horizonCount({ kind: "weeks", weeks: 2 }, 1, 5), { fits: 2, toAdd: 0 }, "never negative");
  // A term of three a week is more than one request: capped, the rest asked next time.
  assert.equal(h.horizonCount({ kind: "weeks", weeks: 12 }, 3, 0).toAdd, h.SUGGEST_MAX);
});

test("a number of lessons is that many more; ongoing tops up to the number ahead", () => {
  assert.deepEqual(h.horizonCount({ kind: "lessons", count: 6 }, 2, 10), { fits: 6, toAdd: 6 });
  assert.deepEqual(h.horizonCount({ kind: "ongoing", ahead: 4 }, 2, 1), { fits: 4, toAdd: 3 });
  assert.deepEqual(h.horizonCount({ kind: "ongoing", ahead: 4 }, 2, 6), { fits: 4, toAdd: 0 });
});

test("only our horizons get through: kinds and ranges are checked", () => {
  assert.deepEqual(h.cleanHorizon({ kind: "weeks", weeks: 8 }), { kind: "weeks", weeks: 8 });
  assert.deepEqual(h.cleanHorizon({ kind: "lessons", count: 24, extra: "x" }), { kind: "lessons", count: 24 }, "extra fields dropped");
  assert.deepEqual(h.cleanHorizon({ kind: "ongoing", ahead: 4 }), { kind: "ongoing", ahead: 4 });
  for (const bad of [
    null,
    "weeks",
    { kind: "weeks", weeks: 0 },
    { kind: "weeks", weeks: 27 },
    { kind: "weeks", weeks: 2.5 },
    { kind: "lessons", count: h.SUGGEST_MAX + 1 },
    { kind: "ongoing", ahead: h.AHEAD_MAX + 1 },
    { kind: "years", years: 1 },
  ]) {
    assert.equal(h.cleanHorizon(bad), null, JSON.stringify(bad));
  }
});

test("the horizon reads in plain words", () => {
  assert.equal(h.horizonText({ kind: "weeks", weeks: 4 }), "A month");
  assert.equal(h.horizonText({ kind: "weeks", weeks: 6 }), "6 weeks");
  assert.equal(h.horizonText({ kind: "lessons", count: 1 }), "1 lesson");
  assert.equal(h.horizonText({ kind: "ongoing", ahead: 4 }), "Ongoing, 4 lessons ahead");
});

test("a long horizon is asked for in turns no bigger than one call", () => {
  assert.ok(h.SUGGEST_BATCH < h.SUGGEST_MAX);
  assert.ok(h.AHEAD_MAX <= h.SUGGEST_BATCH, "topping up is always one call");
});
