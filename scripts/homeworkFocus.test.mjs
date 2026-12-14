/**
 * Homework focus (F11-T02): a tutor's debrief can name the exact thing to
 * practise, and live testing found the built games still quizzed the whole
 * lesson. The focus line already reached the prompt; the prompt's own
 * defaults ("practise the idea through many different words", "vocabulary
 * from the lesson") then widened it again.
 *
 * Correction (14 Dec 2026, Option B/PR #38): the merged fix (6a4eff6) gated
 * narrowing on the summary model's own `homeworkFocus` line - but the model
 * writes one for nearly every lesson, with example words in it, so almost
 * every homework was over-narrowed. Narrowing now gates on `tutorNamedFocus`
 * (exercises.ts): a focus the tutor actually edited on the homework panel,
 * or their own "What should happen next lesson?" debrief answer. These
 * tests hold that rule: it is added only when the tutor actually named
 * something, and it changes nothing when they did not. They also check that
 * a group's two children get their own focus, straight from their own
 * attributed debrief answer, never the other child's.
 *
 * The model is a stub, so nothing is sent and no key is needed; every
 * learner, lesson and word here is fictional. Run with `npm test`.
 */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

process.chdir(mkdtempSync(path.join(tmpdir(), "aloudli-homework-focus-")));
process.env.DEEPSEEK_API_KEY = "test-only";

// ---------------------------------------------------------------------------
// The stub
// ---------------------------------------------------------------------------

const sent = [];
let games;
globalThis.fetch = async (_url, init) => {
  const body = String(init?.body ?? "");
  const parsed = JSON.parse(body || "{}");
  const system = parsed.messages?.[0]?.content ?? "";
  const user = parsed.messages?.[1]?.content ?? "";
  sent.push({ body, system, user });
  return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(games) } }], usage: {} }), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  });
};

const { buildExercises, NAMED_FOCUS_RULES } = await import("../src/lib/exercises.ts");

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

const ago = (h) => new Date(Date.parse("2026-12-06T10:00:00.000Z") - h * 3600_000).toISOString();

/** A child's usual three games: what the model would answer, if it were one. */
const usualGames = () => ({
  topic: "Yesterday",
  skill_ids: [],
  chooseTitle: "Yesterday",
  choose: [1, 2, 3, 4].map((n) => ({
    sentence: `Yesterday I ___ thing ${n}.`,
    options: [`went ${n}`, `go ${n}`, `goed ${n}`],
    answer: 0,
    why: "Yesterday is over, so it is went.",
  })),
  buildTitle: "In order",
  build: [1, 2, 3].map((n) => ({ answer: ["I", "saw", `thing${n}`], why: "Who did it, then what." })),
  catchTitle: "What already happened",
  catchRule: "Keep the things that already happened",
  catchWords: [1, 2, 3, 4, 5, 6].map((n) => ({ word: n % 2 ? `went ${n}` : `go ${n}`, keep: n % 2 === 1 })),
});

const student = (id, name, over = {}) => ({
  id,
  tutorId: "tut-focus",
  name,
  createdAt: ago(50),
  studentKey: `k-${id}`,
  parentKey: `p-${id}`,
  profile: { age: 9, level: "beginner", goal: "school", interests: "dinosaurs" },
  skills: [],
  ...over,
});

const summary = (homeworkFocus) => ({
  covered: ["go/went", "eat/ate", "want/wanted", "play/played"],
  struggles: [{ what: "past forms of several verbs", evidence: "I goed / I eated" }],
  improvements: [],
  teachingSignals: [],
  whatMatters: "Past forms",
  nextLesson: [],
  homeworkFocus,
  generatedAt: ago(1),
  model: "stub",
});

const lesson = (over = {}) => ({
  id: "les-focus",
  kind: "lesson",
  title: "Weekend stories",
  studentId: "stu-focus",
  mode: "online",
  language: "en",
  capture: "both",
  createdAt: ago(2),
  startedAt: ago(2),
  endedAt: ago(2),
  interruptions: [],
  transcript: [],
  debrief: [],
  debriefTranscript: [],
  conflicts: [],
  // The model's own guess: present, but never the one the tests drive
  // narrowing from - that is what this file checks.
  summary: summary("Practise the irregular past tense generally."),
  ...over,
});

const lastBuild = () => {
  const found = [...sent].reverse().find((s) => /"Homework"/.test(s.system));
  assert.ok(found, "a homework build was sent");
  return found;
};

// The request body this fixture sent before the focus rule existed. Frozen
// from main at 82fa747: a lesson with no focus must send exactly this, byte
// for byte, so the new rule cannot quietly rewrite everyone's prompt.
const NO_FOCUS_BODY_SHA256 = "44e35a4490cb5d50cb78c9f88f0b52fa7bc4098f712c301a610d4ebd541167c5";

const robin = student("stu-focus", "Robin");

// ---------------------------------------------------------------------------
// The focus narrows the games - only when the tutor actually named it
// ---------------------------------------------------------------------------

test("a focus the tutor edited on the homework panel sends the words it names and the rule that beats the wider defaults", async () => {
  games = usualGames();
  await buildExercises(lesson({ homework: { focus: "Practise just go/went and eat/ate.", focusEditedAt: ago(1) } }), robin);
  const asked = lastBuild();

  assert.match(asked.user, /The tutor asked for exactly: Practise just go\/went and eat\/ate\./);
  // The model's own guess is still there as background, never as the trigger.
  assert.match(asked.user, /The tutor wants them to practise: Practise the irregular past tense generally\./);
  assert.equal(asked.system.includes(NAMED_FOCUS_RULES), true, "the named-focus rules are in the system prompt");
  // They must actually override the two defaults that widened the games live.
  assert.match(asked.system, /replaces the "many different\s+words" and "vocabulary from the lesson" rules/);
  assert.match(asked.system, /TOPIC WORDS tasks take\s+words from that named thing/);
  // And they must not drop a redo the tutor asked to see again.
  assert.match(asked.system, /EXCEPTION: mistakes from earlier homework/);
});

test("the summary model's own homeworkFocus never counts as the tutor naming words", async () => {
  games = usualGames();
  // homework.focus absent, no "next" debrief answer: only the model's guess
  // exists, and it must not narrow anything.
  await buildExercises(lesson(), robin);
  const asked = lastBuild();
  assert.doesNotMatch(asked.user, /asked for exactly/);
  assert.equal(asked.system.includes(NAMED_FOCUS_RULES), false);
});

// ---------------------------------------------------------------------------
// No focus: byte for byte what it always was
// ---------------------------------------------------------------------------

test("a lesson with no focus sends the same request it sent before the rule existed", async () => {
  games = usualGames();
  await buildExercises(lesson({ summary: summary("") }), robin);
  const body = lastBuild().body;
  assert.equal(createHash("sha256").update(body).digest("hex"), NO_FOCUS_BODY_SHA256);
});

test("adding a focus inserts only the focus rules: the two prompts differ by nothing else", async () => {
  games = usualGames();
  await buildExercises(lesson({ summary: summary("") }), robin);
  const without = lastBuild();
  await buildExercises(lesson({ summary: summary(""), homework: { focus: "Practise just go/went.", focusEditedAt: ago(1) } }), robin);
  const withFocus = lastBuild();

  // The rule block, and nothing else, in the system prompt.
  assert.equal(withFocus.system.replace(`\n\n${NAMED_FOCUS_RULES}`, ""), without.system);
  assert.equal(without.system.includes(NAMED_FOCUS_RULES), false);
  // The learner note differs only by the new focus line - describeLesson
  // joins it in with a blank line either side, the same as its other
  // optional lines (context, redo, "still weak").
  assert.equal(
    withFocus.user.replace("\n\nThe tutor asked for exactly: Practise just go/went.", ""),
    without.user,
  );
});

// ---------------------------------------------------------------------------
// A group's children: their own focus, never the other child's
// ---------------------------------------------------------------------------

test("a group child's focus comes from their own attributed debrief answer, and so does their homework", async () => {
  const A = "kid-a";
  const B = "kid-b";
  // The tutor's own per-child "What should X do next?" answers, saved with
  // the shared group lesson's debrief, each under that child's own prompt id
  // (types.ts's childPromptIds) - exactly what debriefForChild attributes.
  const group = {
    ...lesson({ summary: undefined }),
    id: "grp-1",
    kind: "group",
    studentId: "tut-focus",
    debrief: [
      { promptId: `n:${A}`, text: "Repeat just go/went." },
      { promptId: `n:${B}`, text: "Repeat just buy/bought." },
    ],
  };
  const { debriefForChild } = await import("../src/lib/groupLesson.ts");
  // Each child's own summary, as the group split actually makes it: only
  // their own mistake, never the other child's word.
  const split = (studentId, covered) => ({
    ...group,
    id: `les-${studentId}`,
    kind: "lesson",
    studentId,
    groupId: group.id,
    debrief: debriefForChild(group, studentId),
    summary: { ...summary("Practise the irregular past tense generally."), covered },
  });

  const mira = student(A, "Mira Testova");
  const lio = student(B, "Lio Testov");
  const lessonA = split(A, ["go/went"]);
  const lessonB = split(B, ["buy/bought"]);
  assert.equal(lessonA.debrief.find((d) => d.promptId === "next")?.text, "Repeat just go/went.");
  assert.equal(lessonB.debrief.find((d) => d.promptId === "next")?.text, "Repeat just buy/bought.");

  games = usualGames();
  await buildExercises(lessonA, mira);
  const askA = lastBuild();
  await buildExercises(lessonB, lio);
  const askB = lastBuild();

  assert.match(askA.user, /Repeat just go\/went\./);
  assert.doesNotMatch(askA.user, /buy\/bought/);
  assert.match(askB.user, /Repeat just buy\/bought\./);
  assert.doesNotMatch(askB.user, /go\/went/);
  for (const ask of [askA, askB]) assert.equal(ask.system.includes(NAMED_FOCUS_RULES), true);
});

test("withTutorFocus: Send with the untouched pre-fill is not a tutor edit; a real change is", async () => {
  const { withTutorFocus } = await import("../src/lib/homework.ts");
  const prefill = { focus: "Practise go/went." };
  // The panel's Send posts the box's text even when the tutor never touched it.
  assert.deepEqual(withTutorFocus(prefill, "Practise go/went.  ", "T"), { focus: "Practise go/went.", focusEditedAt: undefined });
  assert.deepEqual(withTutorFocus(prefill, "Just eat/ate.", "T"), { focus: "Just eat/ate.", focusEditedAt: "T" });
  // An earlier tutor edit keeps its stamp when sent unchanged.
  assert.deepEqual(withTutorFocus({ focus: "Just eat/ate.", focusEditedAt: "E" }, "Just eat/ate.", "T"), { focus: "Just eat/ate.", focusEditedAt: "E" });
});
