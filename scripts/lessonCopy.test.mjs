/**
 * Copying a lesson (F06-T04, lessonCopy.ts): the copy has its own slides,
 * sheets and quizzes, nothing held aside, and no rebuild wish in another
 * plan. Fictional lessons only. Run with `npm test`.
 */
import assert from "node:assert/strict";
import { test } from "node:test";

const { copiedMaterials } = await import("../src/lib/lessonCopy.ts");

const NOW = "2026-12-05T10:00:00.000Z";

function lesson() {
  return {
    slides: [
      { id: "s1", part: "warmup", title: "Your weekend", image: "plan1-a.png" },
      {
        id: "s2",
        part: "activity",
        title: "Past tense",
        check: { id: "q1", version: 3, mode: "check", objectiveIds: ["o1"], exercise: { kind: "choose", rounds: [] } },
      },
    ],
    sheets: [{ id: "w1", title: "Homework" }],
    videos: [],
    builtAt: NOW,
    wish: "more about football",
    blueprintVersion: 2,
    held: [{ why: "removed", at: NOW, slide: { id: "s9", part: "activity", title: "Gone", check: { id: "q9", version: 1 } } }],
  };
}

test("a copy has new slide, sheet and quiz ids, quizzes at version 1, and the same content and pictures", () => {
  const src = lesson();
  const copy = copiedMaterials(src, { otherPlan: false });
  assert.equal(copy.slides.length, 2);
  for (const [i, s] of copy.slides.entries()) assert.notEqual(s.id, src.slides[i].id);
  assert.notEqual(copy.sheets[0].id, "w1");
  const q = copy.slides[1].check;
  assert.notEqual(q.id, "q1");
  assert.equal(q.version, 1);
  assert.equal(q.mode, "check");
  assert.deepEqual(q.objectiveIds, ["o1"]);
  assert.deepEqual(q.exercise, src.slides[1].check.exercise);
  assert.equal(copy.slides[0].image, "plan1-a.png");
  assert.equal(copy.slides[0].title, "Your weekend");
  assert.equal(copy.blueprintVersion, 2);
  assert.equal("check" in copy.slides[0], false, "no quiz made up for a slide without one");
  // The original is untouched.
  assert.equal(src.slides[1].check.id, "q1");
  assert.equal(src.held.length, 1);
});

test("two copies of one lesson do not share quiz ids", () => {
  const a = copiedMaterials(lesson(), { otherPlan: false });
  const b = copiedMaterials(lesson(), { otherPlan: false });
  assert.notEqual(a.slides[1].check.id, b.slides[1].check.id);
});

test("slides held aside are never copied; the wish stays in its own plan only", () => {
  const same = copiedMaterials(lesson(), { otherPlan: false });
  assert.equal("held" in same, false);
  assert.equal(same.wish, "more about football");
  const other = copiedMaterials(lesson(), { otherPlan: true });
  assert.equal("held" in other, false);
  assert.equal("wish" in other, false);
});
