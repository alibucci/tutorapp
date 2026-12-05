/**
 * trackExercises (F09-T06 follow-up): content-track-aware homework on the
 * shared engine. A lesson taught from a Bible-story or Character-Development
 * plan card gets extra exercises grounded in the card itself - no model
 * call, nothing invented, nothing scored about a child's belief or
 * character. Pure and model-free, so checkable without one.
 */
import assert from "node:assert/strict";
import { test } from "node:test";

const { trackExercises } = await import("../src/lib/autoHomework.ts");
const { storyComprehensionExercises } = await import("../src/lib/christianity.ts");
const { characterComprehensionExercises, characterReflectionRead } = await import("../src/lib/character.ts");
const { GENESIS } = await import("../src/content/christianity/genesis.ts");
const { CHARACTER_CARDS } = await import("../src/content/character/cards.ts");

const APPROVED_STORY = GENESIS.find((c) => c.approved);
const CHARACTER = CHARACTER_CARDS[0];

test("a lesson with no plan card gets no track exercises", () => {
  const result = trackExercises({ planCard: undefined });
  assert.deepEqual(result.exercises, []);
  assert.equal(result.read, undefined);
});

test("a Bible-story plan card gets the story's own questions and sequence", () => {
  const result = trackExercises({ planCard: { planId: "p1", cardId: "c1", storyId: APPROVED_STORY.id } });
  assert.ok(result.exercises.length >= 2);
  const kinds = result.exercises.map((e) => e.kind);
  assert.ok(kinds.includes("questions"));
  assert.ok(kinds.includes("order"));
  assert.equal(result.read, undefined, "a story card has no reflection read - that is the character-only piece");
});

test("an unapproved or unknown story id gets nothing, not a crash", () => {
  const result = trackExercises({ planCard: { planId: "p1", cardId: "c1", storyId: "no-such-story" } });
  assert.deepEqual(result.exercises, []);
});

test("a Character plan card gets sequencing, vocabulary and an unscored reflection read", () => {
  const result = trackExercises({ planCard: { planId: "p1", cardId: "c1", characterId: CHARACTER.id } });
  const kinds = result.exercises.map((e) => e.kind);
  assert.ok(kinds.includes("order"));
  if (CHARACTER.vocabulary.length >= 2) assert.ok(kinds.includes("words"));
  assert.ok(result.read?.pages[0].paragraphs.length);
  // Never scored: no exercise kind here carries a "best"/judged answer about the child.
  assert.ok(!kinds.includes("kindness"));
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

test("characterReflectionRead carries the card's own reflection questions, unscored", () => {
  const read = characterReflectionRead(CHARACTER);
  assert.deepEqual(read.pages[0].paragraphs, CHARACTER.reflection);
});
