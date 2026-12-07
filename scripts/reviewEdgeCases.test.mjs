/**
 * Smart Review edge cases (F12-T05): a new learner, stale or contradictory
 * evidence, an overloaded roster, the tutor's override, duplicate concepts,
 * missed work and a draft that has gone out of date. Fictional data only; no
 * model calls. Run with `npm test`.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { pickForReview, reviewPlan } from "../src/lib/memory.ts";
import { reviewOutdated } from "../src/lib/review.ts";

const T0 = Date.UTC(2026, 10, 1, 10);
const day = (n) => new Date(T0 + n * 86_400_000).toISOString();
const seen = (n, status, over = {}) => ({ at: day(n), source: "lesson", lessonId: `l${n}`, status, assessment: "observation", ...over });
const game = (n, kind, right, total) => ({ at: day(n), source: "homework", lessonId: `h${n}`, kind, right, total });
const skill = (id, over = {}) => ({ id, topic: `Topic ${id}`, status: "improving", note: "", firstSeen: day(0), lastSeen: day(0), lessonIds: ["l0"], ...over });

test("a new learner with no skills gets an empty review, not a crash", () => {
  assert.deepEqual(pickForReview([], { minutes: 10, now: day(5) }), []);
});

test("a skill never met in a lesson and with no evidence is not assessed, so never picked", () => {
  const unmet = skill("a", { lessonIds: [] });
  const met = skill("b", { evidence: [seen(1, "struggling")] });
  const picks = pickForReview([unmet, met], { minutes: 15, now: day(5) });
  assert.deepEqual(picks.map((p) => p.skill.id), ["b"]);
});

test("a long roster never overfills the review and never repeats a skill", () => {
  const skills = Array.from({ length: 30 }, (_, i) => skill(`s${i}`, { status: "struggling", evidence: [seen(1, "struggling")] }));
  const picks = pickForReview(skills, { minutes: 5, now: day(5) });
  assert.ok(picks.length > 0 && picks.length < 30);
  assert.equal(new Set(picks.map((p) => p.skill.id)).size, picks.length);
  assert.ok(pickForReview(skills, { minutes: 15, now: day(5) }).length >= picks.length);
});

test("excluded skills (already queued) are left out", () => {
  const skills = [skill("a", { evidence: [seen(1, "struggling")] }), skill("b", { evidence: [seen(1, "struggling")] })];
  const picks = pickForReview(skills, { minutes: 15, now: day(5), exclude: ["a"] });
  assert.ok(picks.every((p) => p.skill.id !== "a"));
});

test("the tutor's own choice is taken as it is, and unknown ids are ignored", () => {
  const skills = [skill("a", { evidence: [seen(1, "solid")] })];
  const picks = pickForReview(skills, { minutes: 5, only: ["a", "missing"], now: day(5) });
  assert.deepEqual(picks.map((p) => p.skill.id), ["a"]);
  assert.deepEqual(pickForReview(skills, { minutes: 5, only: ["missing"], now: day(5) }), []);
});

test("a skill with a mistake that came back is never sent to 'use it somewhere new'", () => {
  const s = skill("d", { status: "solid", evidence: [seen(1, "solid"), game(2, "choose", 0, 4), game(3, "build", 1, 4)] });
  assert.notEqual(reviewPlan(s, day(5)).role, "apply");
});

test("evidence from the future of 'now' does not crash the plan", () => {
  const s = skill("f", { status: "solid", evidence: [seen(50, "solid")] });
  assert.ok(reviewPlan(s, day(5)).level);
});

test("a draft is outdated only when newer evidence arrived after it was built", () => {
  const skills = [skill("a", { evidence: [seen(3, "solid")] })];
  assert.equal(reviewOutdated({ builtOn: day(5) }, skills), false);
  assert.equal(reviewOutdated({ builtOn: day(2) }, skills), true);
  assert.equal(reviewOutdated({ builtOn: day(2) }, [skill("b")]), false);
  assert.equal(reviewOutdated({}, skills), false);
});
