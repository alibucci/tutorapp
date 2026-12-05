/**
 * skillsSystem (F09-T06 follow-up, H098): skill proposals had the same gap
 * PR #10's review found in the lesson summary - nothing in them knew a
 * lesson was a Character Development lesson, so a proposed skill like
 * "Empathy" or "Honesty" could reach the student's tracked list. No model
 * call here: skillsSystem is the pure choice of system prompt, split out so
 * this is checkable without one, the same pattern as summarySystem.
 */
import assert from "node:assert/strict";
import { test } from "node:test";

const { skillsSystem } = await import("../src/lib/skills.ts");

test("a Character Development lesson's skill-proposal prompt forbids trait judgements", () => {
  const prompt = skillsSystem({ planCard: { planId: "p1", cardId: "c1", characterId: "empathy-new-kid" } });
  assert.ok(prompt.toLowerCase().includes("judgement of the child's character"));
});

test("an ordinary lesson's skill-proposal prompt carries no character guard", () => {
  const prompt = skillsSystem({});
  assert.doesNotMatch(prompt, /character development card/i);
});

test("a Bible-story lesson (storyId, no characterId) gets no character guard", () => {
  const prompt = skillsSystem({ planCard: { planId: "p1", cardId: "c1", storyId: "genesis-1" } });
  assert.doesNotMatch(prompt, /character development card/i);
});
