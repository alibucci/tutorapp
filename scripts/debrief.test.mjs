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

// ---------------------------------------------------------------- part 2

const { hasDebrief, canSkipDebrief, summaryBehindDebrief } = await import("../src/lib/debrief.ts");
const { buildApplies } = await import("../src/lib/autoHomework.ts");
const { AUTO_SINCE } = await import("../src/lib/homework.ts");
const { renderLesson } = await import("../src/lib/summarize.ts");

const AFTER = new Date(Date.parse(AUTO_SINCE) + 86_400_000).toISOString();
const ended = (over = {}) => ({
  id: "les-x",
  title: "Weekend stories",
  studentId: "stu-x",
  mode: "online",
  capture: "tutor",
  createdAt: AFTER,
  endedAt: AFTER,
  interruptions: [],
  transcript: [{ t: 0, text: "What did you do at the weekend?" }],
  debrief: [],
  debriefTranscript: [],
  ...over,
});

test("a debrief saved with every answer blank is no debrief", () => {
  assert.equal(hasDebrief({ debrief: [] }), false);
  assert.equal(hasDebrief({ debrief: [{ promptId: "covered", text: "  " }] }), false);
  assert.equal(hasDebrief({ debrief: [{ promptId: "covered", text: "past tense" }] }), true);
});

test("only an ended single lesson with no debrief can go on without one", () => {
  assert.equal(canSkipDebrief(ended()), true);
  assert.equal(canSkipDebrief(ended({ endedAt: undefined })), false, "still running");
  assert.equal(canSkipDebrief(ended({ kind: "intro" })), false, "an intro note is its answers");
  assert.equal(canSkipDebrief(ended({ kind: "group" })), false, "a group keeps its children apart by them");
  assert.equal(canSkipDebrief(ended({ kind: "practice" })), false);
  assert.equal(canSkipDebrief(ended({ groupId: "les-g" })), false, "a child's lesson from a group");
  assert.equal(canSkipDebrief(ended({ debrief: [{ promptId: "covered", text: "x" }] })), false);
});

test("gone on without a debrief: homework is built from the recording, and only if there is one", () => {
  const student = { archivedAt: undefined };
  assert.equal(buildApplies(ended(), student), false, "no debrief, not skipped: it waits");
  assert.equal(buildApplies(ended({ debriefSkipped: { at: AFTER } }), student), true);
  assert.equal(
    buildApplies(ended({ debriefSkipped: { at: AFTER }, transcript: [] }), student),
    false,
    "nothing to write from",
  );
});

test("the summary's input says when there was no debrief, and why", () => {
  const student = { id: "stu-x", name: "Learner" };
  assert.match(renderLesson(ended({ debriefSkipped: { at: AFTER } }), student), /went on without one/);
  assert.match(renderLesson(ended(), student), /no debrief recorded/);
  // All blanks reads as none, not as five "(no answer)" lines.
  const blank = renderLesson(ended({ debrief: [{ promptId: "covered", text: "" }] }), student);
  assert.match(blank, /no debrief recorded/);
  assert.ok(!blank.includes("(no answer)"));
});

test("a summary written before the debrief was last saved is out of date", () => {
  const summary = { generatedAt: "2026-12-06T10:00:00.000Z" };
  assert.equal(summaryBehindDebrief({ summary, debriefAt: "2026-12-06T11:00:00.000Z" }), true);
  assert.equal(summaryBehindDebrief({ summary, debriefAt: "2026-12-06T09:00:00.000Z" }), false);
  assert.equal(summaryBehindDebrief({ summary }), false, "older lessons have no time");
  assert.equal(summaryBehindDebrief({ debriefAt: "2026-12-06T11:00:00.000Z" }), false);
});

test("the summary call hands back where the debrief and the recording disagree, names restored", async () => {
  const { summarizeLesson } = await import("../src/lib/summarize.ts");
  const saved = globalThis.fetch;
  const savedKey = process.env.DEEPSEEK_API_KEY;
  process.env.DEEPSEEK_API_KEY = "test-only";
  const sent = [];
  globalThis.fetch = async (_url, init) => {
    sent.push(String(init?.body ?? ""));
    const body = {
      covered: ["Past simple"], struggles: [], improvements: [], teachingSignals: [],
      whatMatters: "Past forms", nextLesson: [], homeworkFocus: "",
      disagreements: [{ what: "went", debrief: "Learner has went down", lesson: "Learner said goed twice" }],
    };
    return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(body) } }], usage: {} }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  };
  try {
    const lesson = ended({ debrief: [{ promptId: "improved", text: "Wren has went down" }] });
    const out = await summarizeLesson(lesson, { id: "stu-x", name: "Wren" });
    assert.deepEqual(out.disagreements, [{ what: "went", debrief: "Wren has went down", lesson: "Wren said goed twice" }]);
    assert.ok(sent.every((b) => !b.includes("Wren")), "the name went to the model");
  } finally {
    globalThis.fetch = saved;
    process.env.DEEPSEEK_API_KEY = savedKey;
  }
});
