/**
 * What a Smart Review's games are evidence for (F12-T03): each game carries
 * only the skills it really tests, so a game about word order is not counted
 * as proof of pronunciation. Ordinary homework keeps the one homework-wide
 * list it always had. A game that names no skill is left unlinked rather than
 * credited to every skill in the review; a review with a single skill still
 * gets it. Fictional data only, and the model is a stub - nothing is sent.
 *
 * Run with `npm test`.
 */
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

process.chdir(mkdtempSync(path.join(tmpdir(), "aloudli-review-games-")));
process.env.DEEPSEEK_API_KEY = "test-only";

// The model, stubbed: a "Plan" call gets a plan, a "Homework" call gets
// whatever the test put in `games`. Every request is kept for inspection.
const sent = [];
let games;
globalThis.fetch = async (_url, init) => {
  const body = JSON.parse(String(init?.body ?? "{}"));
  const system = body.messages?.[0]?.content ?? "";
  sent.push({ system, body });
  const content = /"Plan"/.test(system) ? JSON.stringify(plan) : JSON.stringify(games);
  return new Response(JSON.stringify({ choices: [{ message: { content } }], usage: {} }), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  });
};

const plan = {
  kinds: ["choose", "build", "catch"],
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
const catchWord = (n, keep) => ({ word: keep ? `went ${n}` : `go ${n}`, keep });

/** A practice build whose games name their own skills. */
const perGame = () => ({
  topic: "Past simple",
  skill_ids: ["sk-past", "sk-order", "sk-sound"],
  chooseTitle: "Yesterday",
  chooseSkill: "sk-past",
  choose: [1, 2, 3, 4].map(chooseRound),
  buildTitle: "In order",
  buildSkill: "sk-order",
  build: [1, 2, 3].map(buildRound),
  catchTitle: "What already happened",
  catchSkill: "sk-sound",
  catchRule: "Keep the things that already happened",
  catchWords: [1, 2, 3, 4, 5, 6].map((n) => catchWord(n, n % 2 === 0)),
});

const NOW = Date.now();
const ago = (h) => new Date(NOW - h * 3600_000).toISOString();
const skill = (id, topic) => ({
  id,
  topic,
  status: "improving",
  note: "",
  firstSeen: ago(40),
  lastSeen: ago(2),
  lessonIds: ["les-1"],
  evidence: [
    { at: ago(20), source: "lesson", lessonId: "les-1", status: "improving" },
    { at: ago(10), source: "homework", lessonId: "les-2", kind: "choose", right: 2, total: 4 },
  ],
});
const learner = (skills) => ({
  id: "stu-1",
  tutorId: "tut-1",
  name: "Zippy",
  createdAt: ago(50),
  studentKey: "k1",
  parentKey: "k2",
  profile: { level: "beginner", ageBand: "child" },
  skills,
});
const summary = {
  covered: ["Past simple"],
  struggles: [],
  improvements: [],
  teachingSignals: [],
  whatMatters: "Past forms",
  nextLesson: [],
  generatedAt: ago(1),
  model: "stub",
};
const lesson = (over = {}) => ({
  id: "les-1",
  title: "Weekend stories",
  studentId: "stu-1",
  mode: "online",
  language: "en",
  capture: "both",
  createdAt: ago(2),
  startedAt: ago(2),
  endedAt: ago(2),
  interruptions: [],
  transcript: [],
  debrief: [],
  debriefTranscript: [],
  conflicts: [],
  summary,
  homework: { focus: "" },
  ...over,
});

const { buildExercises } = await import("../src/lib/exercises.ts");
const { buildReviewGames, reviewRequest } = await import("../src/lib/review.ts");
const { pickForReview } = await import("../src/lib/memory.ts");
const store = await import("../src/lib/store.ts");

test("a practice lesson's games are each evidence for their own skills only", async () => {
  games = perGame();
  const made = await buildExercises(
    lesson({ kind: "practice", request: "Smart Review: past simple, word order and the -ed sound" }),
    learner([skill("sk-past", "Past simple"), skill("sk-order", "Word order"), skill("sk-sound", "The -ed sound")]),
  );
  assert.deepEqual(
    made.map((e) => [e.kind, e.skillIds]),
    [
      ["choose", ["sk-past"]],
      ["build", ["sk-order"]],
      ["catch", ["sk-sound"]],
    ],
  );
  // The request really asked for them: one skills list per game.
  const asked = sent.at(-1).system;
  for (const field of ["chooseSkill", "buildSkill", "catchSkill"]) assert.match(asked, new RegExp(`"${field}"`));
});

test("an ordinary lesson keeps one homework-wide list and is not asked per game", async () => {
  games = {
    topic: "Past simple",
    skill_ids: ["sk-past"],
    chooseTitle: "Yesterday",
    choose: [1, 2, 3, 4].map(chooseRound),
    buildTitle: "In order",
    build: [1, 2, 3].map(buildRound),
    catchTitle: "What already happened",
    catchRule: "Keep the things that already happened",
    catchWords: [1, 2, 3, 4, 5, 6].map((n) => catchWord(n, n % 2 === 0)),
  };
  const made = await buildExercises(lesson({ kind: "lesson" }), learner([skill("sk-past", "Past simple")]));
  assert.equal(made.length, 3);
  for (const e of made) assert.deepEqual(e.skillIds, ["sk-past"]);
  const asked = sent.at(-1).system;
  assert.doesNotMatch(asked, /"chooseSkill"/);
});

test("a review credits a game only to the skill it named, never to all of them", async () => {
  const student = await store.createStudent("Zippy", "tut-1");
  const skills = [skill("sk-past", "Past simple"), skill("sk-order", "Word order"), skill("sk-sound", "The -ed sound")];
  await store.updateStudent(student.id, { skills });
  const fresh = await store.getStudent(student.id);
  const picks = pickForReview(fresh.skills, { minutes: 15 });
  assert.ok(picks.length >= 2, "the review has several skills to tell apart");
  const review = {
    reason: "test",
    skillIds: picks.map((p) => p.skill.id),
    minutes: 15,
    by: "tutor",
  };
  const created = await store.createLesson({
    title: "Smart Review · test",
    kind: "practice",
    request: reviewRequest(picks, ["Past simple"], 15),
    review,
    studentId: student.id,
    mode: "online",
    capture: "tutor",
    language: "en",
    startedAt: ago(0),
    endedAt: ago(0),
  });
  // The model names one skill for choose and none for the rest.
  games = { ...perGame(), chooseSkill: review.skillIds[0], buildSkill: "", catchSkill: "" };
  assert.equal(await buildReviewGames(created.id, fresh, 15), true);
  const after = await store.getLesson(created.id);
  const byKind = Object.fromEntries(after.homework.exercises.map((e) => [e.kind, e.skillIds]));
  assert.deepEqual(byKind.choose, [review.skillIds[0]]);
  assert.equal(byKind.build, undefined, "a game that named no skill is not credited to every skill");
  assert.equal(byKind.catch, undefined);
});

test("a review of a single skill still credits a game that named none", async () => {
  const student = await store.createStudent("Solo", "tut-1");
  await store.updateStudent(student.id, { skills: [skill("sk-past", "Past simple")] });
  const fresh = await store.getStudent(student.id);
  const review = { reason: "test", skillIds: ["sk-past"], minutes: 10, by: "tutor" };
  const created = await store.createLesson({
    title: "Smart Review · solo",
    kind: "practice",
    request: reviewRequest([{ skill: fresh.skills[0], role: "weak", level: "recognition", why: "needs work" }], [], 10),
    review,
    studentId: student.id,
    mode: "online",
    capture: "tutor",
    language: "en",
    startedAt: ago(0),
    endedAt: ago(0),
  });
  games = { ...perGame(), chooseSkill: "", buildSkill: "", catchSkill: "" };
  assert.equal(await buildReviewGames(created.id, fresh, 10), true);
  const after = await store.getLesson(created.id);
  for (const e of after.homework.exercises) assert.deepEqual(e.skillIds, ["sk-past"]);
});

test("a review's results reach only the skill each game tested, once each", async () => {
  const { learnerEvidence } = await import("../src/lib/learningEvidence.ts");
  const skills = [skill("ps", "Past simple"), skill("wo", "Word order"), skill("snd", "The -ed sound")];
  const exercises = [
    { kind: "choose", topic: "Past simple", title: "Yesterday", rounds: [], skillIds: ["ps"] },
    { kind: "build", topic: "Word order", title: "In order", rounds: [], skillIds: ["wo"] },
    { kind: "catch", topic: "The -ed sound", title: "What already happened", rounds: [], skillIds: ["snd"] },
  ];
  const at = ago(1);
  const played = [
    { kind: "choose", index: 0, topic: "Past simple", right: 3, total: 4, finishedAt: at, firstRight: 3, firstTotal: 4, attempts: 1 },
    { kind: "build", index: 1, topic: "Word order", right: 2, total: 3, finishedAt: at, firstRight: 2, firstTotal: 3, attempts: 1 },
  ];
  const l = lesson({
    id: "rev-1",
    kind: "practice",
    review: { reason: "", skillIds: ["ps", "wo", "snd"], minutes: 15, by: "tutor" },
    homework: { focus: "", sentAt: at, exercises, results: played },
  });
  const evidence = learnerEvidence({ id: "stu-1", tutorId: "tut-1", skills }, [l]).filter((e) => e.source === "review");
  assert.deepEqual(evidence.map((e) => [e.kind, e.skillIds]).sort(), [
    ["build", ["wo"]],
    ["choose", ["ps"]],
  ]);
  for (const e of evidence) assert.ok(e.skillIds.length === 1, "one game is evidence for one skill, not for the whole review");
  // Nothing is recorded twice for the same game.
  assert.equal(new Set(evidence.map((e) => e.id)).size, evidence.length);
});

test("a failed review build says so, and trying again works", async () => {
  const student = await store.createStudent("Retry", "tut-1");
  await store.updateStudent(student.id, { skills: [skill("sk-past", "Past simple"), skill("sk-order", "Word order")] });
  const fresh = await store.getStudent(student.id);
  const review = { reason: "test", skillIds: ["sk-past", "sk-order"], minutes: 10, by: "tutor" };
  const created = await store.createLesson({
    title: "Smart Review · retry",
    kind: "practice",
    request: "Smart Review: past simple and word order",
    review,
    studentId: student.id,
    mode: "online",
    capture: "tutor",
    language: "en",
    startedAt: ago(0),
    endedAt: ago(0),
  });
  // DeepSeek down, then back: the first build fails and is kept as a failure.
  const good = globalThis.fetch;
  globalThis.fetch = async () => new Response(JSON.stringify({ error: { message: "busy" } }), { status: 503 });
  try {
    assert.equal(await buildReviewGames(created.id, fresh, 10), false);
    const failed = await store.getLesson(created.id);
    assert.ok(failed.autoFailed?.error, "the failure is kept for the tutor");
    assert.equal((failed.homework?.exercises ?? []).length, 0);
    // The same review, tried again with the model answering.
    globalThis.fetch = good;
    games = { ...perGame(), chooseSkill: "sk-past", buildSkill: "sk-order", catchSkill: "" };
    assert.equal(await buildReviewGames(created.id, fresh, 10), true);
    const after = await store.getLesson(created.id);
    assert.equal(after.autoFailed, undefined, "a successful build clears the old failure");
    assert.ok(after.homework.exercises.length >= 2);
  } finally {
    globalThis.fetch = good;
  }
});

test("a game that names every skill is evidence for none, not for all", async () => {
  // The live model did exactly this before the field was made singular.
  games = { ...perGame(), chooseSkill: "sk-past, sk-order, sk-sound", buildSkill: "sk-past sk-order sk-sound", catchSkill: "sk-sound" };
  const made = await buildExercises(
    lesson({ kind: "practice", request: "Smart Review: past simple, word order and the -ed sound" }),
    learner([skill("sk-past", "Past simple"), skill("sk-order", "Word order"), skill("sk-sound", "The -ed sound")]),
  );
  const byKind = Object.fromEntries(made.map((e) => [e.kind, e.skillIds]));
  assert.equal(byKind.choose, undefined, "a list of all three is not an attribution");
  assert.equal(byKind.build, undefined, "a space-separated list is not an attribution either");
  assert.deepEqual(byKind.catch, ["sk-sound"], "one named id is still used");
});
