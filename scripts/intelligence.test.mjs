/**
 * Student Intelligence on the settings page (UI/UX V2 screen 26, req. 10):
 * confirmed facts carry where they came from, read from the change log the
 * memory policy already writes; interpretations and evidence stay apart; the
 * history is read-only and names no account ids. Fictional data only.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { LEVELS } from "../src/lib/profile.ts";
import { confirmedFacts, historyOf, observedSummary, provenanceOf, whoText } from "../src/lib/intelligence.ts";

const log = [
  { id: "c1", at: "2026-12-01T10:00:00.000Z", studentId: "s1", source: "tutor_edit", write: "profile", by: "tutor:t1", summary: "Profile: level, interests changed", before: { level: null }, after: { level: "beginner", text: ["interests"] } },
  { id: "c2", at: "2026-12-05T10:00:00.000Z", studentId: "s1", source: "accepted_suggestion", write: "suggestion", by: "tutor:t1", summary: "Suggestion accepted: possible interest", lessonId: "l9", after: { text: ["interests"] } },
  { id: "c3", at: "2026-12-06T10:00:00.000Z", studentId: "s1", source: "automatic", write: "practice_result", by: "system:practice", summary: "Homework result: past simple" },
  { id: "c4", at: "2026-12-07T10:00:00.000Z", studentId: "s1", source: "tutor_edit", write: "profile", by: "tutor:t1", summary: "Profile: learning.objectives changed", after: { text: ["learning.objectives"] }, undoneAt: "2026-12-08T10:00:00.000Z" },
];
const student = {
  id: "s1",
  profile: { level: "beginner", interests: "football, dinosaurs", learning: { objectives: "Talk about the weekend", difficulty: "level" }, changed: { at: "x", by: "t1" } },
  memoryLog: log,
  skills: [
    { topic: "Past simple", lessonIds: ["l1", "l2"], evidence: [{ source: "lesson" }, { source: "homework" }] },
    { topic: "Animals", lessonIds: ["l2"], evidence: [] },
    { topic: "Never seen", lessonIds: [], evidence: [] },
  ],
};

test("each confirmed fact says where its value came from: the last change still standing", () => {
  const facts = Object.fromEntries(confirmedFacts(student).map((f) => [f.key, f]));
  assert.equal(facts.level.value, LEVELS.find((l) => l.id === "beginner").label, "shown as the settings label it");
  assert.equal(facts.level.from.kind, "tutor");
  assert.equal(facts.interests.from.kind, "suggestion", "accepted later than the hand edit");
  assert.equal(facts.interests.from.lessonId, "l9");
  // The objectives change was undone: what stands has no logged origin.
  assert.equal(facts["learning.objectives"].from.kind, "unknown");
  assert.ok(facts["learning.difficulty"], "set values only, with their labels");
  assert.equal(facts.age, undefined, "unset facts are not listed");
});

test("automatic results and corrections are evidence, never a fact's origin", () => {
  assert.equal(provenanceOf([log[2]], "level").kind, "unknown");
});

test("observed evidence is counted apart from the profile", () => {
  assert.deepEqual(observedSummary(student), { topics: 2, lessons: 2, results: 1 });
});

test("the history is newest first and names people, not ids", () => {
  assert.deepEqual(historyOf(log).map((c) => c.id), ["c4", "c3", "c2", "c1"]);
  assert.equal(historyOf(log, 2).length, 2);
  assert.equal(whoText("tutor:t1", "t1"), "you");
  assert.equal(whoText("tutor:t2", "t1"), "another tutor");
  assert.equal(whoText("admin:a1", "t1"), "an administrator");
  assert.equal(whoText("system:practice", "t1"), "the app");
});
