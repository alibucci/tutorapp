/**
 * Evidence attribution and the shared analytics outputs (F02-T04, F02-T05).
 * Fictional learners only. Run with
 * `node --import ./scripts/ts-resolve.mjs --test scripts/learningEvidence.test.mjs`.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { assessSkill } from "../src/lib/evidence.ts";
import { admit, attributionOf, coverageProgression, learnerEvidence, participationOf } from "../src/lib/learningEvidence.ts";
import { MISSED_DAYS, analyseLearner, describeForFamily, forBrief, forPlanner, forReview, forWeeklyNote } from "../src/lib/learningOutputs.ts";
import { applyMemoryWrite, tutorActor } from "../src/lib/memoryPolicy.ts";

const T0 = Date.UTC(2026, 10, 1, 10);
const day = (n) => new Date(T0 + n * 86_400_000).toISOString();
const system = { kind: "system", what: "homework" };
const accepted = tutorActor({ id: "t1", role: "tutor" }, "accepted");

const skill = (id, topic, over = {}) => ({ id, topic, status: "improving", note: "a goal line", firstSeen: day(0), lastSeen: day(0), lessonIds: [], ...over });
const student = (id, skills = [], over = {}) => ({ id, tutorId: "t1", name: `Learner ${id}`, createdAt: day(0), studentKey: "k", parentKey: "p", skills, ...over });
const apply = (s, write, actor, now = day(5)) => {
  const r = applyMemoryWrite(s, write, actor, now);
  return { ...r, student: r.patch ? { ...s, ...r.patch } : s };
};
const game = (lesson, right, total, over = {}) => ({
  kind: "practice_result",
  lesson,
  skillIds: ["ps"],
  topic: "Past simple",
  practice: { at: day(2), lessonId: lesson.id, source: "homework", right, total, kind: "choose", mistakes: [], ...over },
});
const result = (kind, right, total, at, over = {}) => ({ kind, topic: "Past simple", right, total, finishedAt: at, firstRight: right, firstTotal: total, attempts: 1, ...over });
const homeworkLesson = (id, studentId, sentAt, results = [], exercises = results.map((r) => ({ kind: r.kind, topic: r.topic, rounds: [], skillIds: ["ps"] })), over = {}) => ({
  id,
  studentId,
  title: id,
  mode: "online",
  language: "en",
  capture: "tutor",
  createdAt: sentAt,
  transcript: [],
  debrief: [],
  homework: { sentAt, focus: "", exercises, results },
  ...over,
});
const groupLesson = (id, children, over = {}) => ({
  id,
  studentId: children[0],
  title: id,
  kind: "group",
  mode: "in_person",
  language: "en",
  capture: "tutor",
  createdAt: day(1),
  startedAt: day(1),
  groupStudentIds: children,
  transcript: [],
  debrief: [],
  planCard: { planId: "p1", cardId: "c1" },
  planCheck: { done: ["Past simple", 'the word "went"'], partial: [], missed: ["Question formation"], unclear: ['the word "saw"'], at: day(1) },
  ...over,
});
const childLesson = (id, studentId, groupId, over = {}) => ({
  id,
  studentId,
  groupId,
  title: id,
  mode: "in_person",
  language: "en",
  capture: "tutor",
  createdAt: day(1),
  transcript: [],
  debrief: [],
  ...over,
});

// ---------------------------------------------------------------------------
// T04: attribution
// ---------------------------------------------------------------------------

test("attribution: own lesson is individual, a group lesson is the group's, anyone else's is nothing", () => {
  assert.equal(attributionOf({ studentId: "a" }, "a"), "individual");
  assert.equal(attributionOf({ studentId: "a" }, "b"), null);
  assert.equal(attributionOf({ studentId: "a", kind: "group", groupStudentIds: ["a", "b"] }, "b"), "group");
  assert.equal(attributionOf({ studentId: "a", kind: "group", groupStudentIds: ["a", "b"] }, "a"), "group", "even the first child");
  assert.equal(attributionOf({ studentId: "a", kind: "group", groupStudentIds: ["a", "b"] }, "c"), null);
});

test("only the learner's own, reliable performance evidence may move a state", () => {
  const base = { attribution: "individual", studentId: "a", category: "performance", reliability: "reliable" };
  assert.equal(admit(base, "a").moves, true);
  assert.equal(admit({ ...base, attribution: "group", studentId: undefined }, "a").moves, false);
  assert.equal(admit(base, "b").moves, false);
  assert.equal(admit({ ...base, category: "coverage" }, "a").moves, false);
  for (const reliability of ["uncertain", "missing", "conflicting"]) assert.equal(admit({ ...base, reliability }, "a").moves, false);
});

test("A's mistake never updates B: a homework owned by A is refused on B", () => {
  const b = student("b", [skill("ps", "Past simple")]);
  const r = apply(b, game({ id: "hA", studentId: "a" }, 0, 4, { mistakes: [{ asked: "q", answered: "goed", correct: "went" }] }), system);
  assert.equal(r.outcome, "refused");
  assert.deepEqual(r.student.skills, b.skills);
});

test("group-level evidence never reaches a child: results and lesson changes on a group lesson are refused", () => {
  const a = student("a", [skill("ps", "Past simple")]);
  const group = { id: "g1", studentId: "a", kind: "group", groupStudentIds: ["a", "b"] };
  assert.equal(apply(a, game(group, 0, 4), system).outcome, "refused");
  const changes = [{ skillId: "ps", topic: "Past simple", to: "struggling", note: "x", reason: "someone said goed" }];
  const r = apply(a, { kind: "lesson_changes", lessonId: "g1", changes, lesson: group }, accepted);
  assert.equal(r.outcome, "refused");
  assert.deepEqual(r.student.skills, a.skills);
  // The child's own split lesson is fine.
  const own = { id: "g1-a", studentId: "a", groupId: "g1" };
  assert.equal(apply(a, { kind: "lesson_changes", lessonId: "g1-a", changes, lesson: own }, accepted).outcome, "applied");
  // A lesson object for another lesson than the one named is not accepted either.
  assert.equal(apply(a, { kind: "lesson_changes", lessonId: "g1-a", changes, lesson: { ...own, id: "other" } }, accepted).outcome, "refused");
});

test("group coverage is stored once as the group's, never copied onto a child's skills or states", () => {
  const skills = [skill("ps", "Past simple", { status: "struggling", lessonIds: ["g1-a"], evidence: [{ at: day(1), source: "lesson", lessonId: "g1-a", status: "struggling", assessment: "observation" }] })];
  const g = groupLesson("g1", ["a", "b"]);
  const a = student("a", skills);
  const lessons = [g, childLesson("g1-a", "a", "g1", { transcript: [{ t: 0, text: "I goed", speaker: "student" }] })];
  const before = assessSkill(a.skills[0], day(5));
  const ev = learnerEvidence(a, lessons, [g]);
  const coverage = ev.filter((r) => r.category === "coverage");
  assert.equal(coverage.length, 1, "one record, however it is reached");
  assert.equal(coverage[0].attribution, "group");
  assert.equal(coverage[0].movesState, false);
  assert.deepEqual(coverage[0].participants, ["a", "b"]);
  assert.equal(coverage[0].studentId, undefined);
  // The skill's own record is untouched and reads the same.
  assert.deepEqual(assessSkill(a.skills[0], day(5)), before);
  const out = analyseLearner(a, lessons, { now: day(5), groupLessons: [g] });
  assert.ok(out.groupEvidence.some((r) => r.id === "coverage:g1"));
  assert.ok(![...out.strengths, ...out.needs, ...out.developing].some((c) => c.refs.includes("coverage:g1")), "no conclusion rests on group evidence");
});

test("coverage is taught, never demonstrated", () => {
  for (const v of ["done", "partial", "missed", "unclear"]) assert.notEqual(coverageProgression(v), "demonstrated");
  assert.equal(coverageProgression("done"), "taught");
  assert.equal(coverageProgression("missed"), "planned");
  assert.equal(coverageProgression("unclear"), null);
  const own = homeworkLesson("l1", "a", day(1), [], [], { planCard: { planId: "p", cardId: "c" }, planCheck: { done: ["Past simple"], partial: [], missed: [], at: day(1) } });
  const a = student("a", [skill("ps", "Past simple")]);
  const [rec] = learnerEvidence(a, [own]).filter((r) => r.category === "coverage");
  assert.equal(rec.attribution, "individual");
  assert.equal(rec.progression, "taught");
  assert.equal(rec.movesState, false, "even the learner's own coverage never moves a state");
  assert.deepEqual(rec.skillIds, ["ps"], "mapped to the concept it covered");
  const out = analyseLearner(a, [own], { now: day(3) });
  assert.equal(out.skills[0].state, "insufficient_evidence", "taught, and nothing shown: still nothing known");
  assert.deepEqual(out.coverage.taught.map((x) => x.point), ["Past simple"]);
});

test("deduplication across sources: one game is one record and is counted once", () => {
  // One game recorded on two skills, and also present as the homework's own result.
  const skills = [
    skill("ps", "Past simple", { evidence: [{ at: day(2), source: "homework", lessonId: "h1", kind: "choose", right: 3, total: 4, sharedWith: ["irr"] }] }),
    skill("irr", "Irregular past verbs", { evidence: [{ at: day(2), source: "homework", lessonId: "h1", kind: "choose", right: 3, total: 4, sharedWith: ["ps"] }] }),
  ];
  const h1 = homeworkLesson("h1", "a", day(1), [result("choose", 3, 4, day(2))], [{ kind: "choose", topic: "Past simple", rounds: [], skillIds: ["ps", "irr"] }]);
  const a = student("a", skills);
  const games = learnerEvidence(a, [h1]).filter((r) => r.source === "homework");
  assert.equal(games.length, 1);
  assert.deepEqual(games[0].skillIds.sort(), ["irr", "ps"]);
  const out = analyseLearner(a, [h1], { now: day(5) });
  assert.deepEqual([out.performance.firstTry.right, out.performance.firstTry.total, out.performance.firstTry.activities], [3, 4, 1]);
  assert.equal(out.performance.firstTry.line, "3 of 4 marked rounds right, first try, over 1 activity");
  // The same result arriving twice at the intake is recorded once.
  const s0 = student("a", [skill("ps", "Past simple")]);
  const once = apply(s0, game({ id: "h9", studentId: "a" }, 2, 4), system).student;
  assert.equal(apply(once, game({ id: "h9", studentId: "a" }, 2, 4), system).outcome, "ignored");
});

test("a game no tracked skill holds is still a result, not lost", () => {
  const h = homeworkLesson("h1", "a", day(1), [result("speak", 2, 3, day(2), { topic: "Weather words" })], [{ kind: "speak", topic: "Weather words", rounds: [] }]);
  const out = analyseLearner(student("a", []), [h], { now: day(3) });
  assert.equal(out.performance.firstTry.total, 3);
  assert.equal(out.performance.byLevel.application.total, 3);
});

test("uncertain, missing or conflicting evidence is kept and does not move a state", () => {
  const s = skill("ps", "Past simple", {
    evidence: [
      { at: day(1), source: "homework", lessonId: "h1", kind: "choose", right: 0, total: 5, reliability: "uncertain" },
      { at: day(2), source: "homework", lessonId: "h2", kind: "choose", right: 0, total: 5, reliability: "conflicting" },
    ],
  });
  assert.equal(assessSkill(s, day(3)).state, "insufficient_evidence");
  const ev = learnerEvidence(student("a", [s]));
  assert.equal(ev.length, 2, "both kept");
  assert.ok(ev.every((r) => !r.movesState));
  const out = analyseLearner(student("a", [s]), [], { now: day(3) });
  assert.equal(out.skills[0].attempts.length, 2);
  assert.ok(out.skills[0].attempts.every((x) => !x.counted));
  // An older record without the mark reads exactly as before.
  const old = skill("ps", "Past simple", { evidence: s.evidence.map(({ reliability, ...e }) => (void reliability, e)) });
  assert.equal(assessSkill(old, day(3)).state, "needs_practice");
});

test("historical participation comes from the lesson, not from the group as it is now", () => {
  // Recorded in the lesson: a and b. The saved group today holds a and c.
  const g = groupLesson("g1", ["a", "b"]);
  const lessons = [childLesson("g1-b", "b", "g1", { debrief: [{ promptId: "covered", text: "" }] })];
  const savedGroupNow = { id: "sg", studentIds: ["a", "c"] };
  void savedGroupNow; // never read: that is the point
  assert.deepEqual(participationOf("b", lessons, [g]).map((p) => p.how), ["no_record"]);
  assert.deepEqual(participationOf("c", [], [g]), []);
  // No record of taking part: the group's coverage is not "taught" to them, it is unsure.
  const out = analyseLearner(student("b", [skill("ps", "Past simple")]), lessons, { now: day(3), groupLessons: [g] });
  assert.equal(out.coverage.taught.length, 0);
  assert.ok(out.coverage.unsure.some((u) => u.point === "Past simple" && /no record/.test(u.why)));
  assert.equal(out.engagement.participation.no_record, 1);
  assert.equal(out.skills[0].state, "insufficient_evidence", "absent or quiet is never a weakness");
  // One who spoke has it as taught.
  const spoke = [childLesson("g1-a", "a", "g1", { transcript: [{ t: 0, text: "I went", speaker: "student" }] })];
  const outA = analyseLearner(student("a", []), spoke, { now: day(3), groupLessons: [g] });
  assert.ok(outA.coverage.taught.some((x) => x.point === "Past simple" && x.group));
});

// ---------------------------------------------------------------------------
// T05: outputs
// ---------------------------------------------------------------------------

test("completion is kept apart from performance; not doing it is never weakness", () => {
  const skills = [skill("ps", "Past simple")];
  const lessons = [
    homeworkLesson("h1", "a", day(1), [], [{ kind: "choose", topic: "Past simple", rounds: [] }]),
    homeworkLesson("h2", "a", day(12), [], [{ kind: "build", topic: "Past simple", rounds: [] }]),
  ];
  const out = analyseLearner(student("a", skills), lessons, { now: day(14) });
  assert.deepEqual(
    { sent: out.engagement.sent, finished: out.engagement.finished, open: out.engagement.open, missed: out.engagement.missed },
    { sent: 2, finished: 0, open: 1, missed: 1 },
  );
  assert.equal(MISSED_DAYS, 7);
  assert.equal(out.performance.firstTry.total, 0);
  assert.equal(out.performance.firstTry.line, "no marked rounds yet");
  assert.deepEqual(out.needs, []);
  assert.equal(out.skills[0].state, "insufficient_evidence");
  const brief = forBrief(out);
  assert.match(brief.engagement, /^ENGAGEMENT \(completion, not ability\): 0 of 2 sent finished, 1 still open, 1 not finished after 7 days/);
  assert.ok(brief.skills.every((l) => !/finished|missed/.test(l)), "skill lines carry no completion");
});

test("every conclusion is traceable to the evidence behind it", () => {
  const skills = [
    skill("ps", "Past simple", { status: "solid", lessonIds: ["l1"], evidence: [{ at: day(1), source: "lesson", lessonId: "l1", status: "solid", assessment: "observation" }] }),
    skill("irr", "Irregular past verbs", {
      status: "struggling",
      lessonIds: ["l1"],
      evidence: [
        { at: day(1), source: "lesson", lessonId: "l1", status: "struggling", assessment: "observation" },
        { at: day(3), source: "homework", lessonId: "h1", kind: "choose", right: 1, total: 4 },
        { at: day(6), source: "homework", lessonId: "h2", kind: "build", right: 0, total: 3 },
      ],
      mistakes: [
        { at: day(3), lessonId: "h1", kind: "choose", asked: "I ___ home", answered: "goed", correct: "went" },
        { at: day(6), lessonId: "h2", kind: "build", asked: "We went out", answered: "We goed out", correct: "went" },
      ],
    }),
    skill("old", "Plural nouns", { status: "improving", lessonIds: ["l0"] }), // from before evidence was kept
    skill("fix", "Articles", { status: "solid", evidence: [{ at: day(4), source: "tutor", lessonId: "", status: "solid", by: "tutor:t1", assessment: "observation" }] }),
  ];
  const out = analyseLearner(student("a", skills), [], { now: day(8), since: day(0) });
  const ids = new Set(out.evidence.map((r) => r.id));
  const conclusions = [...out.strengths, ...out.needs, ...out.developing, ...out.progress, ...out.mistakes];
  assert.ok(out.strengths.length && out.needs.length && out.developing.length && out.mistakes.length);
  for (const c of conclusions) {
    assert.ok(c.refs.length, `${c.topic}: has refs`);
    for (const r of c.refs) assert.ok(ids.has(r), `${c.topic}: ref ${r} resolves`);
  }
  for (const s of out.skills) for (const r of s.refs) assert.ok(ids.has(r));
  // Attempt history, newest first, with the denominator.
  const irr = out.skills.find((s) => s.id === "irr");
  assert.deepEqual(irr.attempts.map((x) => x.at), [day(6), day(3), day(1)]);
  assert.equal(irr.results.line, "1 of 7 marked rounds right, first try, over 2 activities");
  assert.deepEqual(out.mistakes[0].answered, "We goed out");
  // The planner and review slices carry the refs too, and no names.
  assert.ok(forPlanner(out).every((p) => Array.isArray(p.refs)));
  assert.ok(forReview(out).every((p) => p.refs.every((r) => ids.has(r))));
  assert.ok(!JSON.stringify(forPlanner(out)).includes("Learner a"));
});

test("the weekly note gets only what a family should see", () => {
  const skills = [
    skill("ps", "Past simple", {
      status: "struggling",
      note: "PRIVATE-GOAL-LINE",
      lessonIds: ["l1"],
      evidence: [{ at: day(1), source: "lesson", lessonId: "l1", status: "struggling", note: "TUTOR-REASON", assessment: "observation" }],
      mistakes: [{ at: day(2), lessonId: "h1", kind: "choose", asked: "q", answered: "WRONG-ANSWER", correct: "went" }],
      removed: [{ at: day(3), by: "tutor:t1", reason: "REMOVED-REASON" }],
    }),
    skill("nothing", "Articles"),
  ];
  const s = student("a", skills, { memoryLog: [{ id: "x", at: day(1), studentId: "a", source: "correction", write: "skill_correction", by: "tutor:t1", summary: "LOG-LINE" }], profile: { privateNotes: "PRIVATE-NOTES", parentWish: "PARENT-WISH" } });
  const g = groupLesson("g1", ["a", "other-child"]);
  const lessons = [
    homeworkLesson("h1", "a", day(1), [result("choose", 2, 3, day(2), { rounds: [{ asked: "q", answered: "WRONG-ANSWER", right: false }] })]),
    childLesson("g1-a", "a", "g1", { summary: { whatMatters: "SUMMARY" }, planCheck: g.planCheck }),
  ];
  const p = forWeeklyNote(s, lessons, { now: day(5), since: day(0) });
  const text = JSON.stringify(p) + describeForFamily(p);
  for (const secret of ["PRIVATE-GOAL-LINE", "TUTOR-REASON", "WRONG-ANSWER", "REMOVED-REASON", "LOG-LINE", "PRIVATE-NOTES", "PARENT-WISH", "SUMMARY", "other-child", "coverage:", "homework:"]) {
    assert.ok(!text.includes(secret), `the family slice leaks ${secret}`);
  }
  assert.deepEqual(p.progress, [{ topic: "Past simple", word: "still working on this" }], "nothing said where too little is known");
  assert.deepEqual(p.completion, { sent: 1, finished: 1 });
  assert.match(describeForFamily(p), /not about ability/);
});
