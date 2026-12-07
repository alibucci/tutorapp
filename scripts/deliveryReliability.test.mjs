/**
 * Reliable delivery for the learning schedule (F13-T04): a slot that is
 * claimed is never made twice, a finished failure gets one retry inside the
 * slot's own window, both attempts stay on the record, a run cut off by a
 * restart leaves a visible entry instead of nothing, and the tutor's notice
 * goes out only once the review behind it really exists and waits.
 *
 * Fictional learner only. A real temp store, a stubbed model, and a stubbed
 * Telegram - no network. Run with
 * `node --import ./scripts/ts-resolve.mjs --test scripts/deliveryReliability.test.mjs`.
 */
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

process.chdir(mkdtempSync(path.join(tmpdir(), "aloudli-delivery-")));
process.env.DEEPSEEK_API_KEY = "test-only";
// The runner only works for a tutor on the continuous-learning list.
process.env.LEARNING_TUTORS = "*";
// Telegram is configured, so a notice that fires is visible to the test.
process.env.TELEGRAM_BOT_TOKEN = "test-only-bot";
delete process.env.RESEND_API_KEY;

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
const chooseRound = (n) => ({
  sentence: `Yesterday I ___ thing ${n}.`,
  options: [`went ${n}`, `go ${n}`, `goed ${n}`],
  answer: 0,
  why: "Yesterday is over, so it is went.",
});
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

const reply = (body, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

/** Model calls fail while this is on; Telegram messages are collected. */
let modelFails = false;
/** Held model calls: a run that is stuck mid-flight, as a dying server is. */
let gate = null;
const telegram = [];
globalThis.fetch = async (url, init) => {
  const href = String(url);
  if (href.includes("api.telegram.org")) {
    telegram.push(JSON.parse(String(init?.body ?? "{}")));
    return reply({ ok: true, result: {} });
  }
  if (modelFails) return reply({ error: { message: "test-only failure" } }, 400);
  if (gate) await gate;
  const body = JSON.parse(String(init?.body ?? "{}"));
  const system = body.messages?.[0]?.content ?? "";
  const content = /"Plan"/.test(system) ? JSON.stringify(plan) : JSON.stringify(games);
  return reply({ choices: [{ message: { content } }], usage: {} });
};

const store = await import("../src/lib/store.ts");
const { runSchedule } = await import("../src/lib/scheduler.ts");
const { LATE_LIMIT_MS } = await import("../src/lib/schedule.ts");
const { scheduleOperation } = await import("../src/lib/operations.ts");
const { withoutLessons } = await import("../src/lib/deletion.ts");

const now = Date.UTC(2026, 11, 7, 9, 0);
const TICK = 5 * 60_000;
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
const schedule = (mode) => ({
  enabled: true,
  reviewDays: [today],
  time: "08:00",
  timezone: "UTC",
  minutes: 10,
  maxPerWeek: 2,
  mode,
  updatedAt: day(0),
});

let made = 0;
async function learner(mode = "auto") {
  const tutor = await store.createTutor({
    email: `delivery-tutor-${++made}@example.test`,
    name: "TEST Delivery Tutor (fictional)",
    passwordHash: "not-a-real-password",
  });
  await store.updateTutor(tutor.id, {
    telegram: { chatId: "9000001", name: "TEST Delivery Tutor (fictional)", linkedAt: day(1) },
  });
  const student = await store.createStudent("TEST Delivery Learner (fictional)", tutor.id);
  await store.updateStudent(student.id, {
    profile: { age: 11, level: "beginner", shortTasks: false },
    skills: [skill("sk-past", "Past simple"), skill("sk-order", "Word order in questions")],
    schedule: schedule(mode),
  });
  telegram.length = 0;
  return student.id;
}

const reviews = async (id) => (await store.listLessons(id)).filter((l) => l.review);
const logOf = async (id) => (await store.getStudent(id)).schedule.log ?? [];

/** Run once with the model failing, then leave it working again. */
async function failing(fn) {
  modelFails = true;
  try {
    return await fn();
  } finally {
    modelFails = false;
  }
}

async function until(check, ms = 3000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await check()) return;
    await new Promise((r) => setTimeout(r, 10));
  }
  throw new Error("timed out waiting for the run to reach the claim");
}

test("a failed slot is retried once and then really goes out", async () => {
  const id = await learner("auto");

  const first = await failing(() => runSchedule(id, now));
  assert.equal(first?.outcome, "failed");
  assert.equal(first.attempt, 1);
  assert.ok(first.lessonId, "the review made before the failure is named");
  assert.equal((await reviews(id)).length, 1);

  const second = await runSchedule(id, now + TICK);
  assert.equal(second?.outcome, "sent", "the retry sends it");
  assert.equal(second.attempt, 2);
  assert.equal(second.lessonId, first.lessonId, "the retry resumed the same review");

  const log = await logOf(id);
  assert.deepEqual(
    log.map((e) => [e.outcome, e.attempt]),
    [
      ["failed", 1],
      ["sent", 2],
    ],
    "both attempts stay in the log",
  );
  assert.equal((await reviews(id)).length, 1, "never a second review");
  const [lesson] = await reviews(id);
  assert.equal(typeof lesson.homework.sentAt, "string", "it is sent only when the send really happened");
  assert.ok(lesson.homework.exercises.length > 0, "and it has games to send");
});

test("no third attempt: a retry that fails again ends the slot", async () => {
  const id = await learner("auto");

  const first = await failing(() => runSchedule(id, now));
  assert.equal(first?.outcome, "failed");
  const second = await failing(() => runSchedule(id, now + TICK));
  assert.equal(second?.outcome, "failed");
  assert.equal(second.attempt, 2);

  assert.equal(await runSchedule(id, now + 2 * TICK), null, "one retry, never two");
  const log = await logOf(id);
  assert.deepEqual(
    log.map((e) => [e.outcome, e.attempt]),
    [
      ["failed", 1],
      ["failed", 2],
    ],
  );
  assert.equal((await reviews(id)).length, 1, "the retry still never made a second review");
});

test("a retry is never made outside the slot's window", async () => {
  const id = await learner("auto");
  const first = await failing(() => runSchedule(id, now));
  assert.equal(first?.outcome, "failed");

  assert.equal(await runSchedule(id, now + LATE_LIMIT_MS + 60_000), null);
  const log = await logOf(id);
  assert.equal(log.length, 1, "the failed attempt stands; nothing is made late");
});

test("the notice goes out once, and only for a review that really waits", async () => {
  const id = await learner("approval");

  const first = await failing(() => runSchedule(id, now));
  assert.equal(first?.outcome, "failed");
  assert.equal(telegram.length, 0, "a failed attempt tells the tutor nothing");
  assert.equal((await reviews(id))[0].homework.sentAt, undefined, "nothing was sent");

  const second = await runSchedule(id, now + TICK);
  assert.equal(second?.outcome, "awaiting_approval");
  assert.equal(telegram.length, 1, "the review really waits, so one notice");
  assert.match(telegram[0].text, /ready for you to check/);
  assert.doesNotMatch(telegram[0].text, /\bsent\b/i, "it never says sent when nothing was sent");
  assert.equal((await reviews(id))[0].homework.sentAt, undefined, "approval mode sends nothing by itself");

  assert.equal(await runSchedule(id, now + 2 * TICK), null);
  assert.equal(telegram.length, 1, "never a second notice for the same slot");
});

test("a run cut off mid-flight leaves its start on the record and claims the slot", async () => {
  const id = await learner("auto");

  let release;
  gate = new Promise((r) => (release = r));
  const running = runSchedule(id, now);

  // The claim is written before the first model call, so a server that dies
  // during that call still leaves the tutor something to see.
  await until(async () => (await logOf(id)).length > 0);
  const during = await logOf(id);
  assert.equal(during.length, 1);
  assert.equal(during[0].outcome, "failed");
  assert.equal(during[0].pending, true);
  assert.equal(during[0].attempt, 1);

  // Another tick - the same process, or a new one after a restart - does not
  // start a second attempt while the slot is claimed.
  assert.equal(await runSchedule(id, now + 60_000), null);

  gate = null;
  release();
  const done = await running;
  assert.equal(done?.outcome, "sent");
  const after = await logOf(id);
  assert.equal(after.length, 1, "the outcome took the start marker's place");
  assert.equal(after[0].pending, undefined);
  assert.equal(after[0].outcome, "sent");
  assert.equal(await runSchedule(id, now + 2 * 60_000), null);
  assert.equal((await reviews(id)).length, 1);
});

test("a started run is not the tutor's failure while it works, and is once it is stale", async () => {
  const id = await learner("auto");

  let release;
  gate = new Promise((r) => (release = r));
  const running = runSchedule(id, now);
  await until(async () => (await logOf(id)).length > 0);
  const student = await store.getStudent(id);

  // In flight: no failure row, so the dashboard never calls a working run failed.
  assert.equal(scheduleOperation(student, now), null);
  // The server died under it: the same entry becomes the visible, openable failure.
  const stale = scheduleOperation(student, now + 31 * 60_000);
  assert.equal(stale?.bucket, "failed");
  assert.match(stale.detail, /Started but not finished/);
  assert.equal(stale.studentId, id);

  gate = null;
  release();
  await running;
});

test("a failed review the tutor deleted is not quietly made again", async () => {
  const id = await learner("auto");
  const first = await failing(() => runSchedule(id, now));
  assert.equal(first?.outcome, "failed");

  // What deleting a lesson does: the record goes, its trace leaves the schedule's log.
  const student = await store.getStudent(id);
  await store.removeLessonRecord(first.lessonId);
  await store.updateStudent(id, withoutLessons(student, new Set([first.lessonId])) ?? {});

  assert.equal(await runSchedule(id, now + TICK), null, "the retry refused to recreate what was deleted");
  assert.equal((await reviews(id)).length, 0);
  const log = await logOf(id);
  assert.deepEqual(
    log.map((e) => e.outcome),
    ["failed"],
  );
  assert.equal(log[0].deleted, true);
  assert.equal(log[0].reason, first.reason, "the record still says what really happened");
  assert.equal(scheduleOperation(await store.getStudent(id), now + TICK), null, "a deleted failure is not a row to chase");
  assert.equal(await runSchedule(id, now + 2 * TICK), null);
});
