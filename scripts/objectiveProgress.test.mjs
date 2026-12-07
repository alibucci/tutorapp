/**
 * F08-T03, progress on a plan's objectives: each objective's status is read
 * from the cards that name it and the plan checks already recorded on their
 * lessons - met, partly, not yet, or nothing recorded - never from a new
 * model call and never from a finished lesson alone. Fictional data only.
 */
import assert from "node:assert/strict";
import { test } from "node:test";

const { objectiveProgress, milestoneLine, milestoneProgress } = await import("../src/lib/objectiveProgress.ts");

const NOW = "2026-12-07T10:00:00.000Z";
const ob = (id, extra = {}) => ({
  id,
  milestoneId: "m1",
  text: `Can ${id}`,
  successCriteria: "",
  mandatory: false,
  createdAt: NOW,
  ...extra,
});
const card = (id, objectiveIds, status = "planned", lessonId) => ({
  id,
  topic: id,
  words: [],
  goal: "",
  source: "ai",
  status,
  updatedAt: NOW,
  objectiveIds,
  ...(lessonId && { lessonId }),
});
const check = (done = [], partial = [], missed = [], unclear = []) => ({ done, partial, missed, unclear, at: NOW });
const lesson = (id, planCheck) => ({ id, planCheck });
const plan = (objectives, cards) => ({ objectives, cards });
const one = (p, lessons) => {
  assert.equal(p.length, 1);
  return p[0];
};

test("a fully reached, fully checked objective is met - and says why", () => {
  const rows = objectiveProgress(
    plan([ob("a")], [card("c1", ["a"], "done", "l1")]),
    [lesson("l1", check(["Goal done", 'the word "apple"']))],
  );
  const row = one(rows);
  assert.equal(row.status, "met");
  assert.match(row.why, /All 2 points reached, across 1 checked lesson/);
  assert.deepEqual(row.refs, ["l1"]);
  assert.deepEqual(row.points, { done: 2, partial: 0, missed: 0, unclear: 0 });
});

test("some points reached and some not is partly", () => {
  const rows = objectiveProgress(
    plan([ob("a")], [card("c1", ["a"], "done", "l1")]),
    [lesson("l1", check(["x"], ["y"], ["z"], ["w"]))],
  );
  const row = one(rows);
  assert.equal(row.status, "partly");
  assert.match(row.why, /1 of 4 points reached, 1 partly, 1 not reached, 1 the check could not tell/);
});

test("a taught lesson whose points were all missed is not yet - taught is not learnt", () => {
  const rows = objectiveProgress(
    plan([ob("a")], [card("c1", ["a"], "done", "l1")]),
    [lesson("l1", check([], [], ["x", "y"]))],
  );
  const row = one(rows);
  assert.equal(row.status, "not_yet");
  assert.match(row.why, /none of the points the check could tell about were reached/);
});

test("work still planned keeps a reached objective from being met", () => {
  const rows = objectiveProgress(
    plan([ob("a")], [card("c1", ["a"], "done", "l1"), card("c2", ["a"])]),
    [lesson("l1", check(["x"]))],
  );
  const row = one(rows);
  assert.equal(row.status, "partly");
  assert.match(row.why, /1 lesson still planned/);
});

test("missing evidence stays nothing recorded: no card, no lesson, no check, or no verdict", () => {
  const noCards = one(objectiveProgress(plan([ob("a")], []), []));
  assert.equal(noCards.status, "nothing_recorded");
  assert.match(noCards.why, /No lesson on the board/);

  const planned = one(objectiveProgress(plan([ob("a")], [card("c1", ["a"])]), []));
  assert.equal(planned.status, "nothing_recorded");
  assert.match(planned.why, /1 lesson on the board, none taught yet/);

  // Marked done with no check behind it: a finished lesson alone is not met.
  const taughtNoCheck = one(objectiveProgress(plan([ob("a")], [card("c1", ["a"], "done", "l1")]), [lesson("l1", undefined)]));
  assert.equal(taughtNoCheck.status, "nothing_recorded");
  assert.match(taughtNoCheck.why, /taught, but its check has not recorded/);

  const noVerdict = one(objectiveProgress(plan([ob("a")], [card("c1", ["a"], "done", "l1")]), [lesson("l1", check([], [], [], ["x"]))]));
  assert.equal(noVerdict.status, "nothing_recorded");
  assert.match(noVerdict.why, /could not tell/);

  // Only an activity: whether it took place says nothing about the objective.
  const activity = one(
    objectiveProgress(plan([ob("a")], [card("c1", ["a"], "done", "l1")]), [lesson("l1", check(['the activity "Bingo"']))]),
  );
  assert.equal(activity.status, "nothing_recorded");
});

test("a group's check counts once, however many lessons lead back to it", () => {
  const group = lesson("group-1", check(["x", "y", "z"]));
  // The same group lesson read again, and each child's split lesson: one check.
  const rows = objectiveProgress(
    plan([ob("a")], [card("c1", ["a"], "done", "group-1")]),
    [group, { ...group }, lesson("child-1", undefined), lesson("child-2", undefined)],
  );
  const row = one(rows);
  assert.equal(row.status, "met");
  assert.equal(row.checked, 1);
  assert.deepEqual(row.points, { done: 3, partial: 0, missed: 0, unclear: 0 });
  assert.deepEqual(row.refs, ["group-1"]);
});

test("a retired objective is history, never counted as met or shown as current progress", () => {
  const rows = objectiveProgress(
    plan([ob("a"), ob("old", { retiredAt: NOW })], [card("c1", ["a", "old"], "done", "l1")]),
    [lesson("l1", check(["x"]))],
  );
  const old = rows.find((r) => r.id === "old");
  assert.equal(old.status, "history");
  assert.match(old.why, /kept for the record/);
  assert.deepEqual(old.refs, []);
  // The live objective still gets the lesson's evidence.
  assert.equal(rows.find((r) => r.id === "a").status, "met");
  // A milestone's rollup leaves history out.
  assert.equal(milestoneLine(rows), "1 of 1 objective met");
});

test("a moved-away card no longer works on the objective", () => {
  const rows = objectiveProgress(plan([ob("a")], [card("c1", ["a"], "moved", "l1")]), [lesson("l1", check(["x"]))]);
  assert.equal(one(rows).status, "nothing_recorded");
  assert.equal(one(rows).lessons, 0);
});

test("a corrected check changes the status on the next read: nothing is cached", () => {
  const p = plan([ob("a")], [card("c1", ["a"], "done", "l1")]);
  assert.equal(one(objectiveProgress(p, [lesson("l1", check([], [], ["x"]))])).status, "not_yet");
  assert.equal(one(objectiveProgress(p, [lesson("l1", check(["x"]))])).status, "met");
});

test("a milestone's own status is a rollup of its objectives, never a mastery figure", () => {
  const rows = objectiveProgress(
    plan([ob("a"), ob("b")], [card("c1", ["a"], "done", "l1")]),
    [lesson("l1", check(["x"]))],
  );
  const partly = milestoneProgress(rows);
  assert.equal(partly.status, "partly");
  assert.match(partly.why, /1 of 2 objectives met/);
  assert.equal(milestoneProgress(objectiveProgress(plan([ob("z")], []), [])).status, "nothing_recorded");
  const met = milestoneProgress(objectiveProgress(plan([ob("y")], [card("c2", ["y"], "done", "l2")]), [lesson("l2", check(["x"]))]));
  assert.equal(met.status, "met");
});
