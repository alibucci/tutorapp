/**
 * A quiz version names one task for good (F06-T05, checkVersions.ts): a quiz
 * brought back by Undo or a restore and then changed never takes a number
 * answers were already given to, a version put back keeps its own number,
 * and a child's live result is read from the version they answered last.
 *
 * Fictional lessons and answers only. The store writes under
 * process.cwd()/data, so this runs in a temp folder. Run with `npm test`.
 */
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

process.chdir(mkdtempSync(path.join(tmpdir(), "aloudli-checkversions-")));

const { settleChecks } = await import("../src/lib/checkVersions.ts");
const { liveEvidenceOf } = await import("../src/lib/live.ts");
const store = await import("../src/lib/store.ts");
const plans = await import("../src/lib/plans.ts");

const NOW = "2026-12-05T10:00:00.000Z";
const later = (s) => new Date(Date.parse(NOW) + s * 1000).toISOString();

/** A "choose" task; `w` changes its first question. */
const task = (w) => ({ kind: "choose", title: "Past tense", rounds: [{ prompt: `I ___ to the park (${w}).`, options: ["went", "go"], answer: 0 }] });
const check = (version, w) => ({ id: "q1", version, mode: "check", exercise: task(w) });
const materials = (slides, held) => ({ slides, sheets: [], videos: [], builtAt: NOW, ...(held && { held }) });
const quizSlide = (c) => ({ id: "s2", part: "activity", title: "Practice", check: c });
const answer = (version, at, extra = {}) => ({
  id: `a-${version}-${at}`,
  at,
  checkId: "q1",
  checkVersion: version,
  round: 0,
  studentId: "s-ana",
  assistance: "independent",
  reply: 0,
  right: true,
  attempt: 1,
  ...extra,
});
const versionOf = (m) => m.slides.find((s) => s.check)?.check.version;

test("an ordinary change counts one up; an unchanged lesson keeps its numbers", () => {
  const before = { materials: materials([quizSlide(check(2, "b"))]) };
  assert.equal(versionOf(settleChecks(before, materials([quizSlide(check(3, "c"))])).materials), 3);
  const same = settleChecks(before, materials([quizSlide(check(2, "b"))]));
  assert.equal(versionOf(same.materials), 2);
  assert.deepEqual(same.checkHigh, { q1: 2 });
});

test("a quiz put back and then changed never lands on a number already answered", () => {
  // Version 3 was taught and answered, then version 2 put back (Undo or a restore).
  const restored = { materials: materials([quizSlide(check(2, "b"))]), live: [answer(3, later(1))], checkHigh: { q1: 3 } };
  // The next edit counts one up from 2: that would be 3, which means another task.
  const edited = settleChecks(restored, materials([quizSlide(check(3, "d"))]));
  assert.equal(versionOf(edited.materials), 4);
  assert.deepEqual(edited.checkHigh, { q1: 4 });
});

test("the answers alone are enough on a card older than checkHigh", () => {
  const restored = { materials: materials([quizSlide(check(2, "b"))]), live: [answer(3, later(1))] };
  assert.equal(versionOf(settleChecks(restored, materials([quizSlide(check(3, "d"))])).materials), 4);
});

test("a version being put back keeps its own numbers, so its answers still point at it", () => {
  const now = { materials: materials([quizSlide(check(3, "c"))]), live: [answer(2, later(1)), answer(3, later(2))], checkHigh: { q1: 3 } };
  const back = settleChecks(now, materials([quizSlide(check(2, "b"))]), [check(2, "b")]);
  assert.equal(versionOf(back.materials), 2);
  // Not vouched for: a number with answers and an unknown task gets a new one.
  const unknown = settleChecks(now, materials([quizSlide(check(2, "x"))]));
  assert.equal(versionOf(unknown.materials), 4);
  // Vouched for, but the task is not what that number was: a new one too.
  const wrong = settleChecks(now, materials([quizSlide(check(2, "x"))]), [check(2, "b")]);
  assert.equal(versionOf(wrong.materials), 4);
});

test("Undo brings back a slide held aside with its own number", () => {
  const held = [{ why: "removed", at: later(1), slide: quizSlide(check(2, "b")) }];
  const before = { materials: materials([], held), live: [answer(2, later(0))] };
  assert.equal(versionOf(settleChecks(before, materials([quizSlide(check(2, "b"))])).materials), 2);
});

test("an AI proposal accepted after a hand edit does not take the hand edit's number", () => {
  // The AI proposed version 3 and it waits; the tutor then changed the quiz by hand: also 3.
  const proposal = { why: "proposed", at: later(1), slide: quizSlide(check(3, "ai")) };
  const before = { materials: materials([quizSlide(check(2, "b"))], [proposal]) };
  const hand = settleChecks(before, materials([quizSlide(check(3, "hand"))], [proposal]));
  assert.equal(versionOf(hand.materials), 4, "3 is the waiting proposal's");
  const after = { materials: hand.materials, checkHigh: hand.checkHigh };
  const accepted = settleChecks(after, materials([quizSlide(check(3, "ai"))]));
  assert.equal(versionOf(accepted.materials), 5);
});

test("checkHigh keeps only checks the card has, holds aside or has answers for", () => {
  const before = { materials: materials([quizSlide(check(2, "b"))]), checkHigh: { q1: 2, gone: 7 } };
  assert.deepEqual(settleChecks(before, materials([quizSlide(check(2, "b"))])).checkHigh, { q1: 2 });
  assert.equal(settleChecks(before, materials([{ id: "s1", part: "warmup", title: "Hi" }])).checkHigh, undefined);
});

test("a child's live result is read from the version they answered last", () => {
  // Answered 2, then 3, then 2 again after it was put back.
  const live = [answer(2, later(0)), answer(3, later(10), { right: false, reply: 1 }), answer(2, later(20), { attempt: 2 })];
  const e = liveEvidenceOf(live, "q1", "s-ana");
  assert.equal(e.version, 2);
  assert.equal(e.attempts, 2);
});

test("every write of a card's slides goes through the check (updateCard)", async () => {
  const plan = await store.createPlan({ tutorId: "tutor-cv", studentId: "student-cv", durationMinutes: 45 });
  await store.updatePlan(plan.id, (p) => ({
    cards: [
      ...p.cards,
      { id: "card-1", topic: "Weekend", words: [], goal: "Talk about the weekend", updatedAt: NOW, materials: materials([quizSlide(check(2, "b"))]), live: [answer(3, later(1))] },
    ],
  }));
  const done = await plans.updateCard(plan.id, "card-1", (c) => ({ materials: { ...c.materials, slides: [quizSlide(check(3, "d"))] } }));
  assert.equal(versionOf(done.card.materials), 4);
  assert.deepEqual(done.card.checkHigh, { q1: 4 });
  // A write that leaves the slides alone changes nothing about them.
  const plain = await plans.updateCard(plan.id, "card-1", () => ({ goal: "Talk about the holidays" }));
  assert.equal(versionOf(plain.card.materials), 4);
  // Putting a kept version back keeps its numbers.
  const back = await plans.updateCard(plan.id, "card-1", (c) => ({ materials: { ...c.materials, slides: [quizSlide(check(2, "b"))] } }), {
    knownChecks: [check(2, "b")],
  });
  assert.equal(versionOf(back.card.materials), 2);
});
