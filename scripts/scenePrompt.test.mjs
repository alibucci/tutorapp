/**
 * The homework picture's brief (scenePrompt.ts) hears the programme's topics
 * to avoid, the one hard limit it missed before the F01-T11 audit, and
 * nothing else from the programme. Fictional learners only. Run with `npm test`.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { sceneBrief } from "../src/lib/scenePrompt.ts";

const lesson = {
  summary: {
    covered: ["farm animals"],
    struggles: [{ what: "plurals", evidence: "said sheeps" }],
    improvements: [],
    teachingSignals: [],
    whatMatters: "",
    nextLesson: [],
    homeworkFocus: "Name the animals",
    generatedAt: "2026-11-30T10:00:00.000Z",
    model: "fixture",
  },
};

test("topics to avoid reach the picture's brief", () => {
  const brief = sceneBrief(lesson, undefined, { age: 8, learning: { avoid: "spiders, Halloween" } });
  assert.match(brief, /Topics the family asked to avoid - leave them out of the picture entirely, and never name them in the scene: spiders, Halloween$/m);
});

test("the rest of the programme stays out of the picture", () => {
  const brief = sceneBrief(lesson, undefined, {
    age: 8,
    parentWish: "More speaking",
    learning: { curriculum: "Bible stories", requirements: "Only words from lessons", objectives: "Talk about animals" },
  });
  for (const text of ["More speaking", "Bible", "Only words from lessons", "Talk about animals"]) assert.equal(brief.includes(text), false, text);
});

test("a learner with no programme gets the brief they always had", () => {
  assert.equal(
    sceneBrief(lesson, "A cow on a bike.", { age: 8 }),
    [
      "Learner: a child of 8",
      "Lesson topics: farm animals",
      "What was hard: plurals",
      "Practice focus: Name the animals",
      "\nA different scene from this one, which was used already:\nA cow on a bike.",
    ].join("\n"),
  );
  // No age given: the one shared assumption (learnerContext.ts AGE_UNKNOWN).
  assert.match(sceneBrief(lesson), /^Learner: a child of about 8$/m);
});
