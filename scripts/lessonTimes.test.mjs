/**
 * Usual lesson days and times (UI/UX V2, Home's schedule): what a form may
 * send, how a lesson's end is worked out, the fallback to the Smart Review
 * schedule's older lesson days, and the change log. Fictional data only.
 * Run with `npm test`.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { endOf, minuteOfDay, readLessonTimes, usualLessons } from "../src/lib/lessonTimes.ts";
import { applyMemoryWrite, tutorActor } from "../src/lib/memoryPolicy.ts";

test("nothing sent changes nothing; null or no days clears", () => {
  assert.equal(readLessonTimes(undefined), undefined);
  assert.equal(readLessonTimes(null), false);
  assert.equal(readLessonTimes({ slots: [] }), false);
});

test("days and times are checked, tidied and put in week order", () => {
  const t = readLessonTimes({
    slots: [
      { day: 0, time: "10:00" },
      { day: 3, time: "9:05" },
      { day: 1, time: "16:30" },
      { day: 1, time: "16:30" },
    ],
    minutes: 60,
  });
  assert.deepEqual(t, {
    slots: [
      { day: 1, time: "16:30" },
      { day: 3, time: "09:05" },
      { day: 0, time: "10:00" },
    ],
    minutes: 60,
  });
  assert.equal(readLessonTimes({ slots: [{ day: 2, time: "17:00" }] }).minutes, 45, "a length left out is the default");
});

test("anything malformed is refused, not guessed", () => {
  for (const bad of [
    "Mondays",
    [],
    { slots: "Mon" },
    { slots: [{ day: 7, time: "10:00" }] },
    { slots: [{ day: 1.5, time: "10:00" }] },
    { slots: [{ day: 1, time: "24:00" }] },
    { slots: [{ day: 1, time: "" }] },
    { slots: [{ day: 1 }] },
    { slots: [{ day: 1, time: "10:00" }], minutes: 5 },
    { slots: [{ day: 1, time: "10:00" }], minutes: 600 },
    { slots: [{ day: 1, time: "10:00" }], minutes: "45" },
    { slots: Array.from({ length: 15 }, (_, i) => ({ day: i % 7, time: `1${i % 10}:00` })) },
  ]) {
    assert.equal(readLessonTimes(bad), null, JSON.stringify(bad));
  }
});

test("a lesson's end, also past midnight", () => {
  assert.equal(endOf("16:30", 45), "17:15");
  assert.equal(endOf("09:00", 90), "10:30");
  assert.equal(endOf("23:30", 60), "00:30");
  assert.equal(minuteOfDay("01:10"), 70);
  assert.equal(minuteOfDay(undefined), 24 * 60, "a day with no time sorts last");
});

test("times set win; older lesson days show without a time", () => {
  const set = { slots: [{ day: 2, time: "16:30" }], minutes: 45, updatedAt: "2026-12-12T10:00:00.000Z" };
  assert.deepEqual(usualLessons({ lessonTimes: set, schedule: { lessonDays: [4] } }), [
    { day: 2, time: "16:30", end: "17:15" },
  ]);
  assert.deepEqual(usualLessons({ schedule: { lessonDays: [0, 3, 3, 1] } }), [{ day: 1 }, { day: 3 }, { day: 0 }]);
  assert.deepEqual(usualLessons({}), []);
});

test("a change of lesson times is logged; a save that moved nothing is not", () => {
  const student = {
    id: "s1",
    tutorId: "t1",
    name: "Leo Example",
    createdAt: "2026-12-01T00:00:00.000Z",
    studentKey: "k1",
    parentKey: "k2",
    skills: [],
    lessonTimes: { slots: [{ day: 1, time: "16:30" }], minutes: 45, updatedAt: "2026-12-01T00:00:00.000Z" },
  };
  const tutor = tutorActor({ id: "t1", role: "tutor" });
  const moved = applyMemoryWrite(
    student,
    {
      kind: "profile",
      change: () => ({ lessonTimes: { slots: [{ day: 1, time: "17:00" }], minutes: 45, updatedAt: "2026-12-12T00:00:00.000Z" } }),
    },
    tutor,
  );
  assert.equal(moved.outcome, "applied");
  assert.match(moved.change.summary, /lesson times/);

  const same = applyMemoryWrite(
    student,
    { kind: "profile", change: () => ({ lessonTimes: { ...student.lessonTimes, updatedAt: "2026-12-12T00:00:00.000Z" } }) },
    tutor,
  );
  assert.equal(same.outcome, "applied");
  assert.equal(same.change, undefined, "only the date stamp moved");

  const cleared = applyMemoryWrite(student, { kind: "profile", change: () => ({ lessonTimes: undefined }) }, tutor);
  assert.match(cleared.change.summary, /lesson times/);
});
