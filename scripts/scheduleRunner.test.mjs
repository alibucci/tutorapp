/**
 * The learning schedule's runner end to end (F12-T04): what happens to the
 * queue when the ticker runs, including two runs at once. The decision logic
 * has its own tests (scripts/schedule.test.mjs, on a fixed clock); this file
 * checks the part that acts - the slot claim, the one review it makes, the
 * pause that is honoured, the slot missed while the app was off, and the
 * weekly limit - against a real store in a temp folder and a stubbed model.
 *
 * Fictional learner only. Run with `npm test`.
 */
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

process.chdir(mkdtempSync(path.join(tmpdir(), "aloudli-schedule-runner-")));
process.env.DEEPSEEK_API_KEY = "test-only";
// The runner only works for a tutor on the continuous-learning list.
process.env.LEARNING_TUTORS = "*";

const plan = {
  kinds: ["choose", "build"],
  numbers: {
    only: false,
    add: false,
    subtract: false,
    multiply: false,
    divide: false,
    upTo: 100,
    tables: [],
    counting: false,
    countTo: 20,
    countBy: [],
    topic: "Past simple",
    chooseTitle: "Yesterday",
    buildTitle: "In order",
    catchTitle: "What already happened",
  },
};
const chooseRound = (n) => ({ sentence: `Yesterday I ___ thing ${n}.`, options: [`went ${n}`, `go ${n}`, `goed ${n}`], answer: 0, why: "Yesterday is over, so it is went." });
const buildRound = (n) => ({ answer: ["I", "saw", `thing${n}`], why: "Who did it, then what." });
const games = {
  topic: "Past simple",
  skill_ids: ["sk-past"],
  chooseTitle: "Yesterday",
  chooseSkill: "sk-past",
  choose: [1, 2, 3, 4].map(chooseRound),
  buildTitle: "In order",
  buildSkill: "sk-order",
  build: [1, 2, 3].map(buildRound),
};
globalThis.fetch = async (_url, init) => {
  const body = JSON.parse(String(init?.body ?? "{}"));
  const system = body.messages?.[0]?.content ?? "";
  const content = /"Plan"/.test(system) ? JSON.stringify(plan) : JSON.stringify(games);
  return new Response(JSON.stringify({ choices: [{ message: { content } }], usage: {} }), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  });
};

const store = await import("../src/lib/store.ts");
const { runSchedule } = await import("../src/lib/scheduler.ts");

const now = Date.UTC(2026, 11, 7, 9, 0); // a fixed "now" for every case
const today = new Date(now).getUTCDay();
const day = (n) => new Date(now - n * 86_400_000).toISOString();
const skill = (id, topic) => ({
  id,
  topic,
  status: "improving",
  note: "Say what happened",
  firstSeen: day(30),
  lastSeen: day(3),
  lessonIds: ["l1"],
  evidence: [
    { at: day(20), source: "lesson", lessonId: "l1", status: "improving" },
    { at: day(10), source: "homework", lessonId: "l2", kind: "choose", right: 2, total: 4 },
  ],
});
const schedule = (over = {}) => ({
  enabled: true,
  reviewDays: [today],
  time: "08:00",
  timezone: "UTC",
  minutes: 10,
  maxPerWeek: 2,
  mode: "auto",
  updatedAt: day(0),
  ...over,
});
async function learner(over = {}) {
  const student = await store.createStudent("TEST Runner (fictional)", "tutor-runner");
  await store.updateStudent(student.id, {
    profile: { age: 11, level: "beginner", shortTasks: false },
    skills: [skill("sk-past", "Past simple"), skill("sk-order", "Word order in questions")],
    schedule: schedule(over.schedule),
    ...over.rest,
  });
  return (await store.getStudent(student.id)).id;
}
const reviews = async (id) => (await store.listLessons(id)).filter((l) => l.review);

test("two runs at once make one review, not two", async () => {
  const id = await learner();
  const results = await Promise.all([runSchedule(id, now), runSchedule(id, now)]);
  const made = results.filter(Boolean);
  assert.equal(made.length, 1, "the second run found the slot already claimed");
  assert.equal(made[0].outcome, "sent", "auto mode sends it");
  assert.equal((await reviews(id)).length, 1);
  const after = await store.getStudent(id);
  assert.equal(after.schedule.lastSlot, "2026-12-07");
  assert.equal(after.schedule.log.length, 1);
});

test("a slot already dealt with is never ticked again", async () => {
  const id = await learner();
  const first = await runSchedule(id, now);
  assert.equal(first?.outcome, "sent");
  assert.equal(await runSchedule(id, now), null);
  assert.equal((await reviews(id)).length, 1);
});

test("pause is honoured: nothing is made while the tutor has it paused", async () => {
  const id = await learner({ schedule: { pausedAt: day(1) } });
  assert.equal(await runSchedule(id, now), null);
  assert.equal((await reviews(id)).length, 0);
});

test("a slot missed while the app was off is let go, never made late", async () => {
  // The learner's slot was yesterday; the app comes back more than 12 h later.
  const id = await learner({ schedule: { reviewDays: [(today + 6) % 7], time: "08:00" } });
  const event = await runSchedule(id, now);
  assert.equal(event?.outcome, "skipped");
  assert.match(event.reason, /offline|late/i);
  assert.equal((await reviews(id)).length, 0, "no review is written for a slot that is gone");
  const after = await store.getStudent(id);
  assert.equal(after.schedule.log.length, 1, "but it is written down, so the tutor can see why");
});

test("the weekly limit holds, and a skipped slot does not count against the child", async () => {
  const id = await learner({ schedule: { maxPerWeek: 1 } });
  // One review already made by the schedule and finished by the child before this slot.
  const earlier = await store.createLesson({
    title: "Smart Review · earlier",
    kind: "practice",
    request: "Smart Review",
    review: { reason: "", skillIds: [], minutes: 10, by: "schedule" },
    studentId: id,
    mode: "online",
    capture: "tutor",
    language: "en",
    startedAt: day(2),
    endedAt: day(2),
  });
  await store.updateLesson(earlier.id, {
    homework: {
      focus: "",
      sentAt: day(2),
      exercises: [{ kind: "choose", topic: "Past simple", rounds: [] }],
      results: [{ kind: "choose", index: 0, topic: "Past simple", right: 1, total: 1, finishedAt: day(1), firstRight: 1, firstTotal: 1, attempts: 1 }],
    },
  });
  const event = await runSchedule(id, now);
  assert.equal(event?.outcome, "skipped");
  assert.match(event.reason, /week/i);
  assert.equal((await reviews(id)).length, 1, "only the earlier one exists");
});

test("a paused or off learner is not touched even when the ticker runs for everyone", async () => {
  const paused = await learner({ schedule: { pausedAt: day(0) } });
  const off = await learner({ schedule: { enabled: false } });
  assert.equal(await runSchedule(paused, now), null);
  assert.equal(await runSchedule(off, now), null);
  assert.equal((await reviews(paused)).length, 0);
  assert.equal((await reviews(off)).length, 0);
});
