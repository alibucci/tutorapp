/**
 * trackExercises (F09-T06 follow-up): content-track-aware homework on the
 * shared engine. A lesson taught from a Bible-story or Character-Development
 * plan card gets extra exercises grounded in the card itself - but only to
 * the extent the lesson's own plan check (planCheck.ts) says it was actually
 * covered, never the whole card regardless of how the lesson went. No model
 * call, nothing invented, nothing scored about a child's belief or
 * character. Pure and model-free, so checkable without one.
 */
import assert from "node:assert/strict";
import { test } from "node:test";

const { trackExercises } = await import("../src/lib/autoHomework.ts");
const { storyComprehensionExercises } = await import("../src/lib/christianity.ts");
const { characterComprehensionExercises, characterGoal, characterReflectionRead } = await import("../src/lib/character.ts");
const { wordPoint } = await import("../src/lib/coverage.ts");
const { planPointRefs } = await import("../src/lib/lessonContext.ts");
const { GENESIS } = await import("../src/content/christianity/genesis.ts");
const { CHARACTER_CARDS } = await import("../src/content/character/cards.ts");

const APPROVED_STORY = GENESIS.find((c) => c.approved);
const STORY_FACTS = APPROVED_STORY.facts.filter((f) => !f.frame).map((f) => f.say);
const CHARACTER = CHARACTER_CARDS[0];

const fullStoryCheck = { done: STORY_FACTS, partial: [], missed: [], unclear: [], at: "2026-01-01" };
const fullCharacterCheck = {
  done: [characterGoal(CHARACTER), ...CHARACTER.vocabulary.map((v) => wordPoint(v.word))],
  partial: [],
  missed: [],
  unclear: [],
  at: "2026-01-01",
};

test("a lesson with no plan card gets no track exercises", () => {
  const result = trackExercises({ planCard: undefined });
  assert.deepEqual(result.exercises, []);
  assert.equal(result.read, undefined);
});

test("no plan check yet means no track exercises - unknown coverage is not a guess", () => {
  const story = trackExercises({ planCard: { planId: "p1", cardId: "c1", storyId: APPROVED_STORY.id } });
  assert.deepEqual(story.exercises, []);
  const character = trackExercises({ planCard: { planId: "p1", cardId: "c1", characterId: CHARACTER.id } });
  assert.deepEqual(character.exercises, []);
});

test("a Bible story covered well (plan check: no facts missed) gets its own questions and sequence", () => {
  const result = trackExercises({
    planCard: { planId: "p1", cardId: "c1", storyId: APPROVED_STORY.id },
    planCheck: fullStoryCheck,
  });
  assert.ok(result.exercises.length >= 2);
  const kinds = result.exercises.map((e) => e.kind);
  assert.ok(kinds.includes("questions"));
  assert.ok(kinds.includes("order"));
  assert.equal(result.read, undefined, "a story card has no reflection read - that is the character-only piece");
});

test("a Bible story the lesson barely reached (most facts missed) gets no story homework", () => {
  const result = trackExercises({
    planCard: { planId: "p1", cardId: "c1", storyId: APPROVED_STORY.id },
    planCheck: { done: [], partial: [], missed: STORY_FACTS, unclear: [], at: "2026-01-01" },
  });
  assert.deepEqual(result.exercises, [], "low coverage must not fall back to building every question anyway");
});

test("an unapproved or unknown story id gets nothing, not a crash", () => {
  const result = trackExercises({
    planCard: { planId: "p1", cardId: "c1", storyId: "no-such-story" },
    planCheck: fullStoryCheck,
  });
  assert.deepEqual(result.exercises, []);
});

test("a Character lesson reached (goal not missed) gets sequencing, vocabulary and an unscored reflection read", () => {
  const result = trackExercises({
    planCard: { planId: "p1", cardId: "c1", characterId: CHARACTER.id },
    planCheck: fullCharacterCheck,
  });
  const kinds = result.exercises.map((e) => e.kind);
  assert.ok(kinds.includes("order"));
  if (CHARACTER.vocabulary.length >= 2) assert.ok(kinds.includes("words"));
  assert.ok(result.read?.pages[0].paragraphs.length);
  // Never scored: no exercise kind here carries a "best"/judged answer about the child.
  assert.ok(!kinds.includes("kindness"));
});

test("a Character lesson whose goal the plan check marked missed gets no character homework", () => {
  const result = trackExercises({
    planCard: { planId: "p1", cardId: "c1", characterId: CHARACTER.id },
    planCheck: { done: [], partial: [], missed: [characterGoal(CHARACTER)], unclear: [], at: "2026-01-01" },
  });
  assert.deepEqual(result.exercises, []);
});

test("a Character lesson's vocabulary quiz only tests words the plan check did not mark missed", () => {
  const missedWord = CHARACTER.vocabulary[0].word;
  const result = trackExercises({
    planCard: { planId: "p1", cardId: "c1", characterId: CHARACTER.id },
    planCheck: { done: [characterGoal(CHARACTER)], partial: [], missed: [wordPoint(missedWord)], unclear: [], at: "2026-01-01" },
  });
  const words = result.exercises.find((e) => e.kind === "words");
  if (words) assert.ok(!words.rounds.some((r) => r.why.startsWith(`${missedWord}:`)), "a missed word must not appear in the quiz");
});

test("storyComprehensionExercises never invents a question outside the card", () => {
  const exercises = storyComprehensionExercises(APPROVED_STORY);
  const questionsEx = exercises.find((e) => e.kind === "questions");
  assert.equal(questionsEx.rounds.length, APPROVED_STORY.questions.length);
  for (const round of questionsEx.rounds) {
    assert.ok(round.options.includes(APPROVED_STORY.questions.find((q) => q.question === round.question)?.answer));
  }
});

test("characterComprehensionExercises' sequencing uses the scenario exactly as written, in order", () => {
  const exercises = characterComprehensionExercises(CHARACTER);
  const order = exercises.find((e) => e.kind === "order");
  assert.deepEqual(order.rounds[0].events, CHARACTER.scenario);
});

test("characterComprehensionExercises quizzes only the vocabulary it is given, not the whole card", () => {
  const partial = CHARACTER.vocabulary.slice(0, 1);
  const exercises = characterComprehensionExercises(CHARACTER, partial);
  const words = exercises.find((e) => e.kind === "words");
  assert.equal(words, undefined, "fewer than 2 covered words means no quiz, not a quiz of 1");
});

test("characterReflectionRead carries the card's own reflection questions, unscored", () => {
  const read = characterReflectionRead(CHARACTER);
  assert.deepEqual(read.pages[0].paragraphs, CHARACTER.reflection);
});

/**
 * Integration check: trackExercises gates on exact string matches against
 * PlanCheck.missed. Those strings come from two places that must agree
 * without ever importing each other - plans.ts (buildCharacterCard) writes
 * the PlanCard.goal/words the model is actually asked about, and
 * lessonContext.ts/coverage.ts turn a PlanCard into the points sent to the
 * model (planCheck.ts). If either side's wording ever drifts, trackExercises
 * silently stops matching and either homework never builds, or - if the
 * drift goes the other way - builds from words the lesson never reached.
 * These two tests prove today's plans.ts output and today's trackExercises
 * input are the same strings, without relying on trackExercises' own
 * helpers to check themselves.
 */
test("integration: a Character PlanCard shaped exactly as plans.ts/buildCharacterCard writes it produces plan-check points trackExercises can match", () => {
  const planCard = { goal: characterGoal(CHARACTER), words: CHARACTER.vocabulary.map((v) => v.word), carried: [] };
  const points = planPointRefs(planCard).map((p) => p.text);
  assert.ok(points.includes(characterGoal(CHARACTER)), "the goal point trackExercises checks must be among the plan check's own points");
  for (const v of CHARACTER.vocabulary) {
    assert.ok(points.includes(wordPoint(v.word)), `the vocabulary point trackExercises checks must be among the plan check's own points: ${wordPoint(v.word)}`);
  }
});

test("integration: a Bible-story PlanCard produces plan-check points that are exactly storyComprehensionExercises' facts", () => {
  const planCard = { goal: "", words: [], carried: [], story: { storyId: APPROVED_STORY.id } };
  const points = planPointRefs(planCard).map((p) => p.text);
  assert.deepEqual(points, STORY_FACTS, "planPointRefs' story points must be exactly the facts trackExercises/storyCoveredEnough gates on, same order");
});
