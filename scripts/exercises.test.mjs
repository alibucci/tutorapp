/**
 * Homework prompts when the TUTOR named the words to drill (F11-T02, PR #38).
 *
 * Only a tutor's own ask narrows the homework: a focus they edited on the
 * panel, or their "What should happen next lesson?" answer. The summary
 * model's homeworkFocus is written for nearly every lesson, so it stays
 * guidance and must never trigger narrowing. No model call: these are the
 * pure prompt-building pieces.
 */
import assert from "node:assert/strict";
import { test } from "node:test";

const { systemFor, KID_SCHOOL, describeLesson, tutorNamedFocus, NAMED_FOCUS_RULES } = await import(
  "../src/lib/exercises.ts"
);

const student = { id: "s1", name: "Robin", profile: { age: 9 }, skills: [], teaching: undefined };
const summary = (homeworkFocus) => ({
  covered: ["go/went", "eat/ate", "want/wanted"],
  struggles: [],
  teachingSignals: [],
  homeworkFocus,
  improvements: [],
  whatMatters: "",
  nextLesson: [],
  generatedAt: "2026-12-08T00:00:00Z",
  model: "test",
});
const lesson = (extra = {}) => ({
  title: "Past tense",
  debrief: [],
  summary: summary("Tell me what you did yesterday: ate, swam, went."),
  ...extra,
});

test("the summary model's own homeworkFocus never counts as the tutor naming words", () => {
  assert.equal(tutorNamedFocus(lesson()), "");
  const out = describeLesson(lesson(), student, "", [], null);
  assert.doesNotMatch(out, /asked for exactly/);
  assert.match(out, /The tutor wants them to practise: Tell me what you did yesterday/);
});

test("a focus the tutor edited on the homework panel counts", () => {
  const l = lesson({ homework: { focus: "Just go/went and eat/ate." } });
  assert.equal(tutorNamedFocus(l), "Just go/went and eat/ate.");
  assert.match(describeLesson(l, student, "", [], null), /The tutor asked for exactly: Just go\/went and eat\/ate\./);
});

test("an untouched homework focus (same as the summary's) does not count", () => {
  const l = lesson({ homework: { focus: "Tell me what you did yesterday: ate, swam, went." } });
  assert.equal(tutorNamedFocus(l), "");
});

test("the tutor's debrief answer to 'next lesson' counts; other answers do not", () => {
  const l = lesson({
    debrief: [
      { promptId: "covered", text: "Irregular verbs, many of them" },
      { promptId: "next", text: "Repeat just go/went and eat/ate" },
    ],
  });
  assert.equal(tutorNamedFocus(l), "Repeat just go/went and eat/ate");
});

test("the base prompts carry no narrowing, so lessons with nothing named are unchanged", () => {
  for (const child of [true, false]) {
    assert.doesNotMatch(systemFor(["choose", "build", "catch"], child), /asked for exactly/);
  }
  assert.doesNotMatch(KID_SCHOOL, /asked for exactly/);
});

test("the named-focus rules narrow the words but keep earlier mistakes the tutor asked to see again", () => {
  const rules = NAMED_FOCUS_RULES.replace(/\s+/g, " ");
  assert.match(rules, /use only the words and sentences it names/);
  assert.match(rules, /EXCEPTION: mistakes from earlier homework that the tutor asked to see again/);
  assert.match(rules, /still get their own rounds/);
  assert.match(rules, /TOPIC WORDS tasks take words from that named thing/);
});
