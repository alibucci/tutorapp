/**
 * F13-T05 verification matrix: one traceable queue from the learning schedule
 * to the three role views (tutor, child, parent), with reliable temporal
 * behaviour, no duplicate delivery and no unauthorised access.
 *
 * What is exercised here, and how:
 * - the queue on a fixed clock, in a real temp store, with a stubbed model and
 *   a stubbed Telegram - never a real timer or sleep: every run gets an
 *   injected `now`, and the clock is only ever advanced by a fixed number of
 *   milliseconds between runs;
 * - daylight saving in London and New York (both changes), time zones, a
 *   learner's local wall clock staying as set;
 * - overlapping work, a missing due date (F13-T02 has no deadline yet), a
 *   delayed tick, the same slot run twice, a missed slot, pause/resume,
 *   cancellation after assignment, a learner offline, capacity overload, a
 *   tutor override, authorisation changes, and legacy records;
 * - the same queue read through the tutor's (`learningOverview`), the child's
 *   (`studentWeek`) and the parent's (`parentWeek`) own functions. Surfaces
 *   that do not exist yet are named "not available" in the comments rather
 *   than faked: F17's agency queue has no per-learner view, and due/overdue
 *   are documented by agencyOversight as "not available" because no deadline
 *   is recorded (F13-T02); F16's weekly note is a completion slice, not a queue.
 * - absence is never an academic score: nothing played is no data, not a
 *   wrong answer (asserted in the offline and missing-due-date cases).
 * - cost/latency: the pure decision path is measured on wall time with no
 *   model calls and no writes; one successful scheduled review is counted as
 *   2 model calls, 1 lesson, 1 log entry, 0 notices in auto mode (and its usage
 *   log is read back at a fixed token count, so the cost is arithmetic, not a
 *   guess).
 *
 * Fictional data only. Run with
 * `node --import ./scripts/ts-resolve.mjs --test scripts/scheduleE2E.test.mjs`.
 */
import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

import { assignmentOf, skillsInOpenReviews } from "../src/lib/assignment.ts";
import { homeworkViewer, unavailableReason } from "../src/lib/accessRules.ts";
import { childProgress } from "../src/lib/childProgress.ts";
import { homeworkDone, progressByTopic } from "../src/lib/homework.ts";
import { analyseLearner, forBrief, forWeeklyNote } from "../src/lib/learningOutputs.ts";
import { learningOverview } from "../src/lib/overview.ts";
import {
  LATE_LIMIT_MS,
  decide,
  effectiveSchedule,
  instantOf,
  latestSlot,
  localParts,
  nextSlot,
  scheduleView,
} from "../src/lib/schedule.ts";
import { nextPracticeInZone, reviewWhyNow, scheduleState, whyNow } from "../src/lib/scheduleControls.ts";
import {
  answeredThisWeek,
  learnerTimezone,
  nextPractice,
  parentWeek,
  queuedReview,
  studentWeek,
  weekBounds,
  whenLong,
  whenShort,
} from "../src/lib/week.ts";

// The store writes under process.cwd(), so chdir before importing it.
const ROOT = mkdtempSync(path.join(tmpdir(), "aloudli-f13-e2e-"));
process.chdir(ROOT);
process.env.DEEPSEEK_API_KEY = "test-only";
process.env.LEARNING_TUTORS = "*";
process.env.TELEGRAM_BOT_TOKEN = "test-only-bot";
delete process.env.AGENCY_TENANTS;
delete process.env.RESEND_API_KEY;

const store = await import("../src/lib/store.ts");
const { runSchedule } = await import("../src/lib/scheduler.ts");
const { readUsage, summariseUsage, smartReviewCost } = await import("../src/lib/usage.ts");

// ---------------------------------------------------------------------------
// Fixed clock and a stubbed model
// ---------------------------------------------------------------------------

const NOW = Date.UTC(2026, 11, 7, 9, 0); // Monday 7 December 2026, 09:00 UTC
const DAY = 86_400_000;
const TICK = 5 * 60_000;
const MON = 1;
const WED = 3;
const SUN = 0;
const iso = (at) => new Date(at).toISOString();
const keyOf = ([y, m, d]) => `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;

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

/** Model calls made so far; Telegram messages received. */
let modelCalls = 0;
const telegram = [];
globalThis.fetch = async (url, init) => {
  const href = String(url);
  if (href.includes("api.telegram.org")) {
    telegram.push(JSON.parse(String(init?.body ?? "{}")));
    return reply({ ok: true, result: {} });
  }
  modelCalls++;
  const body = JSON.parse(String(init?.body ?? "{}"));
  const system = body.messages?.[0]?.content ?? "";
  const content = /"Plan"/.test(system) ? JSON.stringify(plan) : JSON.stringify(games);
  // A fixed bill: two calls per review, the plan then the games.
  return reply({ choices: [{ message: { content } }], usage: { prompt_tokens: 1000, completion_tokens: 500 } });
};

// ---------------------------------------------------------------------------
// Fictional learners
// ---------------------------------------------------------------------------

let made = 0;
const schedule = (over = {}) => ({
  enabled: true,
  reviewDays: [MON],
  time: "08:00",
  timezone: "UTC",
  minutes: 10,
  maxPerWeek: 2,
  mode: "auto",
  updatedAt: iso(NOW - 30 * DAY),
  ...over,
});

const skill = (id, topic) => ({
  id,
  topic,
  status: "improving",
  note: "Say what happened",
  firstSeen: iso(NOW - 40 * DAY),
  lastSeen: iso(NOW - 3 * DAY),
  lessonIds: ["seed"],
  evidence: [
    { at: iso(NOW - 20 * DAY), source: "lesson", lessonId: "seed", status: "improving" },
    { at: iso(NOW - 10 * DAY), source: "homework", lessonId: "seed", kind: "choose", right: 2, total: 4 },
  ],
});

const policy = (over = {}) => ({
  template: { reviewDays: [MON], time: "08:00", timezone: "UTC", minutes: 10, maxPerWeek: 2, mode: "approval" },
  requireApproval: false,
  maxPerWeekCap: 7,
  updatedAt: iso(NOW),
  ...over,
});

async function learner(over = {}) {
  const student = await store.createStudent(`TEST F13 learner ${++made} (fictional)`, over.tutorId ?? `f13-tutor-${made}`);
  const patch = {
    profile: { age: 11, level: "beginner", shortTasks: false, ...(over.learning ? { learning: over.learning } : {}) },
    skills: over.skills ?? [skill("sk-past", "Past simple"), skill("sk-order", "Word order in questions")],
  };
  if (over.schedule !== null) patch.schedule = over.schedule ?? schedule();
  if (over.archivedAt) patch.archivedAt = over.archivedAt;
  await store.updateStudent(student.id, patch);
  telegram.length = 0;
  return student.id;
}

const reviews = async (id) => (await store.listLessons(id)).filter((l) => l.review);
const logOf = async (id) => (await store.getStudent(id)).schedule?.log ?? [];
const setPolicy = (over) => store.saveLearningPolicy(policy(over));

/** A real tutor with Telegram, so a notice is observable (still stubbed - no network). */
async function tutorWithTelegram() {
  const tutor = await store.createTutor({
    email: `f13-notice-${++made}@example.test`,
    name: "TEST F13 tutor (fictional)",
    passwordHash: "not-a-real-password",
  });
  await store.updateTutor(tutor.id, { telegram: { chatId: "9000010", name: "TEST", linkedAt: iso(NOW - DAY) } });
  return tutor.id;
}

const game = { kind: "choose", topic: "Past simple", rounds: [{ sentence: "I ___ home.", options: ["go", "went", "gone"], answer: 1, why: "Yesterday is over." }] };

/** A lesson shaped only from fields the app already writes (no store). */
const lessonShape = (over = {}) => ({
  id: "l1",
  studentId: "s1",
  title: "Smart Review",
  kind: "practice",
  mode: "online",
  language: "en",
  capture: "tutor",
  createdAt: iso(NOW - 20 * DAY),
  startedAt: iso(NOW - 20 * DAY),
  endedAt: iso(NOW - 20 * DAY),
  interruptions: [],
  transcript: [],
  review: { reason: "", skillIds: ["sk-past"], minutes: 10, by: "schedule" },
  homework: { focus: "", sentAt: iso(NOW - 20 * DAY), exercises: [game], results: [] },
  ...over,
});

/** A plain child, for the pure view checks. */
const childShape = (over = {}) => ({
  id: "s1",
  tutorId: "tutor-a",
  name: "TEST child (fictional)",
  createdAt: iso(NOW - 90 * DAY),
  studentKey: "child-key",
  parentKey: "parent-key",
  skills: [],
  ...over,
});

/** Every file under data/, so a test can prove the pure path wrote nothing. */
function dataFiles(dir = path.join(ROOT, "data"), out = []) {
  let names;
  try {
    names = readdirSync(dir);
  } catch {
    return out;
  }
  for (const name of names) {
    const file = path.join(dir, name);
    const stat = statSync(file);
    if (stat.isDirectory()) dataFiles(file, out);
    else out.push(`${file}:${stat.size}:${stat.mtimeMs}`);
  }
  return out.sort();
}

// ---------------------------------------------------------------------------
// Temporal behaviour
// ---------------------------------------------------------------------------

test("DST: the learner's local clock stays as set through spring-forward and fall-back (London, New York)", () => {
  const cases = [
    { tz: "Europe/London", date: [2026, 3, 29], utc: "2026-03-29T08:00:00.000Z", note: "London spring-forward: 09:00 BST" },
    { tz: "Europe/London", date: [2026, 10, 25], utc: "2026-10-25T09:00:00.000Z", note: "London fall-back: 09:00 GMT" },
    { tz: "America/New_York", date: [2026, 3, 8], utc: "2026-03-08T13:00:00.000Z", note: "New York spring-forward: 09:00 EDT" },
    { tz: "America/New_York", date: [2026, 11, 1], utc: "2026-11-01T14:00:00.000Z", note: "New York fall-back: 09:00 EST" },
  ];
  for (const c of cases) {
    const s = schedule({ timezone: c.tz, reviewDays: [SUN], time: "09:00" });
    const stored = structuredClone(s);
    const at = instantOf(...c.date, 9, 0, c.tz);
    assert.equal(iso(at), c.utc, c.note);
    const local = localParts(at, c.tz);
    assert.deepEqual([local.y, local.m, local.d, local.h, local.mi], [...c.date, 9, 0], `${c.note}: same wall clock`);

    // The slot is that local day, before and just after it comes round.
    assert.equal(nextSlot(s, at - 2 * 3_600_000).key, keyOf(c.date), `${c.note}: next slot is on the change day`);
    assert.equal(latestSlot(s, at + 30 * 60_000).key, keyOf(c.date), `${c.note}: the passed slot is found`);
    const eff = effectiveSchedule(s, [], null, at + 30 * 60_000);
    assert.equal(decide(eff.schedule, [], at + 30 * 60_000).kind, "make");
    // A slot found past its window is let go, not made late - even on a DST day.
    assert.equal(decide(eff.schedule, [], at + LATE_LIMIT_MS + 60_000).kind, "skip");
    // Reading the schedule never rewrites the learner's own clock.
    assert.deepEqual(s, stored);
  }
});

test("DST regression: a Sunday slot is not a week away on the evening before the clocks change", () => {
  // The day walk used to add a fixed 24 h to an instant. On the Saturday night
  // before spring-forward that landed on the wrong local date and jumped a
  // whole week. The next practice must be tomorrow, and the passed slot found.
  const london = schedule({ timezone: "Europe/London", reviewDays: [SUN], time: "09:00" });
  const londonNext = nextSlot(london, Date.parse("2026-03-28T23:30:00Z"));
  assert.equal(londonNext.key, "2026-03-29", "Saturday 23:30 London: tomorrow's Sunday slot");
  assert.equal(iso(londonNext.at), "2026-03-29T08:00:00.000Z");
  assert.equal(latestSlot(london, Date.parse("2026-03-29T08:30:00Z")).key, "2026-03-29");

  const ny = schedule({ timezone: "America/New_York", reviewDays: [SUN], time: "09:00" });
  const nyNext = nextSlot(ny, Date.parse("2026-03-08T04:30:00Z"));
  assert.equal(nyNext.key, "2026-03-08", "Saturday 23:30 New York: tomorrow's Sunday slot");
  assert.equal(iso(nyNext.at), "2026-03-08T13:00:00.000Z");
  assert.equal(latestSlot(ny, Date.parse("2026-03-08T13:30:00Z")).key, "2026-03-08");

  // Fall-back is not duplicated or dropped either.
  const fall = schedule({ timezone: "Europe/London", reviewDays: [SUN], time: "09:00" });
  const fallNext = nextSlot(fall, Date.parse("2026-10-24T22:30:00Z"));
  assert.equal(fallNext.key, "2026-10-25");
  assert.equal(iso(fallNext.at), "2026-10-25T09:00:00.000Z");
  assert.equal(latestSlot(fall, Date.parse("2026-10-25T09:30:00Z")).key, "2026-10-25");
});

test.todo(
  "DST: a slot set inside the skipped hour (01:30 London on 29 Mar) - product decision pending: it currently moves to the first wall time that exists (02:30). Should it move, be skipped, or move to the next day?",
);

test("time zones: the same instant is a different local day, and each view words the learner's own zone", () => {
  // Monday 00:30 UTC is Monday 00:30 in London and still Sunday in New York.
  const instant = Date.parse("2026-12-07T00:30:00Z");
  const london = schedule({ timezone: "Europe/London", reviewDays: [MON], time: "00:00" });
  const ny = schedule({ timezone: "America/New_York", reviewDays: [SUN], time: "19:00" });
  assert.equal(latestSlot(london, instant).key, "2026-12-07");
  assert.equal(latestSlot(ny, instant).key, "2026-12-06");
  // Almaty is UTC+5 all year: the same 08:00 wall clock is 03:00 UTC, not 08:00.
  assert.equal(iso(instantOf(2026, 12, 7, 8, 0, "Asia/Almaty")), "2026-12-07T03:00:00.000Z");
  assert.equal(iso(instantOf(2026, 12, 7, 8, 0, "Europe/London")), "2026-12-07T08:00:00.000Z");

  // The learner's zone is the schedule's, with the app default only as a fallback.
  assert.equal(learnerTimezone({ schedule: london }), "Europe/London");
  assert.equal(learnerTimezone({ schedule: schedule({ timezone: "Mars/Olympus" }) }), "Asia/Shanghai");
  assert.equal(learnerTimezone({}), "Asia/Shanghai");

  // Tutor, child and parent name the same next practice in the learner's own clock.
  const s = schedule({ timezone: "Europe/London", reviewDays: [MON], time: "08:00", mode: "auto" });
  const at = Date.parse("2026-12-06T12:00:00Z"); // Sunday midday, the Monday slot is next
  const student = childShape({ schedule: s });
  const next = nextPractice(s, [], at);
  assert.equal(next.at, Date.parse("2026-12-07T08:00:00Z"));
  assert.equal(whenShort(next, at, "Europe/London"), "tomorrow at 08:00");
  assert.equal(whenLong(next, "Europe/London"), "Mon 7 Dec, 08:00");
  assert.equal(nextPracticeInZone(s, [], at).text, "Mon 7 Dec, 08:00");
  assert.equal(studentWeek(student, [], at).next, "tomorrow at 08:00");
  assert.equal(parentWeek(student, [], at).next, "Mon 7 Dec, 08:00");
});

test("legacy decision: a log entry without an attempt number still gets its one retry", () => {
  const s = schedule({
    lastSlot: "2026-12-07",
    log: [{ slot: "2026-12-07", at: iso(NOW - 30 * 60_000), outcome: "failed", reason: "old record" }],
  });
  const d = decide(s, [], NOW + TICK);
  assert.equal(d.kind, "make");
  assert.equal(d.attempt, 2, "the missing attempt reads as the first, so this is the retry");
  // A finished attempt without the newer fields is never a third try.
  const done = { ...s, log: [{ ...s.log[0], attempt: 2 }] };
  assert.equal(decide(done, [], NOW + TICK).kind, "wait");
});

// ---------------------------------------------------------------------------
// Missing due date and absence are not marks
// ---------------------------------------------------------------------------

test("missing due date: nothing is overdue, and unfinished is never a wrong answer (F13-T02 gap)", () => {
  const open = lessonShape();
  assert.equal(assignmentOf(open).status, "assigned", "20 days old with no deadline is still just assigned");
  assert.notEqual(assignmentOf(open).status, "overdue");
  assert.equal(assignmentOf(lessonShape({ homework: { ...open.homework, takenBackAt: iso(NOW - DAY), sentAt: undefined } })).status, "cancelled");
  assert.notEqual(assignmentOf(lessonShape({ review: { ...open.review, state: "skipped", stateAt: iso(NOW - DAY) } })).status, "overdue");
  assert.equal(childProgress(open.homework).state, "new", "not started is new, not late");
  assert.deepEqual(progressByTopic([open]), [], "a game nobody played adds no result");

  const week = weekBounds(NOW, "UTC");
  assert.deepEqual(answeredThisWeek([open], week), { right: 0, total: 0 }, "no rounds marked: nothing to score");
  const student = childShape({ schedule: schedule() });
  assert.equal(studentWeek(student, [open], NOW).current?.id, "l1", "it is the thing to do, not a penalty");
  assert.equal(parentWeek(student, [open], NOW).current?.id, "l1");
  // The agency oversight (F17) says due/overdue are "not available" for the same
  // reason: no due date is stored. Nothing in this queue can be called overdue.
});

// ---------------------------------------------------------------------------
// Cost and latency of the decision path, before any learner exists
// ---------------------------------------------------------------------------

test("cost/latency: the pure decision path makes no model call and writes nothing; one review is two calls", async (t) => {
  const demo = childShape({ schedule: schedule({ timezone: "Europe/London", reviewDays: [MON, WED] }) });
  const lessons = [];
  const filesBefore = dataFiles();
  const callsBefore = modelCalls;

  const started = process.hrtime.bigint();
  let last;
  for (let i = 0; i < 500; i++) {
    const now = NOW + i * 60_000;
    const eff = effectiveSchedule(demo.schedule, [], null, now);
    last = decide(eff.schedule, [], now);
    scheduleView(demo.schedule, now);
    whyNow(demo.schedule, lessons, now);
    studentWeek(demo, lessons, now);
    parentWeek(demo, lessons, now);
  }
  const elapsedMs = Number(process.hrtime.bigint() - started) / 1e6;
  assert.equal(last.kind, "make", "the same fixed clock gives the same decision every pass");
  assert.equal(modelCalls, callsBefore, "no model call in the decision path");
  assert.deepEqual(dataFiles(), filesBefore, "no record written in the decision path");
  assert.ok(elapsedMs < 5000, `500 pure passes took ${elapsedMs.toFixed(1)} ms`);
  t.diagnostic(
    `pure decision path: 500 passes in ${elapsedMs.toFixed(1)} ms (${((elapsedMs / 500) * 1000).toFixed(1)} µs/pass), 0 model calls, 0 writes`,
  );

  // One real (stubbed) scheduled review, auto mode: 2 model calls, 1 lesson,
  // 1 schedule-log entry, no notice, and a usage line per call.
  const id = await learner({ schedule: schedule({ mode: "auto" }) });
  const calls = modelCalls;
  const lessonsBefore = (await store.listLessons()).length;
  const noticeBefore = telegram.length;
  const e = await runSchedule(id, NOW);
  assert.equal(e?.outcome, "sent");
  assert.equal(modelCalls - calls, 2, "the plan and the games: two paid calls");
  assert.equal((await store.listLessons()).length - lessonsBefore, 1, "one lesson");
  assert.equal((await logOf(id)).length, 1, "one log entry");
  assert.equal(telegram.length - noticeBefore, 0, "auto delivery does not interrupt the tutor");

  // The usage log says the same, at the fixed token price of the stub.
  const month = new Date().toISOString().slice(0, 7);
  let entries = [];
  for (let i = 0; i < 500; i++) {
    entries = (await readUsage(month)).filter((x) => x.studentId === id);
    if (entries.length >= 2) break;
    await new Promise((r) => setImmediate(r));
  }
  assert.equal(entries.length, 2, "one usage line per paid call");
  assert.ok(entries.every((x) => x.purpose === "smart_review"), "counted as Smart Review");
  const summary = summariseUsage(entries);
  assert.equal(summary.total.calls, 2);
  assert.ok(Math.abs(summary.total.costUsd - 0.0018) < 1e-9, "2 × (1000 in × 0.30 + 500 out × 1.20) / 1e6 (peak rate)");
  const perReview = smartReviewCost(entries);
  assert.equal(perReview.lessons, 1);
  assert.ok(Math.abs(perReview.averageUsd - 0.0018) < 1e-9);
});

// ---------------------------------------------------------------------------
// The queue end to end
// ---------------------------------------------------------------------------

test("DST end to end: a review is made at the local slot on the change day, once", async () => {
  const id = await learner({ schedule: schedule({ timezone: "Europe/London", reviewDays: [SUN], time: "09:00" }) });
  const at = Date.parse("2026-03-29T08:30:00Z"); // 09:30 BST, thirty minutes after the slot
  const e = await runSchedule(id, at);
  assert.equal(e?.outcome, "sent");
  assert.equal(e?.slot, "2026-03-29");
  const [review] = await reviews(id);
  assert.equal(review.review.slot, "2026-03-29", "the slot is the local change day");
  assert.equal(typeof review.homework.sentAt, "string");
  const [entry] = await logOf(id);
  assert.equal(entry.lessonId, review.id, "the log names the review it made");
  assert.equal(entry.slot, review.review.slot, "the log and the review carry the same slot");
  assert.equal(await runSchedule(id, at + TICK), null, "the same slot twice makes nothing more");
  assert.equal((await reviews(id)).length, 1);
});

test("overlapping lessons: an open review holds the slot back, and the next slot is one new entry", async () => {
  const id = await learner({ schedule: schedule({ reviewDays: [MON, WED] }) });
  // A review the tutor made by hand at the same time, sent and not finished.
  const madeByHand = await store.createLesson({
    title: "Smart Review · by hand",
    kind: "practice",
    request: "Past simple",
    review: { reason: "", skillIds: ["sk-past"], minutes: 10, by: "tutor" },
    studentId: id,
    mode: "online",
    capture: "tutor",
    language: "en",
    startedAt: iso(NOW - 2 * 3_600_000),
    endedAt: iso(NOW - 2 * 3_600_000),
  });
  await store.updateLesson(madeByHand.id, { homework: { focus: "", sentAt: iso(NOW - 2 * 3_600_000), exercises: [game], results: [] } });

  const overlap = await runSchedule(id, NOW);
  assert.equal(overlap?.outcome, "deferred", "the scheduled slot waits behind the open review");
  assert.equal((await reviews(id)).length, 1, "no second, overlapping entry");
  const log = await logOf(id);
  assert.deepEqual(log.map((x) => [x.slot, x.outcome]), [["2026-12-07", "deferred"]]);

  // The child is given one thing, not two, and every role view agrees.
  const student = await store.getStudent(id);
  const lessons = await store.listLessons(id);
  assert.equal(studentWeek(student, lessons, NOW + 30 * 60_000).current?.id, madeByHand.id);
  assert.equal(studentWeek(student, lessons, NOW + 30 * 60_000).others.length, 0);
  assert.equal(parentWeek(student, lessons, NOW + 30 * 60_000).current?.id, madeByHand.id);
  assert.equal(learningOverview(student, lessons, NOW + 30 * 60_000).current.length, 1);

  // Finished by the child by Wednesday: the next slot is a new entry, one only.
  await store.updateLesson(madeByHand.id, { homework: { focus: "", sentAt: iso(NOW - 2 * 3_600_000), exercises: [game], results: [{ kind: "choose", index: 0, topic: "Past simple", right: 1, total: 1, finishedAt: iso(NOW + DAY), firstRight: 1, firstTotal: 1, attempts: 1 }] } });
  const next = await runSchedule(id, NOW + 2 * DAY + 30 * 60_000);
  assert.equal(next?.outcome, "sent");
  assert.equal(next?.slot, "2026-12-09");
  assert.equal((await reviews(id)).length, 2);
  assert.equal(new Set((await reviews(id)).map((l) => l.review.slot)).size, 2, "one entry per slot, never two for one");
});

test("delayed job and a repeated event: late but inside the window is made; the same slot twice is not", async () => {
  const id = await learner({ schedule: schedule({ mode: "auto" }) });
  const late = await runSchedule(id, NOW + 2 * 3_600_000); // the tick arrives two hours late
  assert.equal(late?.outcome, "sent");
  assert.equal(late?.slot, "2026-12-07");
  assert.equal(await runSchedule(id, NOW + 2 * 3_600_000 + TICK), null, "a repeated run finds the slot dealt with");
  assert.equal((await reviews(id)).length, 1);
  assert.equal((await logOf(id)).length, 1, "one outcome, not two");

  // A tick found after the whole window (the server was down): let go, on the record.
  const offline = await learner({ schedule: schedule({ mode: "auto" }) });
  const gone = await runSchedule(offline, NOW + LATE_LIMIT_MS + 60_000);
  assert.equal(gone?.outcome, "skipped");
  assert.match(gone.reason, /offline|late/i);
  assert.equal((await reviews(offline)).length, 0, "never made late");
  assert.equal((await logOf(offline)).length, 1, "but written down, so the tutor sees why");
});

test("missed task: a slot skipped while the app was off never becomes a backlog", async () => {
  const id = await learner({ schedule: schedule({ reviewDays: [MON] }) });
  const missed = await runSchedule(id, NOW + 2 * DAY); // two days after Monday's slot
  assert.equal(missed?.outcome, "skipped");
  assert.equal((await reviews(id)).length, 0);
  // The next Monday makes exactly one, not two to catch up.
  const next = await runSchedule(id, NOW + 7 * DAY + 30 * 60_000);
  assert.equal(next?.outcome, "sent");
  assert.equal(next?.slot, "2026-12-14");
  assert.equal((await reviews(id)).length, 1);
  assert.deepEqual((await logOf(id)).map((x) => x.outcome), ["skipped", "sent"]);
});

test("learner offline: the queue holds the next one back, and absence is never scored", async () => {
  const id = await learner({ schedule: schedule({ reviewDays: [MON, WED], mode: "auto" }) });
  assert.equal((await runSchedule(id, NOW))?.outcome, "sent");
  const student = await store.getStudent(id);
  const [sentLesson] = await reviews(id);
  assert.equal(typeof sentLesson.homework.sentAt, "string");
  // The app stamps sentAt with the real clock; pin it to the test's NOW so the
  // weekly-note window below does not depend on the day the suite runs.
  const lesson = { ...sentLesson, homework: { ...sentLesson.homework, sentAt: iso(NOW) } };

  // The child never opens it; Wednesday's tick arrives.
  const wed = await runSchedule(id, NOW + 2 * DAY);
  assert.equal(wed?.outcome, "deferred");
  assert.equal((await reviews(id)).length, 1, "nothing piles up on top of unfinished work");

  const week = weekBounds(NOW, "UTC");
  assert.deepEqual(answeredThisWeek([lesson], week), { right: 0, total: 0 }, "no marks, no score");
  assert.deepEqual(progressByTopic([lesson]), [], "a task not done is no data");
  const child = studentWeek(student, [lesson], NOW + 2 * DAY);
  assert.equal(child.current?.id, lesson.id);
  assert.equal(child.next, null, "no next practice is promised while this one is open");
  const parent = parentWeek(student, [lesson], NOW + 2 * DAY);
  assert.equal(parent.current?.id, lesson.id);
  assert.equal(parent.next, null);
  assert.deepEqual(parent.answered, { right: 0, total: 0 });

  // Completion, not ability: the family slice says how much was finished.
  const note = forWeeklyNote(student, [lesson], { now: iso(NOW + 2 * DAY), since: iso(NOW - 6 * DAY) });
  assert.deepEqual(note.completion, { sent: 1, finished: 0 });
  const brief = forBrief(analyseLearner(student, [lesson], { now: iso(NOW + 2 * DAY), since: iso(NOW - 6 * DAY) }));
  assert.match(brief.engagement, /ENGAGEMENT \(completion, not ability\)/);
  assert.match(brief.engagement, /0 of 1 sent finished/);
});

test("one queue, three views: the tutor's, the child's and the parent's own functions agree", async () => {
  const id = await learner({ schedule: schedule({ timezone: "Europe/London", reviewDays: [MON, WED], mode: "auto" }) });
  const before = Date.parse("2026-12-07T07:00:00Z"); // 07:00 London, before the 08:00 slot
  const fresh = await store.getStudent(id);
  const tutorFresh = learningOverview(fresh, [], before);
  const childFresh = studentWeek(fresh, [], before);
  const parentFresh = parentWeek(fresh, [], before);
  assert.equal(tutorFresh.current.length, 0);
  assert.equal(childFresh.current, null);
  assert.equal(parentFresh.current, null);
  assert.equal(tutorFresh.next, "Mon 7 Dec, 08:00");
  assert.equal(parentFresh.next, "Mon 7 Dec, 08:00");
  assert.equal(childFresh.next, "today at 08:00");

  // The slot is filled: all three now name the same one open review and no next.
  assert.equal((await runSchedule(id, NOW))?.outcome, "sent");
  const after = await store.getStudent(id);
  const lessons = await store.listLessons(id);
  const openId = lessons.find((l) => l.review).id;
  const at = NOW + 30 * 60_000;
  const tutor = learningOverview(after, lessons, at);
  const child = studentWeek(after, lessons, at);
  const parent = parentWeek(after, lessons, at);
  assert.equal(tutor.current.length, 1);
  assert.equal(tutor.current[0].id, openId);
  assert.equal(child.current?.id, openId);
  assert.equal(parent.current?.id, openId);
  assert.equal(tutor.waiting.length, 0);
  assert.equal(parent.waiting, 0);
  assert.equal(tutor.next, null);
  assert.equal(child.next, null);
  assert.equal(parent.next, null);
  // F17's agency queue is not available: agencyOversight has no per-learner
  // queue and reports due/overdue as "not available" (no deadline). F16's
  // weekly note is completion only, so it cannot disagree about the queue.
});

test("pause/resume: paused makes nothing; resuming inside the window makes the slot, after it skips", async () => {
  const id = await learner({ schedule: schedule({ pausedAt: iso(NOW - DAY) }) });
  assert.equal(scheduleState((await store.getStudent(id)).schedule).kind, "paused", "a pause is called out, not buried");
  assert.equal(await runSchedule(id, NOW), null);
  assert.equal((await reviews(id)).length, 0);
  assert.equal((await logOf(id)).length, 0);

  // Resume thirty minutes after the slot: still inside its window, so it is made.
  const resumed = await store.updateStudent(id, (s) => {
    const { pausedAt, ...rest } = s.schedule;
    return { schedule: rest };
  });
  assert.equal(resumed.schedule.pausedAt, undefined);
  assert.equal((await runSchedule(id, NOW + 30 * 60_000))?.outcome, "sent");

  // Paused across the whole window, then resumed: the slot is let go, not made late.
  const late = await learner({ schedule: schedule({ pausedAt: iso(NOW - 2 * DAY) }) });
  await store.updateStudent(late, (s) => {
    const { pausedAt, ...rest } = s.schedule;
    return { schedule: rest };
  });
  const e = await runSchedule(late, NOW + LATE_LIMIT_MS + 60_000);
  assert.equal(e?.outcome, "skipped");
  assert.equal((await reviews(late)).length, 0);
});

test("cancellation after assignment: setting a sent review aside frees the child and the next slot, and never re-sends it", async () => {
  const id = await learner({ schedule: schedule({ reviewDays: [MON, WED], mode: "auto" }) });
  assert.equal((await runSchedule(id, NOW))?.outcome, "sent");
  const [lesson] = await reviews(id);
  assert.equal(assignmentOf(lesson).status, "assigned");

  // The tutor archives it after it was assigned (the review route's effect).
  await store.updateLesson(lesson.id, { review: { ...lesson.review, state: "archived", stateAt: iso(NOW + 3_600_000) } });
  const after = await store.getLesson(lesson.id);
  assert.equal(assignmentOf(after).status, "cancelled");
  assert.deepEqual([...skillsInOpenReviews([after])], [], "its skills are free for the next review");
  const student = await store.getStudent(id);
  assert.equal(studentWeek(student, [after], NOW + 2 * 3_600_000).current, null, "the child is not pushed it");

  // The same slot is not delivered twice.
  assert.equal(await runSchedule(id, NOW + 3 * 3_600_000), null);
  assert.equal((await reviews(id)).length, 1);

  // The next slot is free to make one new review, because a set-aside review holds nothing back.
  const next = await runSchedule(id, NOW + 2 * DAY);
  assert.equal(next?.outcome, "sent");
  assert.equal(next?.slot, "2026-12-09");
  assert.equal((await reviews(id)).length, 2);
});

test("cancellation after assignment: a review taken back by the tutor is cancelled, and the queue does not send it", async () => {
  const id = await learner({ schedule: schedule({ mode: "auto" }) });
  assert.equal((await runSchedule(id, NOW))?.outcome, "sent");
  const [lesson] = await reviews(id);
  // The take-back route deletes sentAt and marks it as taken back.
  await store.updateLesson(lesson.id, { homework: { ...lesson.homework, sentAt: undefined, takenBackAt: iso(NOW + 3_600_000) } });
  const after = await store.getLesson(lesson.id);
  assert.equal(assignmentOf(after).status, "cancelled");
  assert.equal(homeworkDone(after.homework), false);
  assert.equal(unavailableReason({ lesson: after, student: await store.getStudent(id), familyId: id, key: null }), "taken_back");
  // A later tick at the same slot sends nothing: the slot was already dealt with.
  assert.equal(await runSchedule(id, NOW + 3 * 3_600_000), null);
  assert.equal(typeof after.homework.sentAt, "undefined", "still not sent behind the tutor's back");
});

test("capacity overload: the weekly limit and the agency cap hold, and many learners each get exactly one", async () => {
  await setPolicy({ maxPerWeekCap: 1 });
  try {
    const ids = [];
    for (let i = 0; i < 4; i++) ids.push(await learner({ schedule: schedule({ maxPerWeek: 5 }) }));
    const calls = modelCalls;
    for (const id of ids) assert.equal((await runSchedule(id, NOW))?.outcome, "sent");
    assert.equal(modelCalls - calls, 8, "two calls per review, one review each");
    for (const id of ids) {
      assert.equal((await reviews(id)).length, 1, "capacity is used once per slot");
      assert.equal((await logOf(id)).length, 1);
    }
    // A second tick at the same slot spends nothing.
    const again = modelCalls;
    for (const id of ids) assert.equal(await runSchedule(id, NOW + TICK), null);
    assert.equal(modelCalls, again);

    // A learner whose week is already full is skipped, never given a catch-up.
    const full = await learner({ schedule: schedule({ maxPerWeek: 5 }) });
    const earlier = await store.createLesson({
      title: "Smart Review · earlier",
      kind: "practice",
      request: "Smart Review",
      review: { reason: "", skillIds: [], minutes: 10, by: "schedule" },
      studentId: full,
      mode: "online",
      capture: "tutor",
      language: "en",
      startedAt: iso(NOW - 2 * DAY),
      endedAt: iso(NOW - 2 * DAY),
    });
    await store.updateLesson(earlier.id, { homework: { focus: "", sentAt: iso(NOW - 2 * DAY), exercises: [game], results: [{ kind: "choose", index: 0, topic: "Past simple", right: 1, total: 1, finishedAt: iso(NOW - DAY), firstRight: 1, firstTotal: 1, attempts: 1 }] } });
    const e = await runSchedule(full, NOW);
    assert.equal(e?.outcome, "skipped");
    assert.match(e.reason, /week/i);
    assert.equal((await reviews(full)).length, 1, "the earlier one only");
  } finally {
    await setPolicy();
  }
});

test("tutor override: approval holds auto delivery with one notice; manual makes nothing", async () => {
  await setPolicy({ requireApproval: true });
  try {
    const tutorId = await tutorWithTelegram();
    const id = await learner({ tutorId, schedule: schedule({ mode: "auto" }) });
    const e = await runSchedule(id, NOW);
    assert.equal(e?.outcome, "awaiting_approval", "the agency's rule overrides sent-by-itself");
    const [lesson] = await reviews(id);
    assert.equal(lesson.homework.sentAt, undefined, "nothing reached the child");
    assert.equal(telegram.length, 1, "one notice that it waits");
    assert.match(telegram[0].text, /ready for you to check/);
    assert.equal(await runSchedule(id, NOW + TICK), null);
    assert.equal(telegram.length, 1, "never a second notice for the same slot");
    assert.equal((await reviews(id)).length, 1, "one queue entry");

    // The tutor sends it by hand: the child's views now show it, and the next slot waits.
    const student = await store.getStudent(id);
    await store.updateLesson(lesson.id, { homework: { ...lesson.homework, sentAt: iso(NOW) } });
    const sent = await store.getLesson(lesson.id);
    assert.equal(assignmentOf(sent).status, "assigned");
    assert.equal(studentWeek(student, [sent], NOW + 30 * 60_000).current?.id, lesson.id);
    assert.equal(parentWeek(student, [sent], NOW + 30 * 60_000).current?.id, lesson.id);
    assert.equal(studentWeek(student, [sent], NOW + 30 * 60_000).next, null);

    // Manual: the schedule makes nothing even on a due slot.
    const manual = await learner({ schedule: schedule({ mode: "manual" }) });
    assert.equal(await runSchedule(manual, NOW), null);
    assert.equal((await reviews(manual)).length, 0);
  } finally {
    await setPolicy();
  }
});

test("tutor override: the learner's own 'I approve practice first' also holds auto delivery", async () => {
  const id = await learner({ schedule: schedule({ mode: "auto" }), learning: { approval: true } });
  const e = await runSchedule(id, NOW);
  assert.equal(e?.outcome, "awaiting_approval");
  assert.equal((await reviews(id))[0].homework.sentAt, undefined);
});

test("authorization: an archived learner gets nothing and the family's links stop; a stranger opens nothing", async () => {
  const id = await learner({ schedule: schedule({ mode: "approval" }) });
  const before = await store.getStudent(id);
  // A sent review for the viewer checks below.
  const lesson = lessonShape({ id: "visible", studentId: id, review: { ...lessonShape().review, by: "schedule", slot: "2026-12-07" } });
  assert.equal(homeworkViewer({ lesson, student: before, staff: null, familyId: id, key: null }), "child");
  assert.equal(
    homeworkViewer({ lesson, student: before, staff: null, familyId: null, key: before.parentKey }),
    null,
    "not handed in: the parent's link is not a task",
  );

  await store.updateStudent(id, { archivedAt: iso(NOW - DAY) });
  assert.equal(await runSchedule(id, NOW), null, "an archived learner is not run");
  assert.equal((await reviews(id)).length, 0);
  assert.equal(telegram.length, 0, "and the tutor is not interrupted");
  const archived = await store.getStudent(id);
  const opened = lessonShape({ id: "archived", studentId: id, homework: { ...lessonShape().homework, sentAt: iso(NOW - DAY) } });
  assert.equal(homeworkViewer({ lesson: opened, student: archived, staff: null, familyId: id, key: null }), null, "the child's link stops");
  assert.equal(homeworkViewer({ lesson: opened, student: archived, staff: null, familyId: null, key: archived.studentKey }), null);
  assert.equal(await store.getStudentByKey("studentKey", archived.studentKey), null, "the stored key resolves to nobody");
  assert.equal(await store.getStudentByKey("parentKey", archived.parentKey), null);
  // The tutor's own record is kept (the child is archived, not deleted), and a
  // stranger's or another tutor's view of a live review is still nothing.
  const live = await store.getStudent(await learner({ schedule: schedule() }));
  const staff = { role: "tutor", id: "another-tutor" };
  assert.equal(homeworkViewer({ lesson: opened, student: live, staff, familyId: null, key: null }), null);
  assert.equal(homeworkViewer({ lesson: opened, student: live, staff: null, familyId: "another-family", key: "wrong-key" }), null);
});

test("authorization: a suspended tutor stops when the agency door is on; the flag-off default is documented", async () => {
  const tutor = await store.createTutor({
    email: `suspended-${++made}@example.test`,
    name: "TEST suspended tutor (fictional)",
    passwordHash: "not-a-real-password",
  });
  await store.updateTutor(tutor.id, { active: false, telegram: { chatId: "9000002", name: "TEST", linkedAt: iso(NOW - DAY) } });

  // AGENCY_TENANTS is off in this run (the default): backgroundRecordOpen is a
  // deliberate no-op, so the learner's own schedule still runs. This is the
  // documented F17 door, not a new rule - reported as a product question,
  // because a suspension stops sessions but not background delivery.
  delete process.env.AGENCY_TENANTS;
  const id = await learner({ tutorId: tutor.id, schedule: schedule({ mode: "auto" }) });
  assert.equal((await runSchedule(id, NOW))?.outcome, "sent");

  // With the agency door on, the same suspended tutor's record is closed.
  process.env.AGENCY_TENANTS = "1";
  try {
    const closed = await learner({ tutorId: tutor.id, schedule: schedule({ mode: "auto" }) });
    assert.equal(await runSchedule(closed, NOW), null);
    assert.equal((await reviews(closed)).length, 0);
    assert.equal(telegram.length, 0);
  } finally {
    delete process.env.AGENCY_TENANTS;
  }
});

test("legacy records: no schedule, and a schedule without log/lastSlot, still read and run", async () => {
  // A learner with no schedule at all: off, not broken.
  const none = await learner({ schedule: null });
  const bare = await store.getStudent(none);
  assert.equal(bare.schedule, undefined);
  assert.equal(await runSchedule(none, NOW), null);
  assert.equal(scheduleState(bare.schedule).kind, "off");
  assert.equal(studentWeek(bare, [], NOW).next, null);
  assert.equal(parentWeek(bare, [], NOW).plan, null);
  assert.match(whyNow(bare.schedule, [], NOW).text, /schedule is off/i);

  // A schedule from before lastSlot/log existed: it runs, and writes the record.
  const id = await learner({
    schedule: { enabled: true, reviewDays: [MON], time: "08:00", timezone: "UTC", minutes: 10, maxPerWeek: 2, mode: "auto", updatedAt: iso(NOW - 60 * DAY) },
  });
  const e = await runSchedule(id, NOW);
  assert.equal(e?.outcome, "sent");
  assert.equal(e?.attempt, 1);
  const log = await logOf(id);
  assert.deepEqual(log.map((x) => [x.slot, x.outcome, x.attempt]), [["2026-12-07", "sent", 1]]);

  // A lesson from before review.slot/state existed: its own views do not crash.
  const old = lessonShape({ review: { reason: "old", skillIds: ["sk-past"], minutes: 10, by: "schedule" } });
  assert.equal(queuedReview(old).setAside, false);
  assert.equal(assignmentOf(old).status, "assigned");
  assert.equal(typeof reviewWhyNow((await store.getStudent(id)).schedule, old).text, "string");
  // It has no slot to name, so the review page falls back to the hand-made
  // wording: a presentation gap for legacy rows, no crash and no wrong data.
});
