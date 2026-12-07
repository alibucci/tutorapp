/**
 * F11-T03: every built game is checked for fairness before it is saved, and
 * what was left out is told to the tutor in plain words - never dropped in
 * silence. Fictional data only, the model is a stub: nothing is sent.
 *
 * Run with `node --import ./scripts/ts-resolve.mjs --test scripts/exerciseQuality.test.mjs`.
 */
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { checkRounds, optionKey, qualityNotes } from "../src/lib/exerciseQuality.ts";

// ---------------------------------------------------------------------------
// The checks themselves
// ---------------------------------------------------------------------------

const round = (over = {}) => ({
  sentence: "Yesterday I ___ home.",
  options: ["went", "go", "goed"],
  answer: 0,
  why: "Yesterday is over, so it is went.",
  ...over,
});

test("the same answer written two ways counts as one choice", () => {
  assert.equal(optionKey("Went."), optionKey("  went "));
  assert.equal(optionKey("Don’t"), optionKey("do not"));
  assert.equal(optionKey("It's"), "it's", "possessives are left alone");

  const rounds = [round(), round({ sentence: "Last week I ___ home.", options: ["went", "Went.", "go"] })];
  const { rounds: kept, dropped } = checkRounds("choose", rounds);
  assert.equal(kept.length, 1);
  assert.equal(kept[0], rounds[0], "a kept round is exactly as the model wrote it");
  assert.deepEqual(dropped, { same_option: 1 });
});

test("a sum with the right number written twice cannot be marked fairly", () => {
  const { rounds: kept, dropped } = checkRounds("choose", [
    { sentence: "7 + 5 = ___", options: ["12", "012", "13"], answer: 0, why: "Seven and five make twelve." },
  ]);
  assert.equal(kept.length, 0);
  assert.deepEqual(dropped, { same_option: 1 });
});

test("a sum whose numbers do not add up, or cannot be checked, is left out", () => {
  const missing = checkRounds("choose", [
    { sentence: "Robin finds more berries: 6 + 4 = ___", options: ["9", "11", "12"], answer: 1, why: "Six and four make ten." },
  ]);
  assert.deepEqual(missing.dropped, { answer_missing: 1 }, "the right answer is not among the choices");
  const unchecked = checkRounds("choose", [
    { sentence: "Robin has ___ berries left.", options: ["7", "8", "9"], answer: 0, why: "Count them." },
  ]);
  assert.deepEqual(unchecked.dropped, { unchecked_sum: 1 }, "numbers to pick from, no sum to check");
  const wordsNotNumbers = checkRounds("choose", [
    { sentence: "Robin finds more berries: 6 + 4 = ___", options: ["nine", "ten", "eleven"], answer: 1, why: "Six and four make ten." },
  ]);
  assert.deepEqual(wordsNotNumbers.dropped, { answer_missing: 1 }, "the answer is a word, not a number the marker can check");
});

test("a choose round with no gap cannot be answered", () => {
  const { dropped } = checkRounds("choose", [round({ sentence: "Yesterday I went home." })]);
  assert.deepEqual(dropped, { no_gap: 1 });
});

test("the build game's explanation must be about order, not the word's form", () => {
  const form = checkRounds("build", [{ answer: ["I", "went", "home"], why: "Went is the past of go." }]);
  assert.deepEqual(form.dropped, { wrong_why: 1 });
  const order = checkRounds("build", [
    { answer: ["I", "went", "home"], why: "Who did it, then where: I went home." },
    { answer: ["We", "saw", "a", "film"], why: "The person comes before what they did." },
  ]);
  assert.equal(order.rounds.length, 2, "an explanation about order is kept");
  assert.deepEqual(order.dropped, {});
});

test("the same question asked twice in one game is asked once", () => {
  const { rounds: kept, dropped } = checkRounds("choose", [
    round(),
    round({ options: ["go", "went", "going"], answer: 1 }),
    round({ sentence: " Last week we ___ a film.", options: ["saw", "see", "seen"] }),
  ]);
  assert.equal(kept.length, 2);
  assert.deepEqual(dropped, { repeat_round: 1 });
});

test("a clean game is handed back untouched", () => {
  const rounds = [round(), round({ sentence: "Last night we ___ a film.", options: ["saw", "see", "seen"] })];
  const { rounds: kept, dropped } = checkRounds("choose", rounds);
  assert.deepEqual(kept, rounds);
  assert.deepEqual(dropped, {});
});

test("the catch game's repeated word is a repeated round", () => {
  const { rounds: kept, dropped } = checkRounds("catch", [
    { word: "went", keep: true },
    { word: "Went ", keep: false },
    { word: "go", keep: false },
  ]);
  assert.deepEqual(kept.map((w) => w.word), ["went", "go"]);
  assert.deepEqual(dropped, { repeat_round: 1 });
});

// ---------------------------------------------------------------------------
// What the tutor is told
// ---------------------------------------------------------------------------

test("a note names the game and says in plain words what was left out", () => {
  const [note] = qualityNotes([{ title: "Yesterday", dropped: { same_option: 1 }, leftOut: false }]);
  assert.match(note, /“Yesterday”/);
  assert.match(note, /1 round was left out/);
  assert.match(note, /same answer/);
  assert.match(note, /marked wrong/);
  assert.doesNotMatch(note, /undefined|same_option/);
  const [two] = qualityNotes([{ title: "Yesterday", dropped: { no_gap: 2 }, leftOut: false }]);
  assert.match(two, /2 rounds were left out/);
});

test("a game with nothing fair left is named on its own", () => {
  const notes = qualityNotes([{ title: "Past words", dropped: { no_gap: 3 }, leftOut: true }]);
  assert.equal(notes.length, 1);
  assert.match(notes[0], /“Past words” was left out: too few fair rounds were left to make a game\./);
});

test("a tutor is not given a wall of notes", () => {
  const many = Array.from({ length: 9 }, (_, i) => ({
    title: `Game ${i + 1}`,
    dropped: { same_option: 1 },
    leftOut: false,
  }));
  const notes = qualityNotes(many);
  assert.equal(notes.length, 6);
  assert.match(notes.at(-1), /Some more rounds were left out/);
  assert.deepEqual(qualityNotes([]), []);
});

// ---------------------------------------------------------------------------
// The pass is wired into the build
// ---------------------------------------------------------------------------

process.chdir(mkdtempSync(path.join(tmpdir(), "aloudli-exercise-quality-")));
process.env.DEEPSEEK_API_KEY = "test-only";

/** What the stubbed model answers for the games. */
let games;

globalThis.fetch = async (_url, init) => {
  const body = JSON.parse(String(init?.body ?? "{}"));
  const content = JSON.stringify(games);
  return new Response(JSON.stringify({ choices: [{ message: { content } }], usage: {} }), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  });
};

const { buildExercisesChecked } = await import("../src/lib/exercises.ts");

const ago = (h) => new Date(Date.parse("2026-12-06T10:00:00.000Z") - h * 3600_000).toISOString();

const student = {
  id: "stu-q",
  tutorId: "tut-q",
  name: "Robin",
  createdAt: ago(50),
  studentKey: "k-q",
  parentKey: "p-q",
  profile: { age: 9, level: "beginner", goal: "school" },
  skills: [],
};

const lesson = {
  id: "les-q",
  title: "Weekend stories",
  studentId: "stu-q",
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
  summary: {
    covered: ["go/went"],
    struggles: [],
    improvements: [],
    teachingSignals: [],
    whatMatters: "Past forms",
    nextLesson: [],
    generatedAt: ago(1),
    model: "stub",
  },
  homework: { focus: "" },
};

const chooseRound = (n) => ({
  sentence: `Yesterday I ___ thing ${n}.`,
  options: [`went ${n}`, `go ${n}`, `goed ${n}`],
  answer: 0,
  why: "Yesterday is over, so it is went.",
});

/** A child's usual three games, every round fair. */
const fairGames = () => ({
  topic: "Yesterday",
  skill_ids: [],
  chooseTitle: "Yesterday",
  choose: [1, 2, 3, 4].map(chooseRound),
  buildTitle: "In order",
  build: [1, 2, 3].map((n) => ({ answer: ["I", "saw", `thing${n}`], why: "Who did it, then what." })),
  catchTitle: "What already happened",
  catchRule: "Keep the things that already happened",
  catchWords: [1, 2, 3, 4, 5, 6].map((n) => ({ word: n % 2 ? `went ${n}` : `go ${n}`, keep: n % 2 === 1 })),
});

test("a clean build says nothing and keeps every round", async () => {
  games = fairGames();
  const built = await buildExercisesChecked(lesson, student, []);
  assert.deepEqual(built.qualityNotes, []);
  assert.deepEqual(built.exercises.map((e) => e.kind), ["choose", "build", "catch"]);
  assert.equal(built.exercises.find((e) => e.kind === "choose").rounds.length, 4);
});

test("a build with unfair rounds saves fewer rounds and tells the tutor", async () => {
  games = fairGames();
  games.choose = [
    chooseRound(1),
    // Two choices that are one answer: one of them would be marked wrong.
    { ...chooseRound(2), options: ["went 2", "Went 2.", "go 2"] },
    chooseRound(3),
    chooseRound(4),
    chooseRound(5),
    chooseRound(6),
  ];
  games.build = [
    // Its explanation is about the word's form, not the order this game teaches.
    { answer: ["I", "saw", "thing1"], why: "Went is the past of go." },
    { answer: ["I", "saw", "thing2"], why: "Who did it, then what." },
    // The same sentence, word for word, is the same round twice.
    { answer: ["I", "saw", "thing2"], why: "Who did it, then what." },
    { answer: ["We", "saw", "thing4"], why: "Who did it, then what." },
  ];
  const built = await buildExercisesChecked(lesson, student, []);
  assert.equal(built.exercises.find((e) => e.kind === "choose").rounds.length, 5);
  assert.equal(built.exercises.find((e) => e.kind === "build").rounds.length, 2, "one was about the wrong idea, one repeated");
  assert.equal(built.qualityNotes.length, 3);
  assert.ok(built.qualityNotes.some((n) => /“Yesterday”.*same answer/.test(n)), built.qualityNotes.join(" | "));
  assert.ok(built.qualityNotes.some((n) => /“In order”.*word order/.test(n)), built.qualityNotes.join(" | "));
  assert.ok(built.qualityNotes.some((n) => /“In order”.*same question/.test(n)), built.qualityNotes.join(" | "));
});

test("a game with too few fair rounds left is left out, and named", async () => {
  games = fairGames();
  games.choose = [
    // Three of the four cannot be marked fairly: one left is not a game.
    { ...chooseRound(1), options: ["went 1", "Went 1.", "go 1"] },
    { ...chooseRound(2), options: ["went 2", "go 2", "go 2."] },
    { ...chooseRound(3), sentence: "Yesterday I went home." },
    chooseRound(4),
  ];
  const built = await buildExercisesChecked(lesson, student, []);
  assert.deepEqual(built.exercises.map((e) => e.kind), ["build", "catch"]);
  assert.ok(
    built.qualityNotes.some((n) => /“Yesterday” was left out: too few fair rounds/.test(n)),
    built.qualityNotes.join(" | "),
  );
});
