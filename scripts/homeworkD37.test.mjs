/**
 * F11-T04, D37: the tutor asks the AI to change one game, and sends a
 * homework on to another child as a copy built for them. Fictional data
 * only; no model is called. Run with `npm test`.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { ExerciseAskIn, askSchema, askSystem, spokenName } from "../src/lib/exerciseAsk.ts";
import { applyExerciseEdit } from "../src/lib/exerciseEdit.ts";
import { COPY_REQUEST_MAX, copyBlocked, copyRequest, copyTip } from "../src/lib/homeworkCopy.ts";

const choose = {
  kind: "choose",
  title: "Pick the word",
  topic: "Past simple: go/went",
  rounds: [{ sentence: "Yesterday Robin ___ home.", options: ["go", "went", "goed"], answer: 1, why: "Went is the past of go." }],
};

test("asking the AI needs a short instruction for one game", () => {
  assert.ok(ExerciseAskIn.safeParse({ index: 0, instruction: "Make it about football" }).success);
  assert.equal(ExerciseAskIn.safeParse({ index: 0, instruction: "ok" }).success, false);
  assert.equal(ExerciseAskIn.safeParse({ index: 0, instruction: "x".repeat(301) }).success, false);
  assert.equal(ExerciseAskIn.safeParse({ index: 40, instruction: "Easier words" }).success, false);
});

test("the AI's game has the shape a hand edit saves, kind by kind", () => {
  const good = {
    title: "Football past",
    rounds: [{ sentence: "On Saturday we ___ to the match.", options: ["go", "went", "goed"], answer: 1, why: "Went is the past of go." }],
  };
  const parsed = askSchema("choose").parse(good);
  const saved = applyExerciseEdit(choose, { index: 0, ...parsed }, "2026-12-06T10:00:00.000Z");
  assert.ok("exercise" in saved, "a draft that parses also saves");
  assert.equal(saved.exercise.kind, "choose");
  assert.equal(saved.exercise.topic, choose.topic, "the topic stays");

  assert.equal(askSchema("choose").safeParse({ ...good, rounds: [{ ...good.rounds[0], options: ["go", "went"] }] }).success, false);
  assert.ok(askSchema("catch").shape.rule, "catch carries its rule");
  assert.ok(askSchema("dialogue").shape.setting, "dialogue carries its setting");
  assert.equal(askSchema("choose").shape.rule, undefined);
});

test("the AI is told who plays it and to change only what was asked", () => {
  const kid = askSystem("choose", true);
  const grown = askSystem("choose", false);
  assert.match(kid, /no grammar words/);
  assert.doesNotMatch(grown, /no grammar words/);
  for (const prompt of [kid, grown]) {
    assert.match(prompt, /Keep everything else as it is/);
    assert.match(prompt, /Keep practising exactly what the game practises/);
    assert.match(prompt, /written Learner/);
    assert.match(prompt, /exactly one gap/);
  }
});

test("a homework goes on to another child unless it is a story or a Smart Review", () => {
  const lesson = (over = {}) => ({ homework: { focus: "", exercises: [choose] }, ...over });
  assert.equal(copyBlocked(lesson()), null);
  assert.match(copyBlocked(lesson({ module: { storyId: "s1" } })), /story/);
  assert.match(copyBlocked(lesson({ planCard: { planId: "p", cardId: "c", storyId: "s1" } })), /story/);
  assert.match(copyBlocked(lesson({ review: { reason: "r", skillIds: [], minutes: 10, by: "tutor" } })), /Smart Review/);
  assert.match(copyBlocked({ homework: { focus: "", exercises: [] } }), /no games/);
});

test("the copy carries what it practises, never the first child's name", () => {
  const robin = { name: "Robin Fictional" };
  const fromLesson = copyRequest({ kind: undefined, title: "Lesson", homework: { focus: "", exercises: [choose, { ...choose, title: "B" }] } }, robin);
  assert.equal(fromLesson, "Past simple: go/went", "the games' topic, once");

  const practice = copyRequest(
    { kind: "practice", request: "Robin's football words for Friday", title: "x", homework: { focus: "", exercises: [choose] } },
    robin,
  );
  assert.doesNotMatch(practice, /Robin/);
  assert.match(practice, /football words for Friday/);

  const long = copyRequest({ kind: "practice", request: "a".repeat(400), title: "x", homework: { focus: "", exercises: [choose] } }, robin);
  assert.equal(long.length, COPY_REQUEST_MAX);
  assert.equal(copyRequest({ kind: "practice", request: "", title: "x", homework: { focus: "", exercises: [] } }, robin), null);
});

test("the tip the other child reads names them, not the first child", () => {
  const tip = copyTip({ homework: { focus: "Robin, say what you did yesterday!" } }, { name: "Robin" }, { name: "Sam Example" }, "x");
  assert.equal(tip, "Sam, say what you did yesterday!");
  assert.equal(copyTip({ homework: { focus: "" } }, { name: "Robin" }, { name: "Sam" }, "Past simple"), "Past simple");
});

test("the AI's version calls the child what the game called them", () => {
  assert.equal(spokenName("Robin and the Hungry Dinosaur", "Robin Lee"), "Robin");
  assert.equal(spokenName("Robin Lee goes home", "Robin Lee"), "Robin Lee");
  assert.equal(spokenName("A game with no name", "Robin Lee"), "Robin");
  assert.equal(spokenName("Robinson went home", "Robin Lee"), "Robin", "a longer word is not the name");
});
