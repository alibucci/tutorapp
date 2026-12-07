/**
 * Coverage reconciliation and learning evidence integration (F10-T04, D40):
 * when the debrief and the evidence disagree, neither wins until the tutor
 * says so. Fictional learners only, no model calls. Run with
 * `node --import ./scripts/ts-resolve.mjs --test scripts/reconcile.test.mjs`.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { analyseLearner, forPlanner } from "../src/lib/learningOutputs.ts";
import { learnerEvidence, pendingVerdicts } from "../src/lib/learningEvidence.ts";
import { applyMemoryWrite, tutorActor } from "../src/lib/memoryPolicy.ts";

const T0 = Date.UTC(2026, 10, 1, 10);
const day = (n) => new Date(T0 + n * 86_400_000).toISOString();
const tutor = tutorActor({ id: "t1", role: "tutor" });
const system = { kind: "system", what: "homework" };

const skill = (id, topic, over = {}) => ({
  id,
  topic,
  status: "improving",
  note: "",
  firstSeen: day(0),
  lastSeen: day(1),
  lessonIds: [],
  evidence: [],
  ...over,
});
const student = (id, skills = [], over = {}) => ({
  id,
  tutorId: "t1",
  name: `Learner ${id}`,
  createdAt: day(0),
  studentKey: "k",
  parentKey: "p",
  skills,
  ...over,
});
const lesson = (id, studentId, over = {}) => ({
  id,
  studentId,
  title: id,
  mode: "online",
  language: "en",
  capture: "tutor",
  createdAt: day(1),
  startedAt: day(1),
  endedAt: day(1),
  interruptions: [],
  transcript: [],
  debrief: [],
  ...over,
});
const observed = (lessonId, status) => ({
  at: day(1),
  source: "lesson",
  lessonId,
  status,
  assessment: "observation",
});
const struggling = (lessonId = "l1") => observed(lessonId, "struggling");
const conflict = (what = "Past simple", over = {}) => ({
  what,
  debrief: "we covered it and they were fine",
  lesson: "they could not make the questions",
  ...over,
});
const correct = (s, write, now = day(4)) => {
  const r = applyMemoryWrite(s, write, tutor, now);
  assert.equal(r.outcome, "applied", `correction applied: ${r.outcome}`);
  return { ...s, ...r.patch };
};

// ---------------------------------------------------------------------------
// Conflicting evidence: unresolved, and no conclusion written
// ---------------------------------------------------------------------------

test("a debrief that disagrees with the recording leaves the point unresolved and writes no conclusion", () => {
  const a = student("a", [skill("ps", "Past simple", { evidence: [struggling()] })]);
  const l1 = lesson("l1", "a", { conflicts: [conflict()] });
  const out = analyseLearner(a, [l1], { now: day(3) });

  // Both sides are kept: the evidence reads as it always did, the conflict is flagged.
  assert.equal(learnerEvidence(a, [l1]).length, 1, "the evidence record is kept, not deleted");
  assert.equal(out.skills[0].state, "needs_practice", "the evidence side is still shown to the tutor");
  assert.equal(out.skills[0].unresolved, true);
  assert.equal(out.unresolved.length, 1);
  assert.equal(out.unresolved[0].kind, "conflict");
  assert.equal(out.unresolved[0].skillId, "ps");
  assert.equal(out.unresolved[0].debrief, "we covered it and they were fine");
  assert.equal(out.unresolved[0].evidence, "they could not make the questions");
  assert.deepEqual(out.unresolved[0].refs, ["lesson:l1|ps"], "it names the evidence behind it");
  // Neither side wins: no F08 conclusion, no planner line, no state movement.
  assert.deepEqual(out.needs, [], "the conflict is not read as a need");
  assert.deepEqual(out.strengths, []);
  assert.deepEqual(forPlanner(out), []);
  assert.deepEqual(out.progress, []);
});

test("the tutor's own word confirms the point; a later game or group check cannot", () => {
  const a = student("a", [skill("ps", "Past simple", { evidence: [struggling()] })]);
  const l1 = lesson("l1", "a", { conflicts: [conflict()] });
  // Not a confirmation: the evidence side of the same lesson, nor a later game.
  assert.ok(pendingVerdicts(a, [l1]).some((p) => p.id.startsWith("conflict:l1")));
  const withGame = student("a", [
    skill("ps", "Past simple", {
      evidence: [
        struggling(),
        { at: day(3), source: "homework", lessonId: "h1", kind: "choose", right: 4, total: 4 },
      ],
    }),
  ]);
  assert.ok(
    pendingVerdicts(withGame, [l1]).some((p) => p.id.startsWith("conflict:l1")),
    "a later game does not confirm a debrief",
  );
  // The tutor's correction is: the newer tutor observation, at/after the point.
  const after = analyseLearner(correct(a, { kind: "skill_correction", skillId: "ps", status: "solid" }), [l1], { now: day(5) });
  assert.deepEqual(after.unresolved, [], "the point is settled");
  assert.equal(after.skills[0].unresolved, false);
  assert.equal(after.skills[0].state, "demonstrated_strength");
  assert.deepEqual(after.strengths.map((c) => c.topic), ["Past simple"], "the correction updates the conclusion");
  assert.deepEqual(after.needs, []);
});

// ---------------------------------------------------------------------------
// Missing evidence: flagged, never guessed
// ---------------------------------------------------------------------------

test("a plan point the check could not settle is flagged as missing, not taught and not missed", () => {
  const a = student("a", [skill("ps", "Past simple")]);
  const l1 = lesson("l1", "a", {
    planCheck: { done: [], partial: [], missed: [], unclear: ["Past simple"], at: day(1) },
  });
  const out = analyseLearner(a, [l1], { now: day(3) });
  assert.equal(out.unresolved.length, 1);
  assert.equal(out.unresolved[0].kind, "missing");
  assert.equal(out.unresolved[0].skillId, "ps");
  assert.deepEqual(out.unresolved[0].refs, ["coverage:l1"]);
  // The check's own answer is kept: unsure, not moved to taught or not reached.
  assert.deepEqual(out.coverage.taught, []);
  assert.deepEqual(out.coverage.notReached, []);
  assert.ok(out.coverage.unsure.some((u) => u.point === "Past simple"));
  assert.equal(out.skills[0].state, "insufficient_evidence", "nothing shown, so nothing claimed");
  assert.deepEqual(out.strengths, []);
  assert.deepEqual(out.needs, []);
});

test("evidence a source could not vouch for is kept and flagged, and never counted", () => {
  const a = student("a", [
    skill("ps", "Past simple", {
      evidence: [{ at: day(2), source: "homework", lessonId: "h1", kind: "choose", right: 0, total: 5, reliability: "conflicting" }],
    }),
  ]);
  const out = analyseLearner(a, [], { now: day(3) });
  assert.equal(out.unresolved.length, 1);
  assert.equal(out.unresolved[0].id, "evidence:homework:h1:choose");
  assert.equal(out.unresolved[0].skillId, "ps");
  assert.equal(out.skills[0].state, "insufficient_evidence");
  assert.equal(out.skills[0].attempts[0].counted, false);
});

// ---------------------------------------------------------------------------
// Group evidence stays with the group
// ---------------------------------------------------------------------------

test("a group lesson's disagreement and unclear points never reach an individual's reconciliation", () => {
  const a = student("a", [skill("ps", "Past simple", { evidence: [observed("g1-a", "improving")] })]);
  const g = lesson("g1", "a", {
    kind: "group",
    groupStudentIds: ["a", "b"],
    conflicts: [conflict("Past simple")],
    planCheck: { done: [], partial: [], missed: [], unclear: ["Past simple"], at: day(1) },
  });
  const mine = lesson("g1-a", "a", { groupId: "g1" });
  const out = analyseLearner(a, [mine], { now: day(3), groupLessons: [g] });
  assert.deepEqual(out.unresolved, []);
  assert.equal(out.skills[0].unresolved, false);
  assert.ok(out.groupEvidence.some((r) => r.id === "coverage:g1"), "the group's coverage is still kept with the group");
  assert.equal(out.skills[0].state, "developing", "the learner's own observation is what it always was");
  // Passing the group lesson in as one of their lessons changes nothing.
  assert.deepEqual(analyseLearner(a, [g, mine], { now: day(3), groupLessons: [g] }).unresolved, []);
});

// ---------------------------------------------------------------------------
// The same event, however often it arrives, is one record
// ---------------------------------------------------------------------------

test("repeating an event creates no second record and no second unresolved item", () => {
  const one = struggling();
  const a = student("a", [skill("ps", "Past simple", { evidence: [one, { ...one }] })]);
  const l1 = lesson("l1", "a", { conflicts: [conflict(), conflict()] });
  assert.equal(learnerEvidence(a, [l1]).length, 1, "one evidence record");
  assert.equal(pendingVerdicts(a, [l1]).length, 1, "one unresolved item");

  // The same game recorded on the skill and in the homework is one activity.
  const result = (at) => ({
    kind: "choose",
    topic: "Past simple",
    right: 3,
    total: 4,
    finishedAt: at,
    firstRight: 3,
    firstTotal: 4,
    attempts: 1,
  });
  const h = lesson("h1", "a", {
    homework: {
      sentAt: day(1),
      focus: "",
      exercises: [{ kind: "choose", topic: "Past simple", rounds: [], skillIds: ["ps"] }],
      results: [result(day(2)), result(day(2))],
    },
  });
  assert.equal(learnerEvidence(student("a", [skill("ps", "Past simple")]), [h]).filter((r) => r.source === "homework").length, 1);

  // And at the intake: played twice, the second changes nothing.
  const s0 = student("a", [skill("ps", "Past simple")]);
  const practice = (id) => ({
    kind: "practice_result",
    lesson: { id, studentId: "a" },
    skillIds: ["ps"],
    topic: "Past simple",
    practice: { at: day(2), lessonId: id, source: "homework", right: 3, total: 4, kind: "choose", mistakes: [] },
  });
  const once = applyMemoryWrite(s0, practice("h9"), system, day(3));
  assert.equal(once.outcome, "applied");
  const twice = applyMemoryWrite({ ...s0, ...once.patch }, practice("h9"), system, day(3));
  assert.equal(twice.outcome, "ignored", "a repeated event is not recorded twice");
});

// ---------------------------------------------------------------------------
// A correction changes the derived conclusions
// ---------------------------------------------------------------------------

test("correcting a status again moves the derived conclusion with it", () => {
  const a = student("a", [skill("ps", "Past simple", { evidence: [struggling()] })]);
  const l1 = lesson("l1", "a", { conflicts: [conflict()] });
  const good = correct(a, { kind: "skill_correction", skillId: "ps", status: "solid" }, day(4));
  assert.deepEqual(analyseLearner(good, [l1], { now: day(5) }).strengths.map((c) => c.topic), ["Past simple"]);

  const back = correct(good, { kind: "skill_correction", skillId: "ps", status: "struggling" }, day(6));
  const out = analyseLearner(back, [l1], { now: day(7) });
  assert.deepEqual(out.strengths, [], "the older word no longer holds");
  assert.deepEqual(out.needs.map((c) => c.topic), ["Past simple"]);
  assert.deepEqual(out.unresolved, [], "the tutor's newer word settles the point");
});
