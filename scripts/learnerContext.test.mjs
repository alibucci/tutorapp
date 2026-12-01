/**
 * What every generator is told about a learner (learnerContext.ts): one set
 * of facts, read once, and the lesson planner pitched at the learner's real
 * level and goal instead of A1-A2 for everyone. Fictional learners only.
 * Run with `npm test`.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  AGE_UNKNOWN,
  ageGroup,
  describeLearner,
  describeLearners,
  languageFor,
  learnerFacts,
  plannerLearner,
  weakestLevel,
} from "../src/lib/learnerContext.ts";

const learner = (profile, likes = "") => plannerLearner(learnerFacts(profile, likes));

test("unknown stays unknown: an empty profile gives no invented facts", () => {
  const facts = learnerFacts(undefined);
  assert.deepEqual(facts, { shortTasks: false, programme: [] });
  assert.equal(ageGroup(undefined), "child");
});

test("one age fallback for the planner and the homework", () => {
  assert.ok(describeLearner("Mia", {}).includes(`about ${AGE_UNKNOWN}`));
  assert.ok(describeLearners([learner({})]).includes(`about ${AGE_UNKNOWN}`));
});

test("no level given: the lesson is written as before, at A1-A2", () => {
  const text = describeLearners([learner({ age: 7 })]);
  assert.ok(text.includes("not given (assume A1-A2)"));
  assert.ok(text.includes("A1-A2: short sentences"));
});

test("an intermediate teenager is no longer written for at A1-A2", () => {
  const text = describeLearners([learner({ age: 15, level: "intermediate", goal: "speaking" })]);
  assert.ok(text.startsWith("One teenage learner."));
  assert.ok(text.includes("Intermediate (B1)"));
  assert.ok(text.includes(languageFor("intermediate")));
  assert.ok(!text.includes("A1-A2"));
  assert.ok(text.includes("most of the time on talking"));
});

test("an adult is called an adult, not a child", () => {
  const text = describeLearners([learner({ age: 34, level: "advanced", goal: "accent" })]);
  assert.ok(text.startsWith("One adult learner."));
  assert.ok(!/\bchild\b/.test(text.split("\n")[0]));
  assert.ok(text.includes("pronunciation"));
});

test("a group is pitched at its weakest given level, and says so", () => {
  const text = describeLearners([
    learner({ age: 9, level: "intermediate" }),
    learner({ age: 8, level: "elementary" }),
  ]);
  assert.equal(weakestLevel(["intermediate", "elementary", undefined]), "elementary");
  assert.ok(text.startsWith("A group of 2 children"));
  assert.ok(text.includes("Elementary (A2)"));
  assert.ok(text.includes(", for the weakest"));
});

test("different goals in a group are both named, not one picked", () => {
  const text = describeLearners([learner({ goal: "school" }), learner({ goal: "speaking" })]);
  assert.ok(text.includes("differs"));
  assert.ok(text.includes("school English") && text.includes("speaking"));
});

test("short bursts reach the planner when any learner needs them", () => {
  assert.ok(describeLearners([learner({ shortTasks: true }), learner({})]).includes("Short bursts"));
  assert.ok(!describeLearners([learner({})]).includes("Short bursts"));
});

test("the planner's learner carries interests and programme, never a name", () => {
  const l = learner({ about: "loves dinosaurs", learning: { avoid: "spiders" } }, "football");
  assert.equal(l.interests, "loves dinosaurs football");
  assert.ok(l.preferences.includes("spiders"));
  assert.ok(!("about" in l) && !("likes" in l) && !("programme" in l));
  const text = describeLearners([l]);
  assert.ok(text.includes("Topics to AVOID"));
});

test("the homework's learner block keeps its shape", () => {
  const text = describeLearner("Mia", { age: 10, level: "elementary", goal: "school", about: "likes cats", shortTasks: true });
  assert.equal(
    text,
    [
      "Learner: Mia",
      "Age: 10",
      "English level: Elementary (A2)",
      "Goal: School English",
      "The tutor about them: likes cats",
      "Keep everything short: few rounds, short sentences.",
    ].join("\n"),
  );
});
