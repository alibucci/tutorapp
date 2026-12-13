/**
 * UI/UX V2 group lesson: attendance as the tutor marks it.
 *
 * What this checks:
 * - an unmarked child is "unknown", never assumed present;
 * - only this group lesson's own children keep a mark, only with a known
 *   mark, and "unknown" is not stored;
 * - a lesson that is not a group lesson takes no attendance at all;
 * - the counts cover every child in the lesson.
 *
 * Fictional ids only.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { attendanceCounts, attendanceOf, cleanAttendance } from "../src/lib/attendance.ts";

const group = { kind: "group", groupStudentIds: ["kid-a", "kid-b", "kid-c"] };

test("an unmarked child is unknown, never assumed present", () => {
  assert.equal(attendanceOf({}, "kid-a"), "unknown");
  assert.equal(attendanceOf({ attendance: { "kid-a": "late" } }, "kid-a"), "late");
  assert.equal(attendanceOf({ attendance: { "kid-a": "asleep" } }, "kid-a"), "unknown");
});

test("only this lesson's children keep a mark, and unknown is not stored", () => {
  const marks = cleanAttendance(group, {
    "kid-a": "present",
    "kid-b": "unknown",
    "kid-c": "maybe",
    "someone-else": "present",
  });
  assert.deepEqual(marks, { "kid-a": "present" });
});

test("a lesson that is not a group lesson takes no attendance", () => {
  assert.equal(cleanAttendance({ kind: undefined, groupStudentIds: undefined }, { "kid-a": "present" }), null);
});

test("the counts cover every child in the lesson", () => {
  const c = attendanceCounts({ ...group, attendance: { "kid-a": "present", "kid-b": "absent" } });
  assert.equal(c.total, 3);
  assert.equal(c.present, 1);
  assert.equal(c.absent, 1);
  assert.equal(c.unknown, 1);
});
