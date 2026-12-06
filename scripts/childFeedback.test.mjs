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
  for (const p of f.practising) assert.ok(["Worth another go", "Getting there", "Just started", "Done with some help"].includes(p.line));
});

test("wording follows the style and carries no score, rank or streak", () => {
  const s = student([skill("ps", "Past simple", { evidence: [{ at: day(1), source: "lesson", lessonId: "l1", status: "struggling", note: "x", assessment: "observation" }] })]);
  const lessons = [homework("h1", day(1), [result(day(2), 1, 3), { ...result(day(3), 1, 3), kind: "match" }])];
  const plain = forChild(s, lessons, { plain: true, now: day(5) });
  const game = forChild(s, lessons, { plain: false, now: day(5) });
  for (const f of [plain, game]) {
    // What the child reads: everything but the link's target.
    const text = JSON.stringify({ ...f, tryNext: f.tryNext.map((t) => ({ ...t, lessonId: undefined })) });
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

const seen = (at, status, over = {}) => ({ at, source: "lesson", lessonId: `l-${at}`, status, note: "TUTOR-REASON", assessment: "observation", ...over });
const game = (at, kind, right, total) => ({ at, source: "homework", lessonId: `h-${at}`, kind, right, total });
const sent = (id, at, skillIds, over = {}) => ({
  id, studentId: "a", title: id, mode: "online", language: "en", capture: "tutor", createdAt: at, transcript: [], debrief: [],
  homework: { sentAt: at, focus: "", exercises: [{ kind: "choose", topic: "x", rounds: [], skillIds }], results: [] },
  ...over,
});

test("taught, shown and kept are told apart", () => {
  const s = student([
    skill("now", "Can do now", { evidence: [seen(day(1), "solid")] }),
    skill("kept", "Kept", { evidence: [seen(day(1), "solid"), game(day(10), "build", 3, 3)] }),
    skill("new", "Just met", { evidence: [game(day(2), "choose", 3, 3)] }),
  ]);
  const f = forChild(s, [], { plain: true, now: day(12) });
  assert.deepEqual(f.canDo, ["Can do now"]);
  assert.deepEqual(f.kept, ["Kept"]);
  assert.deepEqual(f.practising, [{ topic: "Just met", line: "Just started", stage: "taught" }]);
  assert.equal(f.empty, null);
});

test("an old strength is not claimed; help is said as help, unknown help is not", () => {
  const s = student([
    skill("old", "Long ago", { evidence: [seen(day(1), "solid")] }),
    skill("help", "With help", { evidence: [seen(day(70), "solid", { assistance: "assisted" })] }),
    skill("partly", "Partly", { evidence: [seen(day(70), "improving")] }),
  ]);
  const f = forChild(s, [], { plain: true, now: day(75) });
  assert.deepEqual(f.canDo, []);
  assert.deepEqual(f.kept, []);
  const line = (t) => f.practising.find((p) => p.topic === t)?.line;
  assert.equal(line("Long ago"), "Been a while - worth a quick go");
  assert.equal(line("With help"), "Done with some help");
  assert.equal(line("Partly"), "Getting there");
});

test("try next: most useful first, each a door into the child's own practice", () => {
  const s = student([
    skill("dev", "Developing", { evidence: [seen(day(1), "improving")] }),
    skill("np", "Needs practice", { evidence: [seen(day(1), "struggling")] }),
    skill("np2", "Played before", { evidence: [seen(day(1), "struggling")] }),
    skill("away", "Put away", { evidence: [seen(day(1), "struggling")] }),
  ]);
  const done = sent("old", day(2), ["np2"]);
  done.homework.results = [{ kind: "choose", topic: "x", right: 1, total: 1, finishedAt: day(3), index: 0 }];
  const lessons = [
    sent("open", day(3), ["np", "dev"]),
    done,
    sent("aside", day(4), ["away"], { review: { state: "cancelled" } }),
    sent("group", day(4), ["away"], { kind: "group" }),
    { ...sent("other", day(4), ["away"]), studentId: "b" },
  ];
  const f = forChild(s, lessons, { now: day(5) });
  assert.equal(f.tryNext.length, 3);
  assert.deepEqual(f.tryNext[0], { topic: "Needs practice", lessonId: "open", again: false });
  assert.deepEqual(f.tryNext[1], { topic: "Played before", lessonId: "old", again: true });
  // Something to open comes before a more useful topic with nothing to open.
  assert.deepEqual(f.tryNext[2], { topic: "Developing", lessonId: "open", again: false });
  // Put away, a group's lesson and another child's homework are never offered.
  assert.ok(!f.tryNext.some((t) => t.topic === "Put away"), "three at most, nothing to open last");
  const only = forChild(student([skill("away", "Put away", { evidence: [seen(day(1), "struggling")] })]), lessons, { now: day(5) });
  assert.deepEqual(only.tryNext, [{ topic: "Put away", lessonId: null, again: false }]);
});
