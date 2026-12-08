/**
 * Homework-building prompts (F11-T02 personalization gap, found live 5 Dec
 * 2026): a two-child group lesson split into genuinely different summaries
 * and parent messages, but the built EXERCISES still quizzed each child's
 * full taught vocabulary instead of narrowing to the debrief's specific
 * remediation ask ("repeat just go/went and eat/ate"). The prompt told the
 * model to pick one mistake, then separately told it to pull vocabulary from
 * "the lesson" and to vary across "many different words" for that mistake -
 * so a tutor's narrower ask lost to those wider defaults.
 *
 * No model call here: systemFor/KID_SCHOOL/describeLesson are the pure
 * prompt-building pieces, checkable without one (same approach as
 * summarize.test.mjs's summarySystem).
 */
import assert from "node:assert/strict";
import { test } from "node:test";

const { systemFor, KID_SCHOOL, describeLesson } = await import("../src/lib/exercises.ts");

test("systemFor tells the model a named homework focus overrides the lesson's wider vocabulary", () => {
  for (const child of [true, false]) {
    const prompt = systemFor(["choose", "build", "catch"], child);
    assert.match(prompt, /homework focus/i);
    assert.match(prompt, /not .*wider vocabulary|use only/i);
  }
});

test("KID_SCHOOL's word-variety rule has a named-focus exception, not just general variety", () => {
  assert.match(KID_SCHOOL, /EXCEPTION: when the tutor named the exact words to drill/);
  assert.match(KID_SCHOOL, /stay inside those words/);
});

function student(skills = []) {
  return { id: "s1", name: "Robin", profile: { age: 9 }, skills, teaching: undefined };
}

function lesson(summary) {
  return { title: "Today's lesson", summary };
}

test("describeLesson puts a named homework focus ahead of, and distinct from, the full topics-covered list", () => {
  const out = describeLesson(
    lesson({
      covered: ["go/went", "eat/ate", "want/wanted", "play/played"],
      struggles: [{ what: "past tense of several verbs", evidence: "mixed them up" }],
      teachingSignals: [],
      homeworkFocus: "Practise just two: go/went and eat/ate.",
      improvements: [],
      whatMatters: "",
      nextLesson: [],
      generatedAt: new Date().toISOString(),
      model: "test",
    }),
    student(),
    "",
    [],
    null,
  );
  assert.match(out, /The homework focus - the one mistake to build every task around: Practise just two: go\/went and eat\/ate\./);
  assert.match(out, /Topics covered today \(background only/);
  // The focus line must exist as its own line, not buried inside the topics-covered line.
  const topicsLine = out.split("\n").find((l) => l.startsWith("Topics covered today"));
  assert.ok(topicsLine && !topicsLine.includes("go/went and eat/ate"));
});

test("describeLesson adds no homework-focus line when none was set", () => {
  const out = describeLesson(
    lesson({
      covered: ["greetings"],
      struggles: [],
      teachingSignals: [],
      homeworkFocus: "",
      improvements: [],
      whatMatters: "",
      nextLesson: [],
      generatedAt: new Date().toISOString(),
      model: "test",
    }),
    student(),
    "",
    [],
    null,
  );
  assert.doesNotMatch(out, /homework focus/i);
});
