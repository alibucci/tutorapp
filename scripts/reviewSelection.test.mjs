/**
 * Smart Review selection (F12-T02, slice 2): how each skill is asked for -
 * recognition, recall or application - from what the evidence says was
 * shown, and no retention taken on trust: help, contested evidence and old
 * evidence never send a skill to "use it somewhere new". Fictional data only.
 * Run with `npm test`.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { pickForReview, reviewPlan } from "../src/lib/memory.ts";
import { reviewRequest } from "../src/lib/review.ts";

const T0 = Date.UTC(2026, 10, 1, 10);
const day = (n) => new Date(T0 + n * 86_400_000).toISOString();
const seen = (n, status, over = {}) => ({ at: day(n), source: "lesson", lessonId: `l${n}`, status, assessment: "observation", ...over });
const game = (n, kind, right, total) => ({ at: day(n), source: "homework", lessonId: `h${n}`, kind, right, total });
const skill = (id, over = {}) => ({ id, topic: `Topic ${id}`, status: "improving", note: "", firstSeen: day(0), lastSeen: day(0), lessonIds: ["l0"], ...over });

test("a strength the evidence backs is used somewhere new, in their own words", () => {
  const s = skill("a", { status: "solid", evidence: [seen(1, "solid")] });
  const p = reviewPlan(s, day(5));
  assert.equal(p.role, "apply");
  assert.equal(p.level, "application");
  assert.deepEqual(p.notes, []);
});

test("a tutor's 'solid' done with help is kept fresh, not taken as retained", () => {
  const s = skill("b", { status: "solid", evidence: [seen(1, "solid", { assistance: "assisted" })] });
  const p = reviewPlan(s, day(5));
  assert.equal(p.role, "consolidate");
  assert.match(p.notes.join(" "), /not yet shown unaided/);
});

test("old evidence is checked before it is built on", () => {
  const s = skill("c", { status: "solid", evidence: [seen(1, "solid")] });
  const p = reviewPlan(s, day(90));
  assert.notEqual(p.role, "apply");
  assert.match(p.notes.join(" "), /old/);
  // Being checked, so from memory - not "in their own words" yet.
  assert.equal(p.level, "recall");
});

test("contested evidence is said, and never sent to 'use it somewhere new'", () => {
  const s = skill("d", { status: "solid", evidence: [seen(1, "solid"), game(2, "choose", 1, 4), game(3, "build", 1, 4)] });
  const p = reviewPlan(s, day(5));
  assert.notEqual(p.role, "apply");
  assert.match(p.notes.join(" "), /disagree/);
  // Shown unaided by the tutor once, but struggling now: from memory, not harder.
  assert.equal(p.level, "recall");
});

test("practice moves up a level from what was shown", () => {
  const recognised = skill("e", { evidence: [game(1, "choose", 4, 4), game(2, "words", 4, 4)] });
  assert.equal(reviewPlan(recognised, day(5)).level, "recall");
  const recalled = skill("f", { evidence: [game(1, "choose", 4, 4), game(2, "build", 4, 4)] });
  assert.equal(reviewPlan(recalled, day(5)).level, "application");
  const nothing = skill("g", { status: "struggling", evidence: [seen(1, "struggling")] });
  assert.equal(reviewPlan(nothing, day(5)).level, "recognition");
});

test("every pick carries its level and says why, and the request asks for it", () => {
  const skills = [
    skill("a", { status: "solid", evidence: [seen(1, "solid")] }),
    skill("g", { status: "struggling", evidence: [seen(1, "struggling")] }),
    skill("e", { evidence: [game(1, "choose", 4, 4), game(2, "words", 4, 4)] }),
  ];
  const picks = pickForReview(skills, { minutes: 15, now: day(5) });
  assert.equal(picks.length, 3);
  for (const p of picks) {
    assert.ok(["recognition", "recall", "application"].includes(p.level));
    assert.match(p.why, /practised (by picking|from memory|in their own words)/);
  }
  const text = reviewRequest(picks, [], 15);
  assert.match(text, /Ask for it by recognising it/);
  assert.match(text, /Ask for it from memory/);
  assert.match(text, /Ask for it by using it in their own words/);
});

test("the tutor's own choice keeps its level too", () => {
  const skills = [skill("e", { evidence: [game(1, "choose", 4, 4), game(2, "words", 4, 4)] })];
  const [p] = pickForReview(skills, { minutes: 5, only: ["e"], now: day(5) });
  assert.equal(p.level, "recall");
});
