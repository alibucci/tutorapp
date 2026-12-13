/**
 * F14-T05 partial-failure checks for the tutor dashboard's read model
 * (operations.ts). A tutor's list is built from many records; one damaged or
 * half-written record must never blank the whole list, hide a real failure,
 * or reorder the rest unpredictably. Fictional records only. Run with
 * `node --import ./scripts/ts-resolve.mjs --test scripts/dashboardPartialFailure.test.mjs`.
 */
import assert from "node:assert/strict";
import { test } from "node:test";

const { lessonOperations, reportOperation, orderOperations } = await import("../src/lib/operations.ts");

const NOW = Date.parse("2026-12-07T12:00:00.000Z");
const lesson = (extra = {}) => ({
  id: "l1", title: "Past tense", studentId: "s1", mode: "online", language: "English", capture: "tutor",
  createdAt: "2026-12-04T10:00:00.000Z", interruptions: [], transcript: [], debrief: [], debriefTranscript: [],
  ...extra,
});
const failedHw = (id) =>
  lesson({
    id,
    startedAt: "2026-12-04T10:00:00.000Z",
    endedAt: "2026-12-04T10:50:00.000Z",
    debrief: [{ id: "covered", answer: "x" }],
    summary: { covered: ["x"], homeworkFocus: "" },
    homework: { focus: "", exercises: [{ kind: "choose", title: "T", rounds: [{ prompt: "I ___.", options: ["a", "b"], answer: 0 }] }] },
    autoFailed: { at: "2026-12-04T11:00:00.000Z", error: "model timeout" },
  });

test("a lesson for a student the roster no longer knows still gets a row, named plainly", () => {
  const rows = lessonOperations([failedHw("a")], new Map(), new Set(), NOW);
  assert.equal(rows.length, 1);
  assert.match(rows[0].title, /your student/);
});

test("one lesson with an unparseable date does not drop or reorder the other rows", () => {
  const bad = failedHw("bad");
  bad.autoFailed.at = "not-a-date";
  const rows = orderOperations(lessonOperations([failedHw("a"), bad, failedHw("c")], new Map([["s1", "Mia"]]), new Set(), NOW));
  assert.equal(rows.length, 3);
  assert.equal(rows[rows.length - 1].id, "lesson:bad");
  assert.ok(rows.every((r) => r.bucket === "failed"));
});

test("a failure keeps its error text, and the failure bucket always sorts first", () => {
  const report = { id: "r1", studentId: "s1", weekEnd: "2026-11-01", generatedAt: "2026-11-02T00:00:00.000Z" };
  const rows = orderOperations([
    reportOperation(report, "Mia", NOW),
    ...lessonOperations([failedHw("a")], new Map([["s1", "Mia"]]), new Set(), NOW),
  ]);
  assert.equal(rows[0].bucket, "failed");
  assert.equal(rows[0].error, "model timeout");
  assert.equal(rows[1].bucket, "overdue");
});

test("a report with a garbage week still opens for review instead of throwing", () => {
  const row = reportOperation({ id: "r2", studentId: "s1", weekEnd: "garbage", generatedAt: "2026-12-06T00:00:00.000Z" }, "Mia", NOW);
  assert.ok(row);
  assert.equal(row.bucket, "approval");
  assert.match(row.detail, /this week/);
});

test("an empty record set yields an empty list, never an error", () => {
  assert.deepEqual(orderOperations(lessonOperations([], new Map(), new Set(), NOW)), []);
});
