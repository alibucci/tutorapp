/**
 * Flexible lesson scheduling (FF-005) and the operations the copilot uses
 * (FF-001): one schedule, dated changes that leave the series alone, a
 * series change from a date on, custom lengths, conflicts shown. Fictional
 * schedules only. Run with `npm test`.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { readLessonTimes, occurrencesOn, occurrencesBetween, scheduleConflicts, usualLessons, lessonTimesText } from "../src/lib/lessonTimes.ts";
import { applyScheduleOp, describeScheduleOp } from "../src/lib/scheduleOps.ts";

const TODAY = "2026-12-14"; // a Monday
const stamp = (t) => ({ ...t, updatedAt: "2026-12-14T00:00:00.000Z" });
const apply = (t, op) => {
  const r = applyScheduleOp(t && stamp(t), op, TODAY);
  assert.equal(r.ok, true, r.ok ? "" : r.error);
  return r.times === false ? undefined : stamp(r.times);
};
const sunday = () => apply(undefined, { op: "set_weekly", slots: [{ day: 0, time: "15:30" }], minutes: 70 });

test("a weekly Sunday 15:30-16:40 lesson (70 minutes, not a preset)", () => {
  const t = sunday();
  assert.deepEqual(occurrencesOn(t, "2026-12-20").map((o) => `${o.time}-${o.end}`), ["15:30-16:40"]);
  assert.equal(occurrencesOn(t, "2026-12-21").length, 0);
  assert.equal(lessonTimesText(t), "Sun 15:30–16:40");
});

test("one date changed, the series untouched", () => {
  let t = sunday();
  t = apply(t, { op: "move_once", date: "2026-12-20", time: "15:30", toDate: "2026-12-19", toTime: "10:00" });
  assert.deepEqual(occurrencesOn(t, "2026-12-20"), [], "not on the 20th");
  assert.deepEqual(occurrencesOn(t, "2026-12-19").map((o) => [o.time, o.end, o.kind]), [["10:00", "11:10", "moved"]], "on the 19th instead, same length");
  assert.equal(occurrencesOn(t, "2026-12-27").length, 1, "the next Sunday as usual");
  t = apply(t, { op: "cancel_once", date: "2027-01-03", time: "15:30" });
  assert.equal(occurrencesOn(t, "2027-01-03").length, 0);
  assert.equal(occurrencesOn(t, "2027-01-10").length, 1);
});

test("a second lesson in one week, and two on the same day", () => {
  let t = sunday();
  t = apply(t, { op: "add_once", date: "2026-12-16", time: "17:00", minutes: 45 });
  t = apply(t, { op: "add_slot", day: 0, time: "10:00", minutes: 30 });
  assert.equal(occurrencesBetween(t, "2026-12-14", "2026-12-20").length, 3);
  assert.deepEqual(occurrencesOn(t, "2026-12-20").map((o) => `${o.time}-${o.end}`), ["10:00-10:30", "15:30-16:40"], "each slot keeps its own length");
});

test("the future series changed from a date on, the weeks before kept", () => {
  let t = sunday();
  t = apply(t, { op: "set_weekly", slots: [{ day: 2, time: "18:00" }, { day: 4, time: "18:00" }], minutes: 60, from: "2027-01-04" });
  assert.equal(occurrencesOn(t, "2026-12-27").length, 1, "still Sunday before the change");
  assert.equal(occurrencesOn(t, "2027-01-10").length, 0, "no Sunday after it");
  assert.deepEqual(occurrencesBetween(t, "2027-01-04", "2027-01-10").map((o) => o.date), ["2027-01-05", "2027-01-07"]);
  assert.match(describeScheduleOp({ op: "set_weekly", slots: [{ day: 2, time: "18:00" }], minutes: 60, from: "2027-01-04" }), /^From Mon 4 Jan, every week: Tuesday 18:00–19:00/);
});

test("a flexible week: a planned number, no invented lessons", () => {
  const t = apply(undefined, { op: "set_per_week", perWeek: 2 });
  assert.equal(t.perWeek, 2);
  assert.equal(occurrencesBetween(t, "2026-12-14", "2027-01-31").length, 0, "a plan is not a booking");
  assert.equal(lessonTimesText(t), "About 2 a week, no fixed days");
  const dated = apply(t, { op: "add_once", date: "2026-12-18", time: "16:00", minutes: 50 });
  assert.equal(occurrencesBetween(dated, "2026-12-14", "2026-12-20").length, 1);
});

test("nothing in the past is changed, and nonsense is refused in words", () => {
  const t = stamp(sunday());
  for (const op of [
    { op: "cancel_once", date: "2026-12-13", time: "15:30" },
    { op: "add_once", date: "2026-12-01", time: "10:00" },
    { op: "cancel_once", date: "2026-12-21", time: "15:30" },
    { op: "add_slot", day: 0, time: "15:30" },
    { op: "set_length", minutes: 5 },
    { op: "add_once", date: "2026-12-20", time: "15:30" },
  ]) {
    const r = applyScheduleOp(t, op, TODAY);
    assert.equal(r.ok, false, JSON.stringify(op));
    assert.ok(r.error.length > 10);
  }
});

test("conflicts with the tutor's other lessons are found, touching end-to-start is not one", () => {
  const mine = sunday();
  const others = [
    { name: "Other Testling", times: stamp(readLessonTimes({ slots: [{ day: 0, time: "16:00" }], minutes: 45 }, TODAY)) },
    { name: "Back To Back", times: stamp(readLessonTimes({ slots: [{ day: 0, time: "16:40" }], minutes: 30 }, TODAY)) },
  ];
  const found = scheduleConflicts(mine, others, TODAY, 14);
  assert.deepEqual(found.map((c) => `${c.date} ${c.with}`), ["2026-12-20 Other Testling", "2026-12-27 Other Testling"]);
});

test("a schedule saved before FF-005 reads exactly as it did", () => {
  const legacy = { slots: [{ day: 2, time: "16:30" }, { day: 4, time: "16:30" }], minutes: 45, updatedAt: "2026-11-01T00:00:00.000Z" };
  assert.deepEqual(readLessonTimes({ slots: legacy.slots, minutes: 45 }, TODAY), { slots: legacy.slots, minutes: 45 });
  assert.deepEqual(usualLessons({ lessonTimes: legacy }).map((l) => l.end), ["17:15", "17:15"]);
  assert.equal(occurrencesOn(legacy, "2026-12-15").length, 1);
  assert.equal(readLessonTimes({ slots: [], minutes: 45 }, TODAY), false, "nothing left is cleared, as before");
});

test("dated changes long past are dropped on save; bad dates refused", () => {
  const kept = readLessonTimes({ slots: [{ day: 0, time: "15:30" }], minutes: 70, cancelled: [{ date: "2026-09-01", time: "15:30" }, { date: "2026-12-20", time: "15:30" }] }, TODAY);
  assert.deepEqual(kept.cancelled, [{ date: "2026-12-20", time: "15:30" }]);
  assert.equal(readLessonTimes({ slots: [], extra: [{ date: "2026-02-30", time: "10:00", minutes: 45 }] }, TODAY), null);
  assert.equal(readLessonTimes({ slots: [{ day: 0, time: "10:00", minutes: 500 }] }, TODAY), null);
});

test("a cancelled or moved date is put back whole", () => {
  let t = sunday();
  t = apply(t, { op: "move_once", date: "2026-12-20", time: "15:30", toDate: "2026-12-19", toTime: "10:00" });
  t = apply(t, { op: "restore_once", date: "2026-12-20", time: "15:30" });
  assert.deepEqual(occurrencesOn(t, "2026-12-20").map((o) => [o.time, o.kind]), [["15:30", "usual"]]);
  assert.equal(occurrencesOn(t, "2026-12-19").length, 0, "the moved copy is gone too");
  t = apply(t, { op: "cancel_once", date: "2026-12-27", time: "15:30" });
  t = apply(t, { op: "restore_once", date: "2026-12-27", time: "15:30" });
  assert.equal(occurrencesOn(t, "2026-12-27").length, 1);
  const again = applyScheduleOp(t, { op: "restore_once", date: "2026-12-27", time: "15:30" }, TODAY);
  assert.equal(again.ok, false, "nothing to put back");
  assert.match(describeScheduleOp({ op: "restore_once", date: "2026-12-27", time: "15:30" }), /back as usual/);
});
