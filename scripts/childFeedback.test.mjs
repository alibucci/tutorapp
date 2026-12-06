/**
 * What a child is told about how they are doing (F15-T03). Fictional learners
 * only. Run with `npm test`.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { forChild } from "../src/lib/childFeedback.ts";

const T0 = Date.UTC(2026, 10, 1, 10);
const day = (n) => new Date(T0 + n * 86_400_000).toISOString();
const skill = (id, topic, over = {}) => ({ id, topic, status: "improving", note: "PRIVATE-GOAL", firstSeen: day(0), lastSeen: day(0), lessonIds: [], ...over });
const student = (skills) => ({ id: "a", tutorId: "t1", name: "Learner a", createdAt: day(0), studentKey: "k", parentKey: "p", skills });
const result = (at, right, total) => ({ kind: "choose", topic: "Past simple", right, total, finishedAt: at, firstRight: right, firstTotal: total, attempts: 1 });
const homework = (id, at, results) => ({
  id, studentId: "a", title: id, mode: "online", language: "en", capture: "tutor", createdAt: at, transcript: [], debrief: [],
  homework: { sentAt: at, focus: "", exercises: results.map((r) => ({ kind: r.kind, topic: r.topic, rounds: [], skillIds: ["ps"] })), results },
});

test("a learner with no evidence gets a kind empty line, never a deficit", () => {
  const f = forChild(student([skill("ps", "Past simple")]), [], { now: day(5) });
  assert.deepEqual(f.canDo, []);
  assert.deepEqual(f.practising, []);
  assert.deepEqual(f.tryNext, []);
  assert.match(f.empty, /fills in/);
  assert.doesNotMatch(f.empty, /weak|fail|behind|wrong/i);
});

test("too little evidence is left out, not shown as weakness", () => {
  const s = student([skill("ps", "Past simple", { evidence: [{ at: day(1), source: "lesson", lessonId: "l1", status: "struggling", note: "TUTOR-REASON", assessment: "observation" }] })]);
  const f = forChild(s, [homework("h1", day(1), [result(day(2), 1, 3)])], { plain: true, now: day(5) });
  const text = JSON.stringify(f);
  for (const secret of ["PRIVATE-GOAL", "TUTOR-REASON", "WRONG", "Learner a"]) assert.ok(!text.includes(secret), `leaks ${secret}`);
  for (const p of f.practising) assert.ok(["Worth another go", "Getting there", "Just started"].includes(p.line));
});

test("wording follows the style and carries no score, rank or streak", () => {
  const s = student([skill("ps", "Past simple", { evidence: [{ at: day(1), source: "lesson", lessonId: "l1", status: "struggling", note: "x", assessment: "observation" }] })]);
  const lessons = [homework("h1", day(1), [result(day(2), 1, 3), { ...result(day(3), 1, 3), kind: "match" }])];
  const plain = forChild(s, lessons, { plain: true, now: day(5) });
  const game = forChild(s, lessons, { plain: false, now: day(5) });
  for (const f of [plain, game]) {
    const text = JSON.stringify(f);
    assert.doesNotMatch(text, /\d|streak|rank|level|score|points|best/i);
  }
  assert.ok(plain.practising.length > 0, "the fixture reaches a state worth saying");
  assert.equal(plain.practising.length, game.practising.length);
  assert.notEqual(plain.practising[0].line, game.practising[0].line);
});

test("tryNext holds at most three topics and never a topic already a strength", () => {
  const f = forChild(student([]), [], { now: day(5) });
  assert.ok(f.tryNext.length <= 3);
  assert.ok(f.tryNext.every((t) => !f.canDo.includes(t)));
});
