/**
 * What the parent's page is built on (F16-T02). Fictional learners only.
 * Run with `npm test`.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { parentEvidence } from "../src/lib/parentEvidence.ts";

const at = (d) => `2026-11-${String(d).padStart(2, "0")}T10:00:00.000Z`;
const lesson = (id, d, over = {}) => ({ id, studentId: "a", title: id, mode: "online", language: "en", capture: "tutor", createdAt: at(d), startedAt: at(d), endedAt: at(d), transcript: [], debrief: [], ...over });
const done = (d) => ({ sentAt: at(d), focus: "", exercises: [{ kind: "choose", topic: "t", rounds: [] }], results: [{ kind: "choose", topic: "t", right: 1, total: 2, finishedAt: at(d + 1), firstRight: 1, firstTotal: 2, attempts: 1 }] });

test("no lessons: says so kindly, no numbers invented", () => {
  const e = parentEvidence([]);
  assert.equal(e.lessonsHeld, 0);
  assert.equal(e.from, null);
  assert.ok(e.limits.some((l) => /nothing to say/.test(l)));
  assert.ok(!JSON.stringify(e).match(/weak|fail|behind|struggl/i));
});

test("lessons, notes and practice are counted separately and dated", () => {
  const lessons = [
    lesson("l1", 2, { parentMessage: { copiedAt: at(3) } }),
    lesson("l2", 9),
    lesson("l3", 16, { homework: done(16) }),
    lesson("p1", 17, { kind: "practice", homework: done(17) }),
  ];
  const e = parentEvidence(lessons);
  assert.equal(e.lessonsHeld, 3);
  assert.equal(e.notesSent, 1);
  assert.equal(e.activitiesFinished, 2);
  assert.equal(e.from, "2026-11-02");
  assert.equal(e.to, "2026-11-18");
  assert.ok(e.limits.some((l) => /no note yet/.test(l)));
});

test("practice not played is a limit, never a wrong answer; review and story are not lessons held", () => {
  const e = parentEvidence([lesson("l1", 2), lesson("r1", 3, { review: { state: "deferred" } }), lesson("s1", 4, { module: "story" })]);
  assert.equal(e.lessonsHeld, 1);
  assert.equal(e.activitiesFinished, 0);
  assert.ok(e.limits.some((l) => /never counted as a wrong answer/.test(l)));
});

test("a child who only comes to group lessons has lessons held, not 'no lessons'", () => {
  const e = parentEvidence([], [lesson("g1", 5, { kind: "group" }), lesson("g2", 12, { kind: "group" })]);
  assert.equal(e.lessonsHeld, 2);
  assert.equal(e.from, "2026-11-05");
  assert.ok(!e.limits.some((l) => /No lessons are recorded/.test(l)));
});

test("a split group lesson is counted once: the child's own copy, not the group lesson too", () => {
  const group = lesson("g1", 5, { kind: "group" });
  const copy = lesson("c1", 5, { groupId: "g1" });
  assert.equal(parentEvidence([copy], [group]).lessonsHeld, 1);
  assert.equal(parentEvidence([], [group]).lessonsHeld, 1);
});
