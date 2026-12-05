/**
 * F08-T02's first slice (H072): the structured-plan fields are additive
 * (a legacy plan - no lifecycle - resolves exactly as before), the
 * one-open-plan-per-student/group race is actually closed (not just
 * documented), and the prerequisite validation helper rejects a dangling
 * reference or a loop. Fictional data only; no model is called.
 *
 * The store writes under process.cwd()/data, so this runs in a temp folder.
 */
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

process.chdir(mkdtempSync(path.join(tmpdir(), "aloudli-plan-slot-")));

const store = await import("../src/lib/store.ts");
const plans = await import("../src/lib/plans.ts");

const TUTOR = "tutor-a";
const STUDENT = "student-a";

test("a legacy plan (no lifecycle) is open iff not archived - unchanged behaviour", () => {
  assert.equal(plans.isOpenPlan({ archivedAt: undefined, lifecycle: undefined }), true);
  assert.equal(plans.isOpenPlan({ archivedAt: new Date().toISOString(), lifecycle: undefined }), false);
});

test("lifecycle: paused counts as open, completed and superseded don't", () => {
  const open = (lifecycle) => plans.isOpenPlan({ archivedAt: undefined, lifecycle });
  assert.equal(open("draft"), true);
  assert.equal(open("active"), true);
  assert.equal(open("paused"), true);
  assert.equal(open("completed"), false);
  assert.equal(open("superseded"), false);
  // Archived always wins, whatever the lifecycle says.
  assert.equal(plans.isOpenPlan({ archivedAt: new Date().toISOString(), lifecycle: "active" }), false);
});

test("activePlan resolves to the newest open match, not array order", async () => {
  const older = await store.createPlan({ tutorId: TUTOR, studentId: STUDENT, durationMinutes: 45 });
  await new Promise((r) => setTimeout(r, 2));
  const newer = await store.createPlan({ tutorId: TUTOR, studentId: STUDENT, durationMinutes: 45 });
  // Both exist on disk at once only because this test bypassed the guard on
  // purpose, to prove resolution is deterministic even if it ever happens.
  const resolved = await plans.activePlan(TUTOR, { studentId: STUDENT });
  assert.equal(resolved.id, newer.id, "newest open plan wins");
  assert.notEqual(resolved.id, older.id);
});

test("createPlanIfSlotFree: concurrent requests make exactly one plan", async () => {
  const student = "student-race";
  const input = { tutorId: TUTOR, studentId: student, durationMinutes: 45 };
  const [a, b] = await Promise.all([
    store.createPlanIfSlotFree(input, plans.isOpenPlan),
    store.createPlanIfSlotFree(input, plans.isOpenPlan),
  ]);
  assert.equal(a.plan.id, b.plan.id, "both calls resolve to the same plan");
  assert.equal(Number(a.created) + Number(b.created), 1, "exactly one of the two actually created it");
  const all = await store.listPlans(TUTOR);
  assert.equal(all.filter((p) => p.studentId === student).length, 1, "only one plan on disk for this student");
});

test("createPlanIfSlotFree: reuses the existing open plan, doesn't duplicate it", async () => {
  const student = "student-reuse";
  const input = { tutorId: TUTOR, studentId: student, durationMinutes: 45 };
  const first = await store.createPlanIfSlotFree(input, plans.isOpenPlan);
  const second = await store.createPlanIfSlotFree(input, plans.isOpenPlan);
  assert.equal(first.created, true);
  assert.equal(second.created, false);
  assert.equal(second.plan.id, first.plan.id);
});

test("restorePlanIfSlotFree: blocked when another plan is already open for the same student", async () => {
  const student = "student-blocked-restore";
  const a = await store.createPlan({ tutorId: TUTOR, studentId: student, durationMinutes: 45 });
  await store.updatePlan(a.id, { archivedAt: new Date().toISOString() }); // archive A
  const b = await store.createPlan({ tutorId: TUTOR, studentId: student, durationMinutes: 45 }); // open plan B
  const result = await store.restorePlanIfSlotFree(a.id, plans.isOpenPlan);
  assert.equal(result.plan, null);
  assert.equal(result.blockedBy, b.id);
  const stillArchived = await store.getPlan(a.id);
  assert.ok(stillArchived.archivedAt, "A was not restored");
});

test("restorePlanIfSlotFree: succeeds when nothing else is open for that student", async () => {
  const student = "student-clean-restore";
  const a = await store.createPlan({ tutorId: TUTOR, studentId: student, durationMinutes: 45 });
  await store.updatePlan(a.id, { archivedAt: new Date().toISOString() });
  const result = await store.restorePlanIfSlotFree(a.id, plans.isOpenPlan);
  assert.ok(result.plan);
  assert.equal(result.plan.archivedAt, undefined);
});

test("restorePlanIfSlotFree: refuses a completed or superseded plan rather than reporting a false success", async () => {
  for (const lifecycle of ["completed", "superseded"]) {
    const student = `student-closed-${lifecycle}`;
    const a = await store.createPlan({ tutorId: TUTOR, studentId: student, durationMinutes: 45 });
    await store.updatePlan(a.id, { archivedAt: new Date().toISOString(), lifecycle });
    const result = await store.restorePlanIfSlotFree(a.id, plans.isOpenPlan);
    assert.equal(result.plan, null, `${lifecycle} plan must not come back as "restored"`);
    assert.equal(result.closed, true);
    const stillClosed = await store.getPlan(a.id);
    assert.ok(stillClosed.archivedAt, `${lifecycle} plan was not left untouched`);
    assert.equal(plans.isOpenPlan(stillClosed), false);
  }
});

test("prerequisiteProblems: a clean, loop-free set has no problems", () => {
  const items = [{ id: "m1" }, { id: "m2", prerequisiteIds: ["m1"] }, { id: "m3", prerequisiteIds: ["m1", "m2"] }];
  assert.deepEqual(plans.prerequisiteProblems(items), []);
});

test("prerequisiteProblems: a reference outside the set is reported", () => {
  const items = [{ id: "m1", prerequisiteIds: ["does-not-exist"] }];
  const problems = plans.prerequisiteProblems(items);
  assert.equal(problems.length, 1);
  assert.match(problems[0], /does-not-exist/);
});

test("prerequisiteProblems: a direct loop is reported", () => {
  const items = [
    { id: "m1", prerequisiteIds: ["m2"] },
    { id: "m2", prerequisiteIds: ["m1"] },
  ];
  assert.deepEqual(plans.prerequisiteProblems(items), ["Prerequisites form a loop."]);
});

test("prerequisiteProblems: a longer loop (m1 -> m2 -> m3 -> m1) is reported", () => {
  const items = [
    { id: "m1", prerequisiteIds: ["m3"] },
    { id: "m2", prerequisiteIds: ["m1"] },
    { id: "m3", prerequisiteIds: ["m2"] },
  ];
  assert.deepEqual(plans.prerequisiteProblems(items), ["Prerequisites form a loop."]);
});

test("a legacy plan with new structured fields all absent still has cards/durationMinutes/createdAt - loads unchanged", async () => {
  const plan = await store.createPlan({ tutorId: TUTOR, studentId: "student-legacy", durationMinutes: 30 });
  assert.equal(plan.lifecycle, undefined);
  assert.equal(plan.goals, undefined);
  assert.equal(plan.milestones, undefined);
  assert.equal(plan.objectives, undefined);
  const reread = await store.getPlan(plan.id);
  assert.deepEqual(reread, plan);
});
