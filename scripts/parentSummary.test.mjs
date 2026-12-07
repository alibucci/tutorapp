/**
 * The parent summary (F16-T02): F02 states, D35 coverage counts, and child
 * isolation. Fictional learners only.
 * Run with `node --import ./scripts/ts-resolve.mjs --test scripts/parentSummary.test.mjs`.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { GENESIS } from "../src/content/christianity/genesis.ts";
import {
  NOT_ENOUGH_COVERAGE,
  NOT_ENOUGH_LEARNING,
  parentSummary,
} from "../src/lib/parentSummary.ts";
import { findStudentByKey } from "../src/lib/store.ts";

const T0 = Date.UTC(2026, 10, 1, 10);
const day = (n) => new Date(T0 + n * 86_400_000).toISOString();
const NOW = day(20);

const skill = (id, topic, over = {}) => ({
  id,
  topic,
  status: "improving",
  note: "",
  firstSeen: day(0),
  lastSeen: day(1),
  lessonIds: ["l1"],
  ...over,
});
const observation = (status, over = {}) => ({
  at: day(1),
  source: "lesson",
  lessonId: "l1",
  status,
  assessment: "observation",
  progression: "taught",
  ...over,
});
const game = (over = {}) => ({
  at: day(2),
  source: "homework",
  lessonId: "l1",
  right: 1,
  total: 2,
  kind: "choose",
  ...over,
});
const student = (id, skills = [], over = {}) => ({
  id,
  tutorId: "t1",
  name: `Child ${id}`,
  createdAt: day(0),
  studentKey: `s-${id}`,
  parentKey: `p-${id}`,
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
  createdAt: day(2),
  startedAt: day(2),
  endedAt: day(2),
  transcript: [],
  debrief: [],
  ...over,
});
const story = GENESIS.find((s) => s.id === "day-1-light");
const storyFacts = story.facts.filter((f) => !f.frame).map((f) => f.say);
const storyLesson = (id, studentId, over = {}) =>
  lesson(id, studentId, {
    planCard: { planId: "plan", cardId: "story-card", storyId: story.id },
    planCheck: {
      done: [storyFacts[0], storyFacts[1]],
      partial: [storyFacts[2]],
      missed: [storyFacts[3]],
      unclear: [],
      at: day(2),
    },
    ...over,
  });
const characterLesson = (id, studentId, over = {}) =>
  lesson(id, studentId, {
    planCard: { planId: "plan", cardId: "character-card", characterId: "empathy-new-kid" },
    planCheck: { done: ['Use: share, listen'], partial: [], missed: [], unclear: [], at: day(2) },
    ...over,
  });

// ---------------------------------------------------------------------------
// F02 states, in the family's existing words
// ---------------------------------------------------------------------------

test("strengths and needs practice are the F02 states the tutor's records hold", () => {
  const summary = parentSummary(
    student("a", [
      skill("s1", "Past tense", { status: "solid", evidence: [observation("solid")] }),
      skill("s2", "Animals", { status: "improving", evidence: [observation("improving")] }),
      skill("s3", "Colours", { status: "struggling", evidence: [observation("struggling")] }),
      skill("s4", "Numbers", { status: "improving", lessonIds: [], evidence: [game()] }),
    ]),
    [],
    [],
    NOW,
  );
  const groups = (list) => list.map((s) => [s.topic, s.state, s.word]);
  assert.deepEqual(groups(summary.learning.strengths), [["Past tense", "demonstrated_strength", "doing this confidently"]]);
  assert.deepEqual(groups(summary.learning.developing), [["Animals", "developing", "getting there"]]);
  assert.deepEqual(groups(summary.learning.needsPractice), [["Colours", "needs_practice", "still working on this"]]);
  assert.deepEqual(groups(summary.learning.started), [["Numbers", "introduced", "just started"]]);
  assert.equal(summary.learning.thin, false);
});

test("work done with help is developing, never a strength", () => {
  const summary = parentSummary(
    student("a", [skill("s1", "Shapes", { status: "solid", evidence: [observation("solid", { assistance: "assisted" })] })]),
    [],
    [],
    NOW,
  );
  assert.deepEqual(summary.learning.strengths, []);
  assert.deepEqual(summary.learning.developing.map((s) => s.topic), ["Shapes"]);
});

test("too little evidence is 'not enough yet', never a weakness", () => {
  const summary = parentSummary(student("a", [skill("s1", "A topic", { lessonIds: [], evidence: [] })]), [], [], NOW);
  assert.equal(summary.learning.thin, true);
  assert.match(NOT_ENOUGH_LEARNING, /not enough/i);
  assert.match(NOT_ENOUGH_COVERAGE, /not enough/i);
  assert.doesNotMatch(NOT_ENOUGH_LEARNING, /weak|fail|behind|struggl|poor|below/i);
  assert.doesNotMatch(NOT_ENOUGH_COVERAGE, /weak|fail|behind|struggl|poor|below/i);
  assert.equal(summary.evidence.lessonsHeld, 0);
  assert.ok(summary.evidence.limits.some((l) => /never counted as a wrong answer/.test(l)));
});

// ---------------------------------------------------------------------------
// D35 coverage counts
// ---------------------------------------------------------------------------

test("a partly covered story counts the facts the check confirmed, never the missed ones", () => {
  const summary = parentSummary(student("a"), [storyLesson("l1", "a")], [], NOW);
  assert.deepEqual(summary.coverage.stories, [{ title: "Day 1: Light", items: 3 }]);
  assert.equal(summary.coverage.storyItems, 3);
  assert.equal(summary.coverage.confirmed, true);
  const text = JSON.stringify(summary.coverage);
  assert.ok(!text.includes(storyFacts[3]), "a missed fact is not counted as covered");
  assert.doesNotMatch(text, /%|score|percent/i);
});

test("a story with no tutor check is left for confirmation, not counted", () => {
  const unchecked = lesson("l1", "a", { planCard: { planId: "plan", cardId: "c", storyId: story.id } });
  const summary = parentSummary(student("a"), [unchecked], [], NOW);
  assert.deepEqual(summary.coverage.stories, []);
  assert.equal(summary.coverage.confirmed, false);
  assert.match(NOT_ENOUGH_COVERAGE, /not enough/i);
});

test("character topics are counted by title, with no virtue or faith rating", () => {
  const summary = parentSummary(student("a"), [characterLesson("l1", "a")], [], NOW);
  assert.deepEqual(summary.coverage.topics, ["The New Student"]);
  const text = JSON.stringify(summary.coverage);
  assert.doesNotMatch(text, /empathy|honest|virtue|moral|faith|believe|christian|rating/i);
});

test("coverage stays apart from English attainment: nothing taught is counted as a skill", () => {
  const summary = parentSummary(student("a"), [storyLesson("l1", "a")], [], NOW);
  assert.equal(summary.coverage.confirmed, true);
  assert.equal(summary.learning.thin, true);
  assert.equal(summary.learning.said.length, 0);
  assert.ok(!JSON.stringify(summary.learning).includes(story.title));
});

// ---------------------------------------------------------------------------
// Child isolation
// ---------------------------------------------------------------------------

test("a sibling's lessons, notes and coverage cannot reach this child's summary", () => {
  const a = student("a", [skill("p-a", "Past tense", { status: "solid", evidence: [observation("solid")] })]);
  const b = student("b", [skill("p-b", "B only topic", { status: "struggling", evidence: [observation("struggling")] })]);
  const aLesson = lesson("la", "a", { parentMessage: { copiedAt: day(3), line: "A note" } });
  const bStory = storyLesson("lb", "b", { parentMessage: { copiedAt: day(3), line: "B note" } });
  const bGroup = lesson("lg", "b", { kind: "group", groupStudentIds: ["b"], planCard: storyLesson("x", "b").planCard, planCheck: storyLesson("x", "b").planCheck });

  // Even handed both children's records, A's summary is only A's.
  const aSummary = parentSummary(a, [aLesson, bStory], [bGroup], NOW);
  assert.deepEqual(aSummary.learning.said.map((s) => s.topic), ["Past tense"]);
  assert.equal(aSummary.evidence.lessonsHeld, 1);
  assert.equal(aSummary.evidence.notesSent, 1);
  assert.equal(aSummary.coverage.confirmed, false);
  assert.ok(!JSON.stringify(aSummary).includes("B only topic"));
  assert.ok(!JSON.stringify(aSummary).includes("Day 1: Light"));

  // And B's summary is only B's.
  const bSummary = parentSummary(b, [aLesson, bStory], [bGroup], NOW);
  assert.deepEqual(bSummary.learning.said.map((s) => s.topic), ["B only topic"]);
  // B's own story lesson and the group lesson B was in: both held for B.
  assert.equal(bSummary.evidence.lessonsHeld, 2);
  assert.equal(bSummary.coverage.stories[0].title, "Day 1: Light");
  assert.ok(!JSON.stringify(bSummary).includes("Past tense"));
});

test("a parent link picks one child, never the sibling's", () => {
  const a = { id: "a", studentKey: "s-a", parentKey: "p-a" };
  const b = { id: "b", studentKey: "s-b", parentKey: "p-b" };
  assert.equal(findStudentByKey([a, b], "parentKey", "p-a").id, "a");
  assert.equal(findStudentByKey([a, b], "parentKey", "p-b").id, "b");
  assert.equal(findStudentByKey([a, b], "parentKey", "p-c"), null);
  // A child key is not a parent key, and the other way round.
  assert.equal(findStudentByKey([a, b], "parentKey", "s-a"), null);
  assert.equal(findStudentByKey([a, b], "studentKey", "p-a"), null);
  // An archived child's link stops working.
  assert.equal(findStudentByKey([{ ...a, archivedAt: day(3) }, b], "parentKey", "p-a"), null);
});

test("parent-facing text carries no score, percentage, rank or faith rating", () => {
  const summary = parentSummary(
    student("a", [
      skill("s1", "Past tense", { status: "solid", evidence: [observation("solid")] }),
      skill("s2", "Colours", { status: "struggling", evidence: [observation("struggling")] }),
    ]),
    [storyLesson("l1", "a"), characterLesson("l2", "a")],
    [],
    NOW,
  );
  const text = JSON.stringify(summary);
  assert.doesNotMatch(text, /%|percentage|percent|score|rank|grading|grade|weak|failing|failure|behind|struggling/i);
  assert.doesNotMatch(text, /faith|believe|christian|virtue|moral|good child/i);
});
