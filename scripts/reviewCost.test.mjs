/**
 * Smart Review cost and latency (F12-T05): what one review is paid for, what a
 * second build of the same review costs (nothing), and how a failed build is
 * charged. Fictional data only; the model is a stub, so every number here is
 * arithmetic on a FIXED token fixture and a wall clock of the stubbed
 * pipeline - no figure in this file is presented as live model latency or as a
 * live provider bill. The live figures need a staging key and a real run.
 *
 * Run with `npm test`.
 */
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

process.chdir(mkdtempSync(path.join(tmpdir(), "aloudli-review-cost-")));
process.env.DEEPSEEK_API_KEY = "test-only";

/** The stub's own token counts: a fixture, not a measurement of a real call. */
const PLAN_TOKENS = { prompt_tokens: 900, completion_tokens: 60 };
const GAMES_TOKENS = { prompt_tokens: 1500, completion_tokens: 900 };

const sent = [];
let gamesOk = true;

const chooseRound = (n) => ({
  sentence: `Yesterday I ___ thing ${n}.`,
  options: [`went ${n}`, `go ${n}`, `goed ${n}`],
  answer: 0,
  why: "Yesterday is over, so it is went.",
});
const buildRound = (n) => ({ answer: ["I", "saw", `thing${n}`], why: "Who did it, then what." });
const catchWord = (n, keep) => ({ word: keep ? `went ${n}` : `go ${n}`, keep });

const planReply = () => ({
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
});
const gamesReply = () => ({
  topic: "Past simple",
  skill_ids: ["sk-past", "sk-order"],
  chooseTitle: "Yesterday",
  choose: [1, 2, 3, 4].map(chooseRound),
  buildTitle: "In order",
  build: [1, 2, 3].map(buildRound),
  catchTitle: "What already happened",
  catchRule: "Keep the things that already happened",
  catchWords: [1, 2, 3, 4, 5, 6].map((n) => catchWord(n, n % 2 === 0)),
});

globalThis.fetch = async (_url, init) => {
  const body = JSON.parse(String(init?.body ?? "{}"));
  const system = String(body.messages?.[0]?.content ?? "");
  const planning = system.includes("pick two or three kinds of task");
  sent.push({ ...body, fixture: planning ? "plan" : "games" });
  const content = planning ? planReply() : gamesOk ? gamesReply() : { topic: "Past simple", choose: [], build: [], catchWords: [] };
  return new Response(
    JSON.stringify({ choices: [{ message: { content: JSON.stringify(content) }, finish_reason: "stop" }], usage: planning ? PLAN_TOKENS : GAMES_TOKENS }),
    { status: 200, headers: { "Content-Type": "application/json" } },
  );
};

const NOW = Date.now();
const ago = (h) => new Date(NOW - h * 3600_000).toISOString();
const skill = (id, topic) => ({
  id,
  topic,
  status: "improving",
  note: "",
  firstSeen: ago(40),
  lastSeen: ago(2),
  lessonIds: ["les-0"],
  evidence: [
    { at: ago(20), source: "lesson", lessonId: "les-0", status: "improving" },
    { at: ago(10), source: "homework", lessonId: "les-1", kind: "choose", right: 2, total: 4 },
  ],
});

const store = await import("../src/lib/store.ts");
const { makeSmartReview, buildReviewGames } = await import("../src/lib/review.ts");
const { newTally, withUsage, readUsage } = await import("../src/lib/usage.ts");
const { costOf } = await import("../src/lib/usageCost.ts");
const { MODEL, MODEL_FAST } = await import("../src/lib/llm.ts");
/** The model the games themselves are asked of (WRITING in exercises.ts). */
const WRITING_MODEL = MODEL_FAST;

/**
 * A fresh child each time: a review left unfinished blocks the next one for
 * the same child by design (that is the "already in an unfinished Smart
 * Review" rule), so tests that each make a review must not share a child.
 */
async function newLearner(tag) {
  const child = await store.createStudent(`Pip ${tag}`, "tut-cost");
  await store.updateStudent(child.id, {
    skills: [skill("sk-past", "Past simple"), skill("sk-order", "Word order")],
  });
  await store.createLesson({
    title: "Weekend stories",
    kind: "lesson",
    request: "Past simple",
    studentId: child.id,
    mode: "online",
    capture: "tutor",
    language: "en",
    startedAt: ago(2),
    endedAt: ago(2),
    summary: {
      covered: ["Past simple"],
      struggles: [],
      improvements: [],
      teachingSignals: [],
      whatMatters: "Past forms",
      nextLesson: [],
      generatedAt: ago(2),
      model: "stub",
    },
  });
  return store.getStudent(child.id);
}

/** A made review, with the tally the Usage page would show for it. */
async function pricedReview(tag) {
  const learner = await newLearner(tag);
  const tally = newTally();
  const made = await withUsage({ tally }, () => makeSmartReview(learner, { minutes: 10, by: "tutor" }));
  return { made, tally, learner };
}

/** The calls made, priced from the fixed fixture each one was answered with. */
function expectedCost(calls) {
  return calls.reduce((sum, call) => {
    const t = call.fixture === "plan" ? PLAN_TOKENS : GAMES_TOKENS;
    return sum + costOf({ meter: "tokens", model: call.model, inputTokens: t.prompt_tokens, outputTokens: t.completion_tokens });
  }, 0);
}

test("a Smart Review is two model calls: one cheap plan, one writing the games", async () => {
  sent.length = 0;
  gamesOk = true;
  const { made, tally } = await pricedReview("calls");
  assert.ok(!("error" in made), "the review is made");
  assert.equal(sent.length, 2, "planning and games, nothing else");
  // Both calls go to the cheap model: planning and the games themselves.
  assert.deepEqual(sent.map((c) => c.model), [MODEL_FAST, WRITING_MODEL]);
  assert.equal(tally.calls, 2);
  assert.equal(tally.failed, 0);
  assert.ok((made.lesson.homework?.exercises ?? []).length > 0, "the games are on the review");
});

test("the baseline price of one review is arithmetic on the fixed fixture", async (t) => {
  sent.length = 0;
  gamesOk = true;
  const { made, tally } = await pricedReview("baseline");
  assert.ok(!("error" in made));
  const baseline = expectedCost(sent);
  assert.ok(Math.abs(tally.costUsd - baseline) < 1e-8, `tally ${tally.costUsd} vs baseline ${baseline} over ${sent.length} calls: ${sent.map((c) => `${c.model}/${c.fixture}`).join(",")}`);
  assert.deepEqual([tally.inputTokens, tally.outputTokens], [PLAN_TOKENS.prompt_tokens + GAMES_TOKENS.prompt_tokens, PLAN_TOKENS.completion_tokens + GAMES_TOKENS.completion_tokens]);
  // A baseline, not a threshold: the release ceiling is Alibi's to set. This
  // only fails if a review suddenly costs more than a few tenths of a cent.
  assert.ok(baseline < 0.02, `one review is $${baseline.toFixed(5)}`);
  t.diagnostic(`Smart Review baseline: 2 calls, ${tally.inputTokens} in / ${tally.outputTokens} out tokens, $${baseline.toFixed(6)} per review (fixture)`);
});

test("the cost is booked to smart_review and to the review's own lesson", async () => {
  sent.length = 0;
  gamesOk = true;
  const { made } = await pricedReview("booked");
  assert.ok(!("error" in made));
  const month = new Date().toISOString().slice(0, 7);
  let rows = [];
  for (let i = 0; i < 100 && rows.length < 2; i++) {
    rows = (await readUsage(month)).filter((e) => e.purpose === "smart_review" && e.lessonId === made.lesson.id);
    if (rows.length < 2) await new Promise((resolve) => setTimeout(resolve, 10));
  }
  assert.equal(rows.length, 2, "both calls are on the Usage page under Smart Review");
  assert.ok(rows.every((r) => r.ok && (r.costUsd ?? 0) > 0));
  assert.deepEqual(rows.map((r) => r.model).sort(), [MODEL_FAST, WRITING_MODEL].sort());
});

test("a review the child has already played is never paid for twice", async () => {
  sent.length = 0;
  gamesOk = true;
  const { made, learner } = await pricedReview("played");
  assert.ok(!("error" in made));
  const lesson = await store.getLesson(made.lesson.id);
  await store.updateLesson(lesson.id, {
    homework: { ...(lesson.homework ?? { focus: "" }), results: [{ kind: "choose", right: 1, total: 2 }] },
  });
  const before = sent.length;
  const tally = newTally();
  const rebuilt = await withUsage({ tally }, () => buildReviewGames(lesson.id, learner, 10));
  assert.equal(rebuilt, false);
  assert.equal(sent.length, before, "no model call is made for a played review");
  assert.equal(tally.calls, 0, "and nothing is charged");
});

test("a failed build is charged only for what it tried, then one retry finishes the same review", async () => {
  sent.length = 0;
  gamesOk = false;
  const { made, learner } = await pricedReview("failed");
  assert.ok(!("error" in made), "the lesson still exists");
  const failed = await store.getLesson(made.lesson.id);
  assert.ok(failed.autoFailed, "the failure is recorded for the tutor");
  assert.equal((failed.homework?.exercises ?? []).length, 0, "nothing was saved from an empty answer");
  const attempts = sent.length;
  assert.ok(attempts >= 1 && attempts <= 4, `a failed build tried ${attempts} calls, not an unbounded retry loop`);

  gamesOk = true;
  const before = sent.length;
  const retried = await buildReviewGames(made.lesson.id, learner, 10);
  assert.equal(retried, true, "the retry builds the games");
  assert.ok(sent.length - before >= 1, "the retry is one build, not a new review");
  const lessons = await store.listLessons(learner.id);
  assert.equal(lessons.filter((l) => l.title.startsWith("Smart Review")).length, 1, "no second review was invented by the retry");
  const after = await store.getLesson(made.lesson.id);
  assert.equal(after.autoFailed, undefined, "a good build clears the failure");
  assert.ok((after.homework?.exercises ?? []).length > 0);
});

test("the stubbed build is quick; real model latency is not measured here", async (t) => {
  sent.length = 0;
  gamesOk = true;
  const started = Date.now();
  const { made } = await pricedReview("timing");
  const wallMs = Date.now() - started;
  assert.ok(!("error" in made));
  // Guards against a pathological loop, not against DeepSeek being slow: with
  // no network this is the app's own work only.
  assert.ok(wallMs < 5000, `the local path took ${wallMs} ms`);
  t.diagnostic(`review local path (stubbed, not model latency): ${wallMs} ms`);
  // The live number (and the comparison with the tutor's own assessment) is an
  // open item on the task page: it needs a staging key and a real class, so it
  // is recorded as a blocker there, not guessed here.
});
