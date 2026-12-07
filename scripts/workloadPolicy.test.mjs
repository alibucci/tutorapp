/**
 * Adaptive workload (F13-T02): the agency's policy and the learner's state,
 * turned into the schedule that is really in force - on a fixed clock, with
 * fictional data only. No store, no model, no writes: the rule is pure, and
 * that is part of what is tested.
 *
 * Run with `node --import ./scripts/ts-resolve.mjs --test scripts/workloadPolicy.test.mjs`.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { decide, effectiveSchedule, instantOf, latestSlot, nextSlot, scheduleView, workloadOf } from "../src/lib/schedule.ts";

// Wednesday 25 Nov 2026, 17:30 in Shanghai (UTC+8) = 09:30 UTC.
const WED_1730 = Date.UTC(2026, 10, 25, 9, 30);
const DAY = 86_400_000;

const base = {
  enabled: true,
  reviewDays: [3, 5], // Wednesday, Friday
  time: "17:00",
  timezone: "Asia/Shanghai",
  minutes: 10,
  maxPerWeek: 5,
  mode: "auto",
  updatedAt: "2026-11-01T00:00:00Z",
};

const policy = (over = {}) => ({
  template: { reviewDays: [3], time: "17:00", timezone: "Asia/Shanghai", minutes: 10, maxPerWeek: 2, mode: "approval" },
  requireApproval: false,
  maxPerWeekCap: 2,
  updatedAt: "2026-11-01T00:00:00Z",
  ...over,
});

const review = (over = {}) => ({
  id: "r",
  by: "schedule",
  createdAt: new Date(WED_1730 - 2 * DAY).toISOString(),
  sent: true,
  done: true,
  setAside: false,
  ...over,
});

const reason = (eff, code) => eff.reasons.find((r) => r.code === code);

test("the agency's cap lowers the learner's own weekly number, never raises it", () => {
  const eff = effectiveSchedule(base, [], policy({ maxPerWeekCap: 2 }), WED_1730);
  assert.equal(eff.schedule.maxPerWeek, 2, "5 a week meets a cap of 2");
  assert.match(reason(eff, "cap").text, /limit is 2 a week/);
  assert.match(reason(eff, "cap").text, /5 is lowered to 2/);

  const roomy = effectiveSchedule(base, [], policy({ maxPerWeekCap: 5 }), WED_1730);
  assert.equal(roomy.schedule.maxPerWeek, 5, "a cap at or above the learner's own number changes nothing");
  assert.equal(reason(roomy, "cap"), undefined);

  const none = effectiveSchedule(base, [], null, WED_1730);
  assert.equal(none.schedule.maxPerWeek, 5, "with no policy the learner's own number stands");
  assert.deepEqual(none.reasons, []);
});

test("a learner with no schedule of their own starts from the template, still within the cap", () => {
  const eff = effectiveSchedule(undefined, [], policy({ maxPerWeekCap: 5 }), WED_1730);
  assert.equal(eff.schedule.enabled, false);
  assert.equal(eff.schedule.maxPerWeek, 2, "the template asks for 2");
  assert.deepEqual(eff.schedule.reviewDays, [3]);
});

test("a policy changed mid-week applies to the next slot, and touches nothing already sent", () => {
  const sent = [review({ id: "a" }), review({ id: "b", createdAt: new Date(WED_1730 - DAY).toISOString() })];
  const before = structuredClone(sent);
  const stored = structuredClone(base);
  const eff = effectiveSchedule(base, sent, policy({ maxPerWeekCap: 2 }), WED_1730);

  assert.equal(eff.schedule.maxPerWeek, 2);
  assert.equal(decide(eff.schedule, sent, WED_1730).kind, "skip", "two already sent is the new limit");
  assert.deepEqual(sent, before, "the already-sent reviews are not touched");
  assert.deepEqual(base, stored, "the learner's stored schedule is not rewritten");
  assert.equal(eff.schedule.mode, "auto", "the learner's own delivery choice is kept");
});

test("the queue acts on a later slot when the cap is raised, but never re-opens one already passed", () => {
  const one = [review({ id: "a" })];
  const tight = effectiveSchedule(base, one, policy({ maxPerWeekCap: 1 }), WED_1730);
  assert.equal(decide(tight.schedule, one, WED_1730).kind, "skip");
  const wide = effectiveSchedule(base, one, policy({ maxPerWeekCap: 3 }), WED_1730);
  assert.equal(decide(wide.schedule, one, WED_1730).kind, "make");
  assert.equal(decide(wide.schedule, one, WED_1730).slot.key, "2026-11-25", "the slot is the current one, not a past one");
});

test("a learner who fell behind is held back, never given a heavier week", () => {
  const behind = [review({ id: "a", done: false, createdAt: new Date(WED_1730 - 2 * DAY).toISOString() })];
  const eff = effectiveSchedule(base, behind, policy({ maxPerWeekCap: 5 }), WED_1730);
  assert.equal(eff.workload.open, true);
  assert.equal(eff.schedule.maxPerWeek, 5, "the load is not raised to make up for the missed one");
  assert.match(reason(eff, "behind").text, /nothing is added to catch up/);
  assert.equal(decide(eff.schedule, behind, WED_1730).kind, "defer", "the next slot is held back");
});

test("a missed review is not counted as this week's work, and is never marked wrong", () => {
  const missed = [review({ id: "old", done: false, createdAt: new Date(WED_1730 - 8 * DAY).toISOString() })];
  const load = workloadOf(missed, WED_1730);
  assert.equal(load.thisWeek, 0, "older than seven days, so it is not this week's load");
  assert.equal(load.open, true, "but it is still open, so nothing piles up on top of it");
  const eff = effectiveSchedule(base, missed, policy({ maxPerWeekCap: 5 }), WED_1730);
  assert.match(reason(eff, "behind").text, /not marked wrong/);
  assert.equal(missed[0].done, false, "the rule only reads the review; it never rewrites it as a result");
});

test("a full week is flagged with the number the policy allows", () => {
  const two = [review({ id: "a" }), review({ id: "b", createdAt: new Date(WED_1730 - DAY).toISOString() })];
  const eff = effectiveSchedule(base, two, policy({ maxPerWeekCap: 2 }), WED_1730);
  assert.match(reason(eff, "full").text, /2 of 2 scheduled/);
  assert.equal(decide(eff.schedule, two, WED_1730).kind, "skip");
});

test("agency approval holds auto delivery, and the learner's own choice stays as they set it", () => {
  const eff = effectiveSchedule(base, [], policy({ requireApproval: true }), WED_1730);
  assert.equal(eff.schedule.mode, "approval");
  assert.match(reason(eff, "approval").text, /tutor to approve/);
  assert.equal(base.mode, "auto", "the stored choice is not rewritten");
  // A tutor's own "I approve practice first" also holds, without an agency reason.
  const own = effectiveSchedule(base, [], null, WED_1730, true);
  assert.equal(own.schedule.mode, "approval");
  assert.equal(reason(own, "approval"), undefined);
  // Manual stays manual whatever the policy asks.
  assert.equal(effectiveSchedule({ ...base, mode: "manual" }, [], policy({ requireApproval: true }), WED_1730).schedule.mode, "manual");
});

test("time zone and daylight saving are left exactly as the learner set them", () => {
  const london = { ...base, timezone: "Europe/London", reviewDays: [0], time: "09:00" };
  const eff = effectiveSchedule(london, [], policy({ maxPerWeekCap: 2 }), WED_1730);
  assert.equal(eff.schedule.timezone, "Europe/London");
  assert.equal(eff.schedule.time, "09:00");
  assert.deepEqual(eff.schedule.reviewDays, [0]);
  // Sunday 25 Oct 2026: the clocks go back; 09:00 local is 09:00 UTC.
  const slot = nextSlot(eff.schedule, Date.UTC(2026, 9, 24, 12, 0));
  assert.equal(slot.key, "2026-10-25");
  assert.equal(new Date(slot.at).toISOString(), "2026-10-25T09:00:00.000Z");
  assert.equal(latestSlot(eff.schedule, Date.UTC(2026, 9, 25, 10, 0)).key, "2026-10-25");
  // Shanghai has no daylight saving that day: the same wall clock is 01:00 UTC.
  assert.equal(new Date(instantOf(2026, 10, 25, 9, 0, "Asia/Shanghai")).toISOString(), "2026-10-25T01:00:00.000Z");
});

test("the tutor's view shows the schedule in force, with the reason for the lighter load", () => {
  const view = scheduleView(base, WED_1730, policy({ maxPerWeekCap: 2 }), []);
  assert.equal(view.schedule.maxPerWeek, 2);
  assert.equal(view.next, "Fri 27 Nov, 17:00");
  assert.match(view.reasons.find((r) => r.code === "cap").text, /lowered to 2/);
});
