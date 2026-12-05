/**
 * parentMessageSystem (F09-T06 follow-up, H098): the parent message pipeline
 * had the same gap PR #10's review found in the lesson summary - nothing in
 * it knew a lesson was a Character Development lesson, so it could judge the
 * child's character in a message a parent actually reads. No model call
 * here: parentMessageSystem is the pure choice of system prompt, split out
 * so this is checkable without one, the same pattern as summarySystem.
 */
import assert from "node:assert/strict";
import { test } from "node:test";

const { parentMessageSystem } = await import("../src/lib/parentMessage.ts");

test("a Character Development lesson's parent-message prompt forbids trait judgements", () => {
  const prompt = parentMessageSystem({ planCard: { planId: "p1", cardId: "c1", characterId: "empathy-new-kid" } }, false);
  assert.ok(prompt.toLowerCase().includes("judgement of the child's character"));
});

test("an ordinary lesson's parent-message prompt carries no character guard", () => {
  const prompt = parentMessageSystem({}, false);
  assert.doesNotMatch(prompt, /character development card/i);
});

test("the quote-rules addition still applies after the character guard", () => {
  const withQuotes = parentMessageSystem({ planCard: { planId: "p1", cardId: "c1", characterId: "empathy-new-kid" } }, true);
  const withoutQuotes = parentMessageSystem({ planCard: { planId: "p1", cardId: "c1", characterId: "empathy-new-kid" } }, false);
  assert.ok(withQuotes.includes(withoutQuotes));
  assert.notEqual(withQuotes, withoutQuotes);
});
