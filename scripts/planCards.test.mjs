/**
 * F08-T02, cards from objectives: a plan with an approved structure plans
 * its next lessons from its next objectives (prerequisites first, required
 * before optional, as many lessons as each still needs), every suggested
 * card says which objectives it is for, and the board's limit counts only
 * lessons still to teach - nothing is cut off without a word. Fictional
 * data only; no model is called.
 */
import assert from "node:assert/strict";
import { test } from "node:test";

const obj = await import("../src/lib/planObjectives.ts");
const { monthCardsFrom } = await import("../src/lib/lessonPlan.ts");
const { roomOn, fullBoardMessage, CARDS_MAX, BOARD_MAX } = await import("../src/lib/plans.ts");

const NOW = "2026-12-07T10:00:00.000Z";
const ms = (id, extra = {}) => ({ id, goalId: "g", text: id, mandatory: false, createdAt: NOW, ...extra });
const ob = (id, milestoneId, extra = {}) => ({ id, milestoneId, text: `Do ${id}`, successCriteria: `shows ${id}`, estimatedEffort: "small", mandatory: false, createdAt: NOW, ...extra });
const card = (objectiveIds, status = "planned") => ({ id: Math.random().toString(36).slice(2), topic: "t", words: [], goal: "", source: "ai", status, updatedAt: NOW, objectiveIds });

test("teaching order: prerequisites first, then required before optional, then as drafted", () => {
  const milestones = [ms("m1", { prerequisiteIds: ["m2"] }), ms("m2"), ms("m3", { mandatory: true }), ms("old", { retiredAt: NOW })];
  const objectives = [
    ob("a", "m1"),
    ob("b", "m2"),
    ob("c", "m2", { mandatory: true }),
    ob("d", "m3", { prerequisiteIds: ["e"] }),
    ob("e", "m3"),
    ob("x", "old", { retiredAt: NOW }),
  ];
  // m3 is required and free, so it goes first; m2 before m1, which waits for it.
  assert.deepEqual(obj.teachingOrder({ milestones, objectives }).map((o) => o.id), ["e", "d", "c", "b", "a"]);
  // A loop left by a hand edit loses nothing: those rows go last.
  const loop = [ob("p", "m2", { prerequisiteIds: ["q"] }), ob("q", "m2", { prerequisiteIds: ["p"] }), ob("r", "m2")];
  assert.deepEqual(obj.teachingOrder({ milestones: [ms("m2")], objectives: loop }).map((o) => o.id), ["r", "p", "q"]);
});

test("the next objectives: lessons each still needs, up to the lessons asked for", () => {
  const plan = {
    milestones: [ms("m1")],
    objectives: [
      ob("a", "m1", { estimatedEffort: "medium" }),
      ob("b", "m1", { estimatedEffort: "large", mandatory: true }),
      ob("c", "m1"),
      ob("d", "m1", { estimatedEffort: "large" }),
    ],
    // b has 1 lesson taught and 1 planned; a was planned on a card moved away.
    cards: [card(["b"], "done"), card(["b"]), card(["a"], "moved"), card(undefined)],
  };
  const next = obj.nextObjectives(plan, 4);
  assert.deepEqual(next.map((o) => [o.key, o.id, o.lessonsLeft, o.mandatory]), [
    ["o1", "b", 1, true],
    ["o2", "a", 2, false],
    ["o3", "c", 1, false],
  ]);
  // Everything already has its lessons: nothing to plan from.
  const full = { ...plan, cards: [card(["a", "b"]), card(["a", "b"]), card(["b"]), card(["c"]), card(["d"]), card(["d"]), card(["d"])] };
  assert.deepEqual(obj.nextObjectives(full, 8), []);
  assert.equal(obj.hasStructure(plan), true);
  assert.equal(obj.hasStructure({ objectives: [ob("z", "m1", { retiredAt: NOW })] }), false);
  assert.equal(obj.hasStructure({}), false);
});

test("the objectives in the month's prompt, and a card's keys back as ids", () => {
  const next = obj.nextObjectives({ milestones: [ms("m1")], objectives: [ob("a", "m1", { mandatory: true }), ob("b", "m1", { estimatedEffort: "medium", successCriteria: undefined })], cards: [] }, 8);
  assert.equal(
    obj.describeObjectives(next),
    "The plan's next objectives, in the order they are taught (key: objective - how the tutor checks it - lessons it still needs):\n" +
      "o1: Do a - check: shows a - about 1 lesson - required\n" +
      "o2: Do b - about 2 lessons",
  );
  assert.deepEqual(obj.objectiveIdsFor(["O2", "o9", "o2", "o1"], next), ["b", "a"]);
  assert.deepEqual(obj.objectiveIdsFor(["o1", "o2", "o1"], next), ["a", "b"]);
});

test("the month's cards: in a structured plan every card names its objectives, or is left out", () => {
  const next = obj.nextObjectives({ milestones: [ms("m1")], objectives: [ob("a", "m1"), ob("b", "m1")], cards: [] }, 8);
  const raw = [
    { topic: "Colours", words: ["red"], goal: "say colours", link: "", objectives: ["o1"] },
    { topic: "Food", words: ["apple", "bread"], goal: "name foods", link: "builds on colours", objectives: ["o9"] },
    { topic: "Shops", words: ["buy"], goal: "ask for things", link: "", objectives: ["o2", "o1"] },
    { topic: "Animals", words: ["cat"], goal: "name animals", link: "", objectives: ["o1"] },
  ];
  const cards = monthCardsFrom(raw, { had: ["colours"], count: 8, objectives: next });
  assert.deepEqual(cards.map((c) => [c.topic, c.objectiveIds]), [["Shops", ["b", "a"]], ["Animals", ["a"]]]);
  // Without objectives the month works as before: no objectiveIds at all.
  const plain = monthCardsFrom(raw, { had: [], count: 2 });
  assert.deepEqual(plain.map((c) => c.topic), ["Colours", "Food"]);
  assert.ok(plain.every((c) => !("objectiveIds" in c)));
  assert.equal(plain[1].link, "builds on colours");
});

test("the board's limit counts lessons still to teach; the whole board has a ceiling", () => {
  const many = (n, status) => Array.from({ length: n }, () => card(undefined, status));
  // Taught lessons no longer use up the room for new ones.
  assert.equal(roomOn({ cards: [...many(80, "done"), ...many(10, "planned")] }), CARDS_MAX - 10);
  assert.equal(roomOn({ cards: many(CARDS_MAX, "planned") }), 0);
  assert.match(fullBoardMessage({ cards: many(CARDS_MAX, "planned") }), /at most 60 lessons still to teach/);
  // ...but one plan is one file: the whole board stops at its ceiling.
  assert.equal(roomOn({ cards: [...many(BOARD_MAX - 3, "done")] }), 3);
  assert.equal(roomOn({ cards: many(BOARD_MAX, "done") }), 0);
  assert.match(fullBoardMessage({ cards: many(BOARD_MAX, "done") }), /This board is full \(150 lessons\)/);
});
