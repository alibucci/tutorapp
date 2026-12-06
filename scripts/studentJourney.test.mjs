/**
 * The child's journey end to end (F15-T05): from the homework a tutor sent,
 * through playing and marking, to what the child, the tutor and the parent see
 * afterwards. Each test follows one real situation across the modules that
 * T02-T04 built, rather than one module alone. Fictional learners only.
 * Run with `npm test`.
 */
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { test } from "node:test";

registerHooks({
  resolve(specifier, context, next) {
    try {
      return next(specifier, context);
    } catch (e) {
      if (specifier.startsWith(".") && !specifier.endsWith(".ts")) return next(`${specifier}.ts`, context);
      throw e;
    }
  },
});

const { homeworkViewer, unavailableReason } = await import("../src/lib/accessRules.ts");
const { childProgress, resumeNote } = await import("../src/lib/childProgress.ts");
const { forChild } = await import("../src/lib/childFeedback.ts");
const { forChildGame } = await import("../src/lib/familyView.ts");
const { gameScore, homeworkDone, resultForGame, resultScore, scored } = await import("../src/lib/homework.ts");
const { markRound } = await import("../src/lib/marking.ts");

const T0 = Date.UTC(2026, 10, 1, 10);
const day = (n) => new Date(T0 + n * 86_400_000).toISOString();

const child = (id, over = {}) => ({
  id,
  tutorId: "tutor-a",
  name: `TEST ${id}`,
  createdAt: day(0),
  studentKey: `${id}-child-key`,
  parentKey: `${id}-parent-key`,
  skills: [],
  ...over,
});
const choose = (title, answer = 1) => ({
  kind: "choose",
  title,
  topic: "past tense",
  rounds: [
    { sentence: "I ___ home.", options: ["go", "went"], answer, why: "Yesterday." },
    { sentence: "She ___ milk.", options: ["drank", "drink"], answer: 0, why: "Finished." },
  ],
});
const lessonWith = (studentId, homework, over = {}) => ({
  id: `lesson-${studentId}`,
  title: "Animals",
  studentId,
  mode: "online",
  language: "en-US",
  capture: "both",
  createdAt: day(1),
  interruptions: [],
  transcript: [],
  homework,
  ...over,
});
const finished = (kind, index, right, total, rounds) => ({ kind, index, topic: "past tense", right, total, finishedAt: day(2), rounds });

// ---------------------------------------------------------------------------
// Several assignments
// ---------------------------------------------------------------------------

test("two games of one kind are two results; playing one never finishes the other", () => {
  const hw = { focus: "", sentAt: day(1), exercises: [choose("A"), choose("B")], results: [finished("choose", 1, 2, 2)] };
  assert.equal(resultForGame(hw, 0), undefined);
  assert.equal(resultForGame(hw, 1)?.index, 1);
  assert.deepEqual(childProgress(hw), { state: "started", finished: 1, total: 2 });
  assert.equal(homeworkDone(hw), false);
  hw.results.push(finished("choose", 0, 1, 2));
  assert.equal(homeworkDone(hw), true);
  assert.equal(childProgress(hw).state, "done");
  assert.equal(resumeNote(childProgress(hw)), null);
});

test("each homework keeps its own place: finishing one does not change another", () => {
  const first = { focus: "", sentAt: day(1), exercises: [choose("A")], results: [finished("choose", 0, 2, 2)] };
  const second = { focus: "", sentAt: day(3), exercises: [choose("B")], results: [] };
  assert.equal(childProgress(first).state, "done");
  assert.equal(childProgress(second).state, "new");
  assert.equal(resumeNote(childProgress(second)), null);
});

// ---------------------------------------------------------------------------
// Marking: the browser's say-so is never trusted
// ---------------------------------------------------------------------------

test("the server marks against the approved answer, whatever the page claims", () => {
  const game = choose("A", 1);
  assert.equal(markRound(game, 0, 1)?.right, true);
  assert.equal(markRound(game, 0, 0)?.right, false);
  // An answer outside the options is a wrong answer, not a crash and not a pass.
  const outside = markRound(game, 0, 9);
  assert.equal(outside?.right, false);
  assert.equal(outside?.answered, "(nothing)");
});

test("a malformed reply or a round that does not exist is refused, not saved", () => {
  const game = choose("A");
  assert.equal(markRound(game, 0, "went"), null);
  assert.equal(markRound(game, 0, null), null);
  assert.equal(markRound(game, 0, { right: true }), null);
  assert.equal(markRound(game, 7, 1), null);
  assert.equal(markRound(game, -1, 1), null);
});

test("saying nothing is a skip, not a mistake", () => {
  const speak = { kind: "repeat", title: "Say it", topic: "greetings", rounds: [{ sentence: "Good morning." }] };
  const skipped = markRound(speak, 0, "");
  assert.equal(skipped?.skipped, true);
  const r = { kind: "repeat", index: 0, topic: "greetings", right: 0, total: 1, finishedAt: day(2), rounds: [skipped] };
  // Nothing marked, so nothing counts against the child.
  assert.deepEqual(resultScore(r), { right: 0, total: 0 });
  assert.equal(gameScore({ focus: "", exercises: [speak], results: [r] }).percent, 0);
});

test("'What would you do?' is never a score, even in an old record that has one", () => {
  assert.equal(scored({ kind: "kindness", total: 3 }), false);
  assert.deepEqual(resultScore({ kind: "kindness", topic: "t", right: 2, total: 3, finishedAt: day(2) }), { right: 0, total: 0 });
});

// ---------------------------------------------------------------------------
// What the child sees afterwards
// ---------------------------------------------------------------------------

const learner = (skills) => child("a", { skills });
const skill = (id, topic, evidence) => ({ id, topic, status: "improving", note: "PRIVATE-GOAL", firstSeen: day(0), lastSeen: day(0), lessonIds: [], evidence });

test("a child with no evidence at all gets a kind empty line in both voices", () => {
  for (const plain of [true, false]) {
    const f = forChild(learner([]), [], { plain, now: day(5) });
    assert.deepEqual([f.kept, f.canDo, f.practising, f.tryNext], [[], [], [], []]);
    assert.match(f.empty, /fills in/);
    assert.doesNotMatch(f.empty, /weak|fail|behind|wrong|\d/i);
  }
});

test("games at home alone never make a strength; help is said as help", () => {
  const home = { at: day(2), source: "homework", lessonId: "h1", kind: "choose", right: 3, total: 3 };
  const helped = { ...home, at: day(3), lessonId: "h2", helped: true };
  const s = learner([skill("ps", "Past simple", [home]), skill("pp", "Plurals", [helped])]);
  const f = forChild(s, [], { plain: true, now: day(5) });
  assert.deepEqual(f.canDo, []);
  assert.deepEqual(f.kept, []);
  const text = JSON.stringify(f);
  assert.doesNotMatch(text, /PRIVATE-GOAL/);
  for (const p of f.practising) assert.ok(!/can do/i.test(p.line), `claims too much: ${p.line}`);
});

test("what reaches the child's screen names no other child, no tutor note and no reason", () => {
  const evidence = [{ at: day(1), source: "lesson", lessonId: "l1", status: "struggling", note: "TUTOR-REASON", assessment: "observation" }];
  const s = learner([skill("ps", "Past simple", evidence)]);
  const lesson = lessonWith("a", { focus: "", sentAt: day(1), exercises: [{ ...choose("A"), skillIds: ["ps"] }], results: [] });
  const text = JSON.stringify(forChild(s, [lesson], { plain: false, now: day(5) }));
  for (const secret of ["PRIVATE-GOAL", "TUTOR-REASON", "TEST a", "tutor-a"]) assert.ok(!text.includes(secret), `leaks ${secret}`);
});

test("the game handed to a child keeps the scores and drops the private fields", () => {
  const hw = {
    focus: "",
    sentAt: day(1),
    exercises: [{ ...choose("A"), skillIds: ["sk-1"], edited: day(1) }],
    results: [finished("choose", 0, 1, 2, [{ asked: "x", answered: "y", right: true }])],
  };
  const out = forChildGame(hw);
  assert.doesNotMatch(JSON.stringify(out), /skillIds|sk-1|edited/);
  assert.equal(gameScore({ focus: "", exercises: out.exercises, results: out.results }).total, 1);
});

// ---------------------------------------------------------------------------
// Who can open what, and what a closed door says
// ---------------------------------------------------------------------------

test("an archived child's link opens nothing, and says nothing about why", () => {
  const sam = child("sam", { archivedAt: day(4) });
  const lesson = lessonWith("sam", { focus: "", sentAt: day(1), exercises: [choose("A")] });
  assert.equal(homeworkViewer({ lesson, student: sam, staff: null, familyId: null, key: sam.studentKey }), null);
  assert.equal(unavailableReason({ lesson, student: sam, familyId: null, key: sam.studentKey }), null);
});

test("a group lesson's recording is on no child's page", () => {
  const sam = child("sam");
  const lesson = lessonWith("sam", { focus: "", sentAt: day(1), exercises: [choose("A")] }, { kind: "group" });
  assert.equal(homeworkViewer({ lesson, student: sam, staff: null, familyId: null, key: sam.studentKey }), null);
  assert.equal(unavailableReason({ lesson, student: sam, familyId: sam.id, key: null }), null);
});

test("the parent sees the work only once it is handed in, and never to answer it", () => {
  const sam = child("sam");
  const open = lessonWith("sam", { focus: "", sentAt: day(1), exercises: [choose("A")], results: [] });
  const done = lessonWith("sam", { focus: "", sentAt: day(1), exercises: [choose("A")], results: [finished("choose", 0, 2, 2)] });
  const ask = (lesson) => homeworkViewer({ lesson, student: sam, staff: null, familyId: null, key: sam.parentKey });
  assert.equal(ask(open), null);
  assert.equal(ask(done), "parent");
});

test("a homework that was taken back reads as not open to the child, and comes back when re-sent", () => {
  const sam = child("sam");
  const back = lessonWith("sam", { focus: "", takenBackAt: day(2), exercises: [choose("A")] });
  assert.equal(unavailableReason({ lesson: back, student: sam, familyId: null, key: sam.studentKey }), "taken_back");
  assert.equal(homeworkViewer({ lesson: back, student: sam, staff: null, familyId: null, key: sam.studentKey }), null);
  const again = lessonWith("sam", { ...back.homework, sentAt: day(3), takenBackAt: undefined });
  assert.equal(homeworkViewer({ lesson: again, student: sam, staff: null, familyId: null, key: sam.studentKey }), "child");
});

// ---------------------------------------------------------------------------
// Legacy and partial records
// ---------------------------------------------------------------------------

test("old records with missing fields never crash a child's page", () => {
  assert.equal(childProgress(undefined).state, "new");
  assert.equal(homeworkDone(undefined), false);
  assert.equal(homeworkDone({ focus: "", sentAt: day(1) }), false);
  assert.deepEqual(gameScore(undefined), { right: 0, total: 0, percent: 0 });
  // A result written before `index` existed counts for the first game of its kind only.
  const legacy = { focus: "", sentAt: day(1), exercises: [choose("A"), choose("B")], results: [{ kind: "choose", topic: "t", right: 1, total: 2, finishedAt: day(2) }] };
  assert.ok(resultForGame(legacy, 0));
  assert.equal(resultForGame(legacy, 1), undefined);
  const noLessons = forChild(child("a"), [{ id: "x", studentId: "a", title: "t", mode: "online", language: "en", capture: "tutor", createdAt: day(1), transcript: [] }], { now: day(5) });
  assert.match(noLessons.empty, /fills in/);
});
