/**
 * The child's homework, saved and resumed (F15-T02): every game counts on its
 * own even when two share a kind, results saved before games had a place
 * still count where they always did, and a child who cannot open their own
 * homework is told why while anyone else learns nothing. Fictional learners
 * only. Run with `npm test`.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { unavailableReason } from "../src/lib/accessRules.ts";
import { childProgress } from "../src/lib/childProgress.ts";
import { homeworkDone, resultForGame } from "../src/lib/homework.ts";

const AT = "2026-12-01T10:00:00.000Z";
const game = (kind, title) => ({ kind, title, topic: "Sums", rounds: [{}, {}, {}] });
const result = (kind, extra = {}) => ({ kind, topic: "Sums", right: 2, total: 3, finishedAt: AT, ...extra });
/** Maths homework as sums.ts builds it: two "choose" games, then one "build". */
const sums = (results) => ({
  focus: "",
  sentAt: AT,
  exercises: [game("choose", "Work it out"), game("choose", "Fill the gap"), game("build", "Build it")],
  results,
});

test("two games of one kind are two games: playing one does not finish the other", () => {
  const h = sums([result("choose", { index: 0 })]);
  assert.ok(resultForGame(h, 0));
  assert.equal(resultForGame(h, 1), undefined);
  assert.equal(homeworkDone(h), false);
  assert.deepEqual(childProgress(h), { state: "started", finished: 1, total: 3 });
});

test("each game finished, the homework is done", () => {
  const h = sums([result("choose", { index: 0 }), result("choose", { index: 1 }), result("build", { index: 2 })]);
  assert.equal(homeworkDone(h), true);
  assert.equal(childProgress(h).state, "done");
});

test("a result saved before games had a place counts for the first game of its kind only", () => {
  const h = sums([result("choose")]);
  assert.ok(resultForGame(h, 0), "the old result is the first choose game's");
  assert.equal(resultForGame(h, 1), undefined, "and not the second's");
  assert.equal(homeworkDone(h), false);
  // Old homework with one game of each kind reads exactly as before.
  const old = { focus: "", sentAt: AT, exercises: [game("choose"), game("build")], results: [result("choose"), result("build")] };
  assert.equal(homeworkDone(old), true);
});

test("a result that names its game wins over an old one of the same kind", () => {
  const named = result("choose", { index: 0, right: 3 });
  const h = sums([result("choose", { right: 1 }), named]);
  assert.equal(resultForGame(h, 0), named);
});

test("a result for a game that is not there is never counted", () => {
  const h = sums([result("choose", { index: 7 })]);
  assert.equal([0, 1, 2].filter((i) => resultForGame(h, i)).length, 0);
});

// Who is told why their homework cannot be opened.
const student = (over = {}) => ({ id: "stu-1", tutorId: "t1", name: "Learner One", createdAt: AT, studentKey: "child-key", parentKey: "parent-key", skills: [], ...over });
const lesson = (homework, over = {}) => ({ id: "l1", studentId: "stu-1", kind: "lesson", createdAt: AT, homework, ...over });
const ask = (l, s = student(), who = { familyId: null, key: "child-key" }) => unavailableReason({ lesson: l, student: s, ...who });

test("the child is told the homework was taken back, is not ready, or was put away", () => {
  assert.equal(ask(lesson({ focus: "", takenBackAt: AT })), "taken_back");
  assert.equal(ask(lesson({ focus: "" })), "not_ready");
  assert.equal(ask(lesson({ focus: "" }, { review: { skillIds: [], state: "skipped" } })), "put_away");
  assert.equal(ask(lesson({ focus: "" }), student(), { familyId: "stu-1", key: null }), "not_ready", "signed-in family too");
});

test("open homework, strangers, parents, archived children and groups get no reason", () => {
  assert.equal(ask(lesson({ focus: "", sentAt: AT })), null, "open: nothing to explain");
  assert.equal(ask(lesson({ focus: "", takenBackAt: AT }), student(), { familyId: null, key: "guess" }), null);
  assert.equal(ask(lesson({ focus: "", takenBackAt: AT }), student(), { familyId: null, key: "parent-key" }), null);
  assert.equal(ask(lesson({ focus: "", takenBackAt: AT }), student(), { familyId: "someone-else", key: null }), null);
  assert.equal(ask(lesson({ focus: "", takenBackAt: AT }), student({ archivedAt: AT })), null);
  assert.equal(ask(lesson({ focus: "", takenBackAt: AT }, { kind: "group" })), null);
  assert.equal(ask(lesson(undefined)), null, "no homework at all");
});
