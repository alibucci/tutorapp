/**
 * summarySystem (F09-T06 follow-up): a Character Development lesson's
 * summary must never judge the child's character, only their English - the
 * gap PR #10's review found (nothing in the summary pipeline knew a lesson
 * was a character lesson). No model call here: summarySystem is the pure
 * choice of system prompt, split out so this is checkable without one.
 */
import assert from "node:assert/strict";
import { test } from "node:test";

const { summarySystem } = await import("../src/lib/summarize.ts");

test("a Character Development lesson's summary prompt forbids trait judgements", () => {
  const prompt = summarySystem({ kind: "regular", capture: "tutor", planCard: { planId: "p1", cardId: "c1", characterId: "empathy-new-kid" } });
  assert.ok(prompt.toLowerCase().includes("judgement of the child's character"));
});

test("an ordinary lesson's summary prompt carries no character guard", () => {
  const prompt = summarySystem({ kind: "regular", capture: "tutor" });
  assert.doesNotMatch(prompt, /character development card/i);
});

test("the usual kind/capture choice is unaffected by the character check", () => {
  assert.notEqual(summarySystem({ kind: "intro", capture: "tutor" }), summarySystem({ kind: "regular", capture: "tutor" }));
  assert.notEqual(summarySystem({ kind: "regular", capture: "both" }), summarySystem({ kind: "regular", capture: "tutor" }));
});

test("a Bible-story lesson (storyId, no characterId) gets no character guard", () => {
  const prompt = summarySystem({ kind: "regular", capture: "tutor", planCard: { planId: "p1", cardId: "c1", storyId: "genesis-1" } });
  assert.doesNotMatch(prompt, /character development card/i);
});
