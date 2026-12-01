/**
 * Group intelligence (F01-T09): one child's mistakes never reach another
 * child's record, what nobody was labelled as saying stays with the group,
 * membership changes keep everyone's history, and the planner's group
 * context keeps the children apart. Fictional children only. Run with
 * `npm test`.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  describeGroupContext,
  groupHistory,
  groupPlannerContext,
  memberAt,
  membershipAfter,
  membershipOf,
  membershipWithout,
  tookPart,
} from "../src/lib/groupContext.ts";
import { debriefForChild, linesForChild } from "../src/lib/groupLesson.ts";
import { learnerFacts, plannerLearner } from "../src/lib/learnerContext.ts";
import * as rules from "../src/lib/memory.ts";
import { applyMemoryWrite, tutorActor } from "../src/lib/memoryPolicy.ts";
import { childMemory } from "../src/lib/planMemory.ts";
import { fromSignals } from "../src/lib/suggestions.ts";

const T0 = "2026-11-01T10:00:00.000Z";
const day = (n) => new Date(Date.parse(T0) + n * 86_400_000).toISOString();
const accepted = tutorActor({ id: "t1", role: "tutor" }, "accepted");

const child = (id, name, over = {}) => ({ id, tutorId: "t1", name, createdAt: T0, studentKey: `k-${id}`, parentKey: `p-${id}`, skills: [], ...over });
const A = "kid-a";
const B = "kid-b";
const C = "kid-c";

/** A group lesson's transcript, as the tutor labelled it. */
const transcript = [
  { t: 0, text: "Tell me what you did yesterday.", who: "tutor" },
  { t: 1, text: "I goed to the zoo.", who: A },
  { t: 2, text: "Went - I went to the zoo. Your turn now.", who: "tutor" },
  { t: 3, text: "I swam in the pool.", who: B },
  { t: 4, text: "Lovely.", who: "tutor" },
  { t: 5, text: "I buyed a kite.", who: "unknown" },
  { t: 6, text: "Bought, not buyed. What did you see?", who: "tutor" },
  { t: 7, text: "A big lion.", who: B },
];
const textOf = (lines) => lines.map((l) => l.text).join(" | ");

// ---------------------------------------------------------------------------
// Attribution: one child's lines, nobody else's
// ---------------------------------------------------------------------------

test("a child's lesson holds their own lines and the tutor's answers to them, never another child's mistake", () => {
  const a = textOf(linesForChild(transcript, A));
  const b = textOf(linesForChild(transcript, B));
  assert.match(a, /I goed to the zoo/);
  assert.match(a, /Went - I went to the zoo/);
  // A's mistake and the correction of it stay out of B's lesson.
  assert.ok(!b.includes("goed"), b);
  assert.ok(!b.includes("Went - I went"), b);
  assert.match(b, /I swam in the pool/);
  assert.match(b, /A big lion/);
});

test("lines nobody was labelled as saying stay with the group, and so does the tutor's answer to them", () => {
  for (const id of [A, B]) {
    const mine = textOf(linesForChild(transcript, id));
    assert.ok(!mine.includes("buyed"), mine);
    assert.ok(!mine.includes("Bought, not buyed"), mine);
  }
});

test("a child with no lines gets an empty transcript, not the group's", () => {
  assert.deepEqual(linesForChild(transcript, C), []);
});

test("each child's debrief is their own answers only", () => {
  const lesson = {
    debrief: [
      { promptId: `h:${A}`, text: "past tense: goed, buyed" },
      { promptId: `h:${B}`, text: "nothing hard today" },
    ],
  };
  const b = debriefForChild(lesson, B);
  assert.ok(!JSON.stringify(b).includes("goed"));
  assert.equal(b.find((d) => d.promptId === "struggled").text, "nothing hard today");
});

test("a group's shared lesson never changes a child's skills; nor does another child's lesson", () => {
  const change = { topic: "Irregular past tense", to: "struggling", note: "went, bought", reason: "said goed" };
  const b = child(B, "Lio Testov");
  const group = applyMemoryWrite(b, { kind: "lesson_changes", lessonId: "g1", changes: [change], lesson: { studentId: B, kind: "group" } }, accepted);
  assert.equal(group.outcome, "refused");
  const other = applyMemoryWrite(b, { kind: "lesson_changes", lessonId: "la", changes: [change], lesson: { studentId: A } }, accepted);
  assert.equal(other.outcome, "refused");
  // A's own split lesson does reach A.
  const own = applyMemoryWrite(child(A, "Mira Testova"), { kind: "lesson_changes", lessonId: "la", changes: [change], lesson: { studentId: A } }, accepted);
  assert.equal(own.outcome, "applied");
  assert.equal(own.patch.skills[0].topic, "Irregular past tense");
});

test("a homework result on a group lesson, or someone else's, is refused", () => {
  const practice = { at: day(1), source: "homework", right: 1, total: 4, kind: "choose", mistakes: [] };
  const write = (lesson) => ({ kind: "practice_result", lesson, skillIds: [], topic: "Past tense", practice });
  const sys = { kind: "system", what: "homework" };
  assert.equal(applyMemoryWrite(child(B, "Lio"), write({ id: "g1", studentId: B, kind: "group" }), sys).outcome, "refused");
  assert.equal(applyMemoryWrite(child(B, "Lio"), write({ id: "ha", studentId: A }), sys).outcome, "refused");
});

test("what a group's shared lesson heard about someone becomes nobody's suggestion", () => {
  const signals = [{ kind: "interest", value: "kites", said_by: "learner", evidence: "I buyed a kite" }];
  assert.deepEqual(fromSignals({ id: "g1", kind: "group", createdAt: day(1) }, signals), []);
});

// ---------------------------------------------------------------------------
// Membership
// ---------------------------------------------------------------------------

const group = { id: "grp-1", tutorId: "t1", name: "Tuesday", studentIds: [A, B], createdAt: T0 };

test("an older group without a history reads its members as there from the start", () => {
  assert.deepEqual(membershipOf(group), [
    { studentId: A, from: T0 },
    { studentId: B, from: T0 },
  ]);
});

test("a child who leaves is closed, not dropped; a child who joins starts from that day", () => {
  const membership = membershipAfter(group, [A, C], day(10));
  assert.deepEqual(membership, [
    { studentId: A, from: T0 },
    { studentId: B, from: T0, to: day(10) },
    { studentId: C, from: day(10) },
  ]);
  const g = { ...group, studentIds: [A, C], membership };
  assert.equal(memberAt(g, B, day(5)), true);
  assert.equal(memberAt(g, B, day(11)), false);
  assert.equal(memberAt(g, C, day(5)), false);
  assert.equal(memberAt(g, C, day(11)), true);
  // Coming back later is a new stretch; the old one stays.
  const back = membershipAfter(g, [A, B, C], day(20));
  assert.equal(back.filter((m) => m.studentId === B).length, 2);
  // Deleted for good: gone from the history too.
  assert.ok(!membershipWithout(g, B).some((m) => m.studentId === B));
});

test("who took part is the lesson's own list: a joiner was not at earlier lessons, a leaver still was", () => {
  const before = { id: "g1", kind: "group", studentGroupId: group.id, groupStudentIds: [A, B], createdAt: day(3), title: "Zoo", planCheck: { done: ["Past simple: went, saw"], partial: [], missed: [], at: day(3) } };
  const after = { id: "g2", kind: "group", studentGroupId: group.id, groupStudentIds: [A, C], createdAt: day(12), title: "Kites" };
  assert.equal(tookPart(before, C), false);
  assert.equal(tookPart(before, B), true);
  assert.equal(tookPart(after, B), false);
  const history = groupHistory(group, [after, before, { ...before, id: "other", studentGroupId: "grp-2" }], [
    { groupId: "g1", summary: { covered: ["Zoo animals"] } },
    { groupId: "g2", summary: { covered: ["Kites and wind"] } },
  ]);
  assert.deepEqual(history.map((h) => h.lessonId), ["g1", "g2"]);
  assert.equal(history[0].children, 2);
  assert.deepEqual(history[0].covered, ["Past simple: went, saw", "Zoo animals"]);
  // Topics only: no child's id or words in the group's history.
  for (const id of [A, B, C]) assert.ok(!JSON.stringify(history).includes(id));
});

test("membership change never touches a child's record: the leaver keeps their evidence, the joiner gets none", () => {
  const evidence = [{ at: day(3), source: "lesson", lessonId: "la1", status: "struggling" }];
  const leaver = child(B, "Lio Testov", { skills: [{ id: "x", topic: "Past simple", status: "struggling", note: "", firstSeen: day(3), lastSeen: day(3), lessonIds: ["la1"], evidence }] });
  const joiner = child(C, "Ada Testova");
  const before = JSON.stringify([leaver, joiner]);
  membershipAfter(group, [A, C], day(10));
  assert.equal(JSON.stringify([leaver, joiner]), before);
  // The joiner's context for the planner is their own record: empty.
  const m = childMemory(joiner.skills, { now: day(11) }, rules);
  assert.deepEqual(m, { weak: [], along: [], solid: [] });
});

// ---------------------------------------------------------------------------
// The planner's group context
// ---------------------------------------------------------------------------

test("the group context gives shared objectives and each child's own needs, apart and without names", () => {
  const struggling = {
    id: "pt",
    topic: "Irregular past tense",
    status: "struggling",
    note: "",
    firstSeen: day(1),
    lastSeen: day(1),
    lessonIds: ["la1"],
    evidence: [{ at: day(2), source: "homework", lessonId: "ha1", right: 1, total: 4 }],
    mistakes: [
      { at: day(2), lessonId: "ha1", asked: "Yesterday I ___ to the zoo.", answered: "goed", correct: "went" },
      { at: day(3), lessonId: "ha2", asked: "We ___ to the park.", answered: "goed", correct: "went" },
    ],
  };
  const a = child(A, "Mira Testova", { profile: { age: 8, level: "beginner", interests: "lions" }, skills: [struggling] });
  const b = child(B, "Lio Testov", { profile: { age: 10, level: "intermediate", interests: "swimming" } });
  const hide = [a.name, b.name];
  const learners = [a, b].map((s) => plannerLearner(learnerFacts(s.profile), childMemory(s.skills, { now: day(5), hide }, rules)));
  const ctx = groupPlannerContext({ objectives: "Tell a story in the past together" }, learners, [
    { lessonId: "g1", at: day(1), title: "Zoo", children: 2, covered: ["Zoo animals"] },
  ]);
  assert.equal(ctx.children.length, 2);
  assert.equal(ctx.objectives, "Tell a story in the past together");
  assert.deepEqual(ctx.covered, ["Zoo animals"]);

  const text = describeGroupContext(ctx);
  assert.match(text, /Tell a story in the past together/);
  assert.match(text, /never merge the children into one learner/);
  // A's weak point sits under Child A, and nowhere under Child B.
  const [, partA, partB] = text.split(/\n(?=Child [AB]:)/);
  assert.match(partA, /^Child A: age 8, level Beginner/);
  assert.match(partA, /Irregular past tense/);
  assert.match(partA, /"goed" instead of "went"/);
  assert.match(partB, /^Child B: age 10, level Intermediate/);
  assert.ok(!partB.includes("past tense"), partB);
  assert.ok(!partB.includes("goed"), partB);
  // No names, and no "weakest level" composite.
  for (const n of ["Mira", "Testova", "Lio", "Testov"]) assert.ok(!text.includes(n), n);
  assert.ok(!/weakest/i.test(text));
});

test("a group without objectives says so rather than inventing any", () => {
  const ctx = groupPlannerContext({}, [plannerLearner(learnerFacts(undefined)), plannerLearner(learnerFacts(undefined))]);
  assert.equal(ctx.objectives, undefined);
  assert.match(describeGroupContext(ctx), /No shared objectives written/);
});
