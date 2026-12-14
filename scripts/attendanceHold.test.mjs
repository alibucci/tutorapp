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

// ---- the hold holds on every automatic trigger, and only the tutor lifts it
// (Alibi's review of #151: a debrief save or summary rewrite used to send it).

process.env.DEEPSEEK_API_KEY = "test-only";
delete process.env.RESEND_API_KEY;
delete process.env.TELEGRAM_BOT_TOKEN;
delete process.env.AGENCY_TENANTS;
const { runAutoHomework, buildApplies } = await import("../src/lib/autoHomework.ts");
const { attendanceHolds, holdAfterCorrection } = await import("../src/lib/attendance.ts");
const { syncAttendanceHolds } = await import("../src/lib/attendanceSync.ts");

let modelCalls = 0;
const reply = (content) =>
  new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(content) } }], usage: {} }), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  });
globalThis.fetch = async (url, init) => {
  if (!String(url).includes("api.deepseek.com")) return new Response("{}", { status: 599 });
  modelCalls++;
  const system = JSON.parse(String(init?.body ?? "{}")).messages?.[0]?.content ?? "";
  if (/"LessonSummary"/.test(system)) {
    return reply({ covered: ["go/went"], struggles: [], improvements: [], teachingSignals: [], whatMatters: "Past tense", nextLesson: [], homeworkFocus: "" });
  }
  if (/"ParentMessage"/.test(system)) return reply({ en: "A short message.", zh: "一条消息。" });
  if (/"Homework"/.test(system)) {
    return reply({
      topic: "Past simple",
      skill_ids: [],
      chooseTitle: "Yesterday",
      choose: [1, 2, 3, 4].map((n) => ({ sentence: `Yesterday I ___ thing ${n}.`, options: [`went ${n}`, `go ${n}`, `goed ${n}`], answer: 0, why: "It is over." })),
      buildTitle: "In order",
      build: [1, 2, 3].map((n) => ({ answer: ["I", "saw", `thing${n}`], why: "Who, then what." })),
      catchTitle: "Already happened",
      catchRule: "Keep the past",
      catchWords: [1, 2, 3, 4, 5, 6].map((n) => ({ word: n % 2 ? `went ${n}` : `go ${n}`, keep: n % 2 === 1 })),
    });
  }
  return reply({});
};

async function heldChildLesson(extra = {}) {
  const tutor = await store.createTutor({
    email: `hold-${Math.random().toString(36).slice(2)}@example.test`,
    name: "TEST Hold Tutor (fictional)",
    passwordHash: "not-a-real-password",
  });
  const kid = await store.createStudent("Absent Testling", tutor.id);
  await store.updateStudent(kid.id, { profile: { age: 9, level: "beginner", goal: "school" } });
  const lesson = await store.createLesson({
    title: "Group reading",
    mode: "online",
    capture: "tutor",
    language: "en",
    studentId: kid.id,
    groupId: "g1",
    endedAt: new Date().toISOString(),
    transcript: [{ t: 0, text: "What did you do at the weekend?" }],
    debrief: [{ promptId: "covered", text: "We did past tense" }],
    attendanceHeld: { at: "2026-12-14T09:00:00.000Z" },
    ...extra,
  });
  return store.updateLesson(lesson.id, { debriefAt: new Date().toISOString() });
}

test("a held lesson is not built or sent by any automatic run - a debrief save, a summary rewrite, the page opening", async () => {
  modelCalls = 0;
  const lesson = await heldChildLesson();
  assert.equal(attendanceHolds(lesson), true);
  assert.equal(buildApplies(lesson, {}), false);
  const run = await runAutoHomework(lesson.id);
  assert.equal(run.ok, true);
  const saved = await store.getLesson(lesson.id);
  assert.equal(modelCalls, 0, "no model call for a held child");
  assert.equal(saved.summary, undefined);
  assert.equal(saved.homework, undefined, "nothing built, nothing sent");
});

test("the tutor's Assign lifts the hold, keeps the record, and the usual pipeline builds and sends", async () => {
  modelCalls = 0;
  const lesson = await heldChildLesson();
  // What POST /homework/auto with { release: true } writes before it runs.
  const released = await store.updateLesson(lesson.id, { attendanceHeld: { ...lesson.attendanceHeld, releasedAt: "2026-12-14T10:00:00.000Z" } });
  assert.equal(attendanceHolds(released), false);
  const run = await runAutoHomework(lesson.id);
  assert.equal(run.ok, true, run.ok ? "" : run.error);
  const saved = await store.getLesson(lesson.id);
  assert.ok(saved.homework?.sentAt, "sent once the tutor chose to");
  assert.deepEqual(saved.attendanceHeld, { at: "2026-12-14T09:00:00.000Z", releasedAt: "2026-12-14T10:00:00.000Z" }, "the absence stays on the record");
});

test("holdAfterCorrection: absent holds, anything else lets go, sent or tutor-lifted is never touched", () => {
  const absent = { attendance: { k: "absent" } };
  const present = { attendance: { k: "present" } };
  const now = "N";
  assert.deepEqual(holdAfterCorrection(absent, { studentId: "k" }, now), { hold: { at: "N" } });
  assert.equal(holdAfterCorrection(absent, { studentId: "k", attendanceHeld: { at: "A" } }, now), undefined);
  assert.deepEqual(holdAfterCorrection(present, { studentId: "k", attendanceHeld: { at: "A" } }, now), { release: true });
  assert.deepEqual(holdAfterCorrection({}, { studentId: "k", attendanceHeld: { at: "A" } }, now), { release: true }, "unmarked is not absent");
  assert.equal(holdAfterCorrection(present, { studentId: "k" }, now), undefined);
  assert.equal(holdAfterCorrection(absent, { studentId: "k", homework: { focus: "", sentAt: "S" } }, now), undefined, "sent homework is not taken back");
  assert.equal(holdAfterCorrection(present, { studentId: "k", attendanceHeld: { at: "A", releasedAt: "R" } }, now), undefined, "a tutor-lifted hold stays as the tutor left it");
});

test("syncAttendanceHolds: a correction after the split holds or lets go each child's unsent lesson", async () => {
  const held = await heldChildLesson();
  const free = await heldChildLesson({ attendanceHeld: undefined });
  const group = {
    kind: "group",
    groupLessonIds: [held.id, free.id, "gone-lesson"],
    attendance: { [held.studentId]: "present", [free.studentId]: "absent" },
  };
  const letGo = await syncAttendanceHolds(group);
  assert.deepEqual(letGo, [held.id], "only the child no longer absent is let go, to have homework started");
  assert.equal((await store.getLesson(held.id)).attendanceHeld, undefined);
  assert.ok((await store.getLesson(free.id)).attendanceHeld?.at, "newly absent is held");
  assert.deepEqual(await syncAttendanceHolds({ ...group, kind: "single" }), [], "only a group lesson's attendance moves holds");
});
