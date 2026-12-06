/**
 * The tutor's debrief (F10-T03): where each answer's words came from, the
 * group question, and what of a group debrief reaches a child's own lesson.
 * Run with `npm test`.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { SOURCE_LABEL, debriefSource } from "../src/lib/debrief.ts";
import { debriefForChild } from "../src/lib/groupLesson.ts";
import { GROUP_PROMPT, groupPrompts, promptLabel } from "../src/lib/types.ts";

test("an answer says whether it was said, typed, both, or corrected", () => {
  assert.equal(debriefSource("we did past tense", ""), "said");
  assert.equal(debriefSource("", "phonics"), "typed");
  assert.equal(debriefSource("we did past tense", "and phonics"), "both");
  assert.equal(debriefSource("", ""), undefined);
  // Changed on the check screen after it was said.
  assert.equal(debriefSource("we did pass tense", "", "we did past tense"), "corrected");
  assert.equal(debriefSource("past tense", "phonics", "past tense\nphonics, briefly"), "corrected");
  // Clicked into and left as it was: not a correction.
  assert.equal(debriefSource("past tense", "", "past tense"), "said");
  assert.equal(debriefSource("past tense", "phonics", "past tense\nphonics"), "both");
  // Typed on the check screen with nothing said.
  assert.equal(debriefSource("", "", "went over homework"), "typed");
  // Emptied by the tutor: no answer, so nowhere it came from.
  assert.equal(debriefSource("past tense", "", "   "), undefined);
  for (const s of ["said", "typed", "both", "corrected"]) assert.ok(SOURCE_LABEL[s]);
});

test("a group debrief ends with one optional question about the group", () => {
  const prompts = groupPrompts([
    { id: "stu-a", name: "Ada" },
    { id: "stu-b", name: "Bo" },
  ]);
  assert.equal(prompts.length, 7);
  const last = prompts.at(-1);
  assert.equal(last.id, GROUP_PROMPT.id);
  assert.equal(last.optional, true);
  // The bar it sits under is no child's.
  assert.ok(!["stu-a", "stu-b"].includes(last.child));
  assert.ok(prompts.slice(0, 6).every((p) => !p.optional));
  assert.equal(promptLabel(GROUP_PROMPT.id), GROUP_PROMPT.label);
  // Every id fits a transcript tag.
  assert.ok(prompts.every((p) => p.id.length <= 40));
});

test("a child's own lesson gets their answers with where they came from, and nothing about the group", () => {
  const lesson = {
    debrief: [
      { promptId: "w:stu-a", text: "Ada worked on past tense", source: "said" },
      { promptId: "h:stu-a", text: "irregular verbs", source: "corrected" },
      { promptId: "n:stu-a", text: "more stories" },
      { promptId: "w:stu-b", text: "Bo read aloud", source: "typed" },
      { promptId: GROUP_PROMPT.id, text: "someone kept saying goed", source: "said" },
    ],
    privateNote: "tutor only",
  };
  const ada = debriefForChild(lesson, "stu-a");
  assert.deepEqual(ada, [
    { promptId: "covered", text: "Ada worked on past tense", source: "said" },
    { promptId: "struggled", text: "irregular verbs", source: "corrected" },
    { promptId: "next", text: "more stories" },
  ]);
  const text = JSON.stringify([ada, debriefForChild(lesson, "stu-b")]);
  assert.ok(!text.includes("goed"), "the group answer reached a child");
  assert.ok(!text.includes("tutor only"), "the private note reached a child");
});
