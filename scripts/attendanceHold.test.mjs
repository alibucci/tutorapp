/**
 * Absent-child homework hold (founder decision, 14 Dec 2026): a child
 * marked absent on a group lesson gets `attendanceHeld` on the lesson split
 * out for them, so the tutor assigns homework by hand instead of it going
 * out on its own. See src/app/api/lessons/[id]/group/split/route.ts and
 * src/lib/types.ts's `attendanceHeld`.
 *
 * This covers the one new piece store.ts/attendance.ts add: the field is
 * actually saved and read back, and the attendance check it is built on
 * reads "absent" and nothing else as held. The read-model row it drives is
 * covered in operations.test.mjs; the route's own wiring (which lessons the
 * auto pipeline is told to skip) is verified live, since it runs the
 * pipeline through next/server's `after`, which only exists inside a real
 * request.
 *
 * Fictional records only. The store writes under process.cwd()/data, so this
 * runs in a temp folder. Run with `npm test`.
 */
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

const ROOT = mkdtempSync(path.join(tmpdir(), "aloudli-attendance-hold-"));
process.chdir(ROOT);

const store = await import("../src/lib/store.ts");
const { attendanceOf } = await import("../src/lib/attendance.ts");

test("a lesson created with attendanceHeld keeps it", async () => {
  const held = await store.createLesson({
    title: "Group reading",
    mode: "online",
    studentId: "kid-a",
    capture: "tutor",
    language: "English",
    groupId: "g1",
    attendanceHeld: { at: "2026-12-14T09:00:00.000Z" },
  });
  const saved = await store.getLesson(held.id);
  assert.deepEqual(saved?.attendanceHeld, { at: "2026-12-14T09:00:00.000Z" });
});

test("a lesson created without it has no such field, same as any other optional one", async () => {
  const ordinary = await store.createLesson({
    title: "One to one",
    mode: "online",
    studentId: "kid-b",
    capture: "tutor",
    language: "English",
  });
  const saved = await store.getLesson(ordinary.id);
  assert.equal(saved?.attendanceHeld, undefined);
});

test("only a mark of exactly absent reads as held - late, left early and unmarked do not", () => {
  const group = { kind: "group", groupStudentIds: ["kid-a", "kid-b", "kid-c", "kid-d"] };
  const marked = {
    ...group,
    attendance: { "kid-a": "absent", "kid-b": "late", "kid-c": "left-early" },
  };
  assert.equal(attendanceOf(marked, "kid-a") === "absent", true, "absent holds");
  assert.equal(attendanceOf(marked, "kid-b") === "absent", false, "late does not hold");
  assert.equal(attendanceOf(marked, "kid-c") === "absent", false, "left early does not hold");
  assert.equal(attendanceOf(marked, "kid-d") === "absent", false, "unmarked does not hold");
});
