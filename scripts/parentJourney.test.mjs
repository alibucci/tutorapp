/**
 * F16-T05 slice 1: weekly-note edge cases that need no pilot - week boundaries,
 * practice-only and empty weeks, and the week text that goes to the model
 * carrying nothing a family must not see. Fictional records only; nothing is
 * sent anywhere and no model is called.
 * Run with: node --import ./scripts/ts-resolve.mjs --test scripts/parentJourney.test.mjs
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { lessonDay, lessonsInWeek, renderWeek, weekBounds } from "../src/lib/parentReport.ts";

const lesson = (id, createdAt, over = {}) => ({
  id,
  studentId: "kid",
  title: `Lesson ${id}`,
  createdAt,
  ...over,
});
const student = (over = {}) => ({
  id: "kid",
  tutorId: "t1",
  name: "Mina Fictional",
  createdAt: "2026-11-01T00:00:00.000Z",
  studentKey: "s-kid",
  parentKey: "p-kid",
  skills: [],
  ...over,
});

test("a Sunday evening in the report zone belongs to that week, not the next", () => {
  // 2026-12-06 is a Sunday; 15:30Z is 23:30 in UTC+8.
  const { start, end } = weekBounds(new Date("2026-12-06T15:30:00.000Z"));
  assert.equal(start, "2026-11-30");
  assert.equal(end, "2026-12-06");
  // 16:30Z is already Monday 00:30 in UTC+8: the next week.
  assert.equal(weekBounds(new Date("2026-12-06T16:30:00.000Z")).start, "2026-12-07");
});

test("week edges are inclusive and neighbouring weeks stay out", () => {
  const rows = [
    lesson("before", "2026-11-29T15:00:00.000Z"), // Sun 23:00 local, previous week
    lesson("first", "2026-11-29T16:00:00.000Z"), // Mon 00:00 local
    lesson("last", "2026-12-06T15:59:00.000Z"), // Sun 23:59 local
    lesson("after", "2026-12-06T16:00:00.000Z"), // next Mon 00:00 local
  ];
  assert.deepEqual(
    lessonsInWeek(rows, "2026-11-30", "2026-12-06").map((l) => l.id),
    ["first", "last"],
  );
  assert.equal(lessonDay("2026-11-29T16:00:00.000Z"), "2026-11-30");
});

test("extra homework is not a lesson: a practice-only week has no lessons to report", () => {
  const rows = [lesson("p1", "2026-12-02T08:00:00.000Z", { kind: "practice" })];
  assert.deepEqual(lessonsInWeek(rows, "2026-11-30", "2026-12-06"), []);
});

test("lessons come back in the order they happened, whatever order they were stored", () => {
  const rows = [lesson("b", "2026-12-03T08:00:00.000Z"), lesson("a", "2026-12-01T08:00:00.000Z")];
  assert.deepEqual(lessonsInWeek(rows, "2026-11-30", "2026-12-06").map((l) => l.id), ["a", "b"]);
});

test("a week with no lessons and no tracked topics says so plainly, with no invented content", () => {
  const text = renderWeek([], student());
  assert.match(text, /\(no topics tracked yet\)/);
  assert.match(text, /\(no lessons this week\)/);
});

test("a lesson with no summary is marked as such, not filled in", () => {
  const text = renderWeek([lesson("x", "2026-12-02T08:00:00.000Z")], student());
  assert.match(text, /\(no summary generated for this lesson\)/);
});

test("the week text carries a tutor's private skill note for no one", () => {
  const kid = student({
    skills: [
      {
        id: "sk1",
        topic: "Past tense",
        status: "improving",
        note: "PRIVATE-TUTOR-NOTE: parent is difficult",
        firstSeen: "2026-11-02T00:00:00.000Z",
        lastSeen: "2026-12-02T00:00:00.000Z",
        lessonIds: ["l1"],
      },
    ],
  });
  const text = renderWeek([lesson("l1", "2026-12-02T08:00:00.000Z")], kid);
  assert.ok(!text.includes("PRIVATE-TUTOR-NOTE"), "tutor notes stay out of the model's week");
});

// ---- Slice 2: evidence digest is order- and read-time-independent (the approval depends on it) ----
import { reportEvidence } from "../src/lib/reportApproval.ts";

const NOW = "2026-12-08T09:00:00.000Z";
const LATER = "2026-12-09T09:00:00.000Z";
const WEEK_END = "2026-12-06";
const kid = student({ archivedAt: undefined });

test("the evidence digest ignores lesson order and the time it was read", () => {
  const a = lesson("a", "2026-12-01T10:00:00.000Z");
  const b = lesson("b", "2026-12-02T10:00:00.000Z");
  assert.equal(reportEvidence([a, b], kid, WEEK_END, NOW).digest, reportEvidence([b, a], kid, WEEK_END, LATER).digest);
  assert.notEqual(reportEvidence([a], kid, WEEK_END, NOW).digest, reportEvidence([a, b], kid, WEEK_END, NOW).digest);
});
