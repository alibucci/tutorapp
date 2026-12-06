/**
 * F11-T04: a tutor changes a game's words and answers before the child
 * starts it, and sends homework again to the same child after taking it
 * back. Fictional data only. Run with `npm test`.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { applyExerciseEdit, editBlocked, editableKind, ExerciseEditIn } from "../src/lib/exerciseEdit.ts";

const NOW = "2026-12-06T09:00:00.000Z";
const choose = {
  kind: "choose",
  title: "Pick the word",
  topic: "Past simple",
  skillIds: ["sk-past"],
  rounds: [{ sentence: "Yesterday I ___ home.", options: ["go", "went", "goed"], answer: 1, why: "Went is the past of go." }],
};
const lesson = (homework, over = {}) => ({ homework: { focus: "", exercises: [choose], ...homework }, ...over });
const edit = (over = {}) => ExerciseEditIn.parse({ index: 0, title: "Pick the past", rounds: choose.rounds, ...over });

test("a game can be changed until the child starts, never a story's", () => {
  assert.equal(editBlocked(lesson({})), null);
  assert.equal(editBlocked(lesson({ sentAt: NOW })), null, "sent but not started");
  assert.match(editBlocked(lesson({ results: [{ kind: "choose", right: 1, total: 1 }] })), /started/);
  assert.match(editBlocked(lesson({}, { module: { storyId: "s1" } })), /story/);
  assert.match(editBlocked(lesson({}, { planCard: { planId: "p", cardId: "c", storyId: "s1" } })), /story/);
  assert.match(editBlocked({ homework: { focus: "", exercises: [] } }), /no games/);
  assert.equal(editableKind("choose"), true);
  assert.equal(editableKind("kindness"), false);
  assert.equal(editableKind("questions"), false);
});

test("an edit changes the words and keeps the kind, the skills and the topic", () => {
  const rounds = [{ sentence: "Last week we ___ a film.", options: ["see", "saw", "seed"], answer: 1, why: "Saw is the past of see." }];
  const out = applyExerciseEdit(choose, edit({ rounds }), NOW);
  assert.ok("exercise" in out);
  assert.equal(out.exercise.kind, "choose");
  assert.deepEqual(out.exercise.skillIds, ["sk-past"]);
  assert.equal(out.exercise.topic, "Past simple");
  assert.equal(out.exercise.title, "Pick the past");
  assert.equal(out.exercise.edited, NOW);
  assert.deepEqual(out.exercise.rounds, rounds);
});

test("an edit that would make an unplayable game is refused", () => {
  const bad = (round) => applyExerciseEdit(choose, edit({ rounds: [{ ...choose.rounds[0], ...round }] }), NOW);
  assert.match(bad({ sentence: "Yesterday I went home." }).error, /gap/);
  assert.match(bad({ options: ["went", "Went", "go"] }).error, /same option/);
  assert.match(bad({ answer: 3 }).error, /right answer/);
  assert.match(bad({ options: ["go", "went"] }).error, /not complete/);
  const catchGame = { kind: "catch", title: "Catch", topic: "t", rule: "Catch the past words", rounds: [{ word: "went", keep: true }] };
  const none = applyExerciseEdit(catchGame, ExerciseEditIn.parse({ index: 0, title: "Catch", rounds: [{ word: "go", keep: false }] }), NOW);
  assert.match(none.error, /at least one/);
  const story = { kind: "questions", title: "Q", topic: "t", rounds: [] };
  assert.match(applyExerciseEdit(story, edit(), NOW).error, /cannot be changed/);
});

test("taken back homework can be sent again to the same child", async () => {
  const { markSent } = await import("../src/lib/autoHomework.ts");
  const { assignmentOf } = await import("../src/lib/assignment.ts");
  const taken = {
    id: "les-r",
    title: "Weekend stories",
    studentId: "stu-r",
    createdAt: NOW,
    interruptions: [],
    transcript: [],
    debrief: [],
    debriefTranscript: [],
    homework: { focus: "went, saw", exercises: [choose], takenBackAt: NOW },
  };
  assert.equal(assignmentOf(taken)?.status, "cancelled");
  const sent = markSent(taken, {}, true);
  assert.ok("homework" in sent, sent.error);
  assert.ok(sent.homework.sentAt);
  assert.equal(sent.homework.takenBackAt, undefined);
  assert.equal(assignmentOf({ ...taken, homework: sent.homework })?.status, "assigned");
});
