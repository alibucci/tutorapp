/**
 * Homework focus (F11-T02): a tutor's debrief can name the exact thing to
 * practise, and live testing found the built games still quizzed the whole
 * lesson. The focus line already reached the prompt; the prompt's own
 * defaults ("practise the idea through many different words", "vocabulary
 * from the lesson") then widened it again. These tests hold the one rule
 * that fixes that: it is added only when a focus exists, and it changes
 * nothing when there is none. They also check that a group's two children
 * get their own focus, straight from their own attributed summary.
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
  let content = games;
  if (/"LessonSummary"/.test(system)) {
    // A stand-in summariser that only reads what its own child's lines say,
    // so the focus it writes can only come from whichever child was passed.
    const mixed = /goed/.test(user);
    const words = mixed ? "go/went" : "buy/bought";
    content = {
      covered: ["Talking about the weekend"],
      struggles: [{ what: `the ${words} mix-up`, evidence: mixed ? "I goed" : "I buyed" }],
      improvements: [],
      teachingSignals: [{ concept: words, correction: mixed ? "Went, not goed" : "Bought, not buyed" }],
      whatMatters: "One correction to practise",
      nextLesson: [],
      homeworkFocus: `Practise just ${words}.`,
      profileSignals: [],
      disagreements: [],
    };
  }
  return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(content) } }], usage: {} }), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  });
};

const { buildExercises, HOMEWORK_FOCUS_RULES } = await import("../src/lib/exercises.ts");
const { summarizeLesson } = await import("../src/lib/summarize.ts");
const { debriefForChild, linesForChild } = await import("../src/lib/groupLesson.ts");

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
  summary: summary(""),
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
// The focus narrows the games
// ---------------------------------------------------------------------------

test("a lesson with a focus sends the words it names and the rule that beats the wider defaults", async () => {
  games = usualGames();
  await buildExercises(lesson({ summary: summary("Practise just go/went and eat/ate.") }), robin);
  const asked = lastBuild();

  assert.match(asked.user, /The tutor wants them to practise: Practise just go\/went and eat\/ate\./);
  assert.equal(asked.system.includes(HOMEWORK_FOCUS_RULES), true, "the focus rules are in the system prompt");
  // They must actually override the two defaults that widened the games live.
  assert.match(asked.system, /It beats "many different words"/);
  assert.match(asked.system, /It beats "vocabulary from the lesson"/);
  assert.match(asked.system, /words the focus\s+line does not name stay out of what the learner must choose or produce/);
  // And they must not turn the focus into new teaching.
  assert.match(asked.system, /never new material/);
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
  await buildExercises(lesson({ summary: summary("Practise just go/went.") }), robin);
  const withFocus = lastBuild();

  // The rule block, and nothing else, in the system prompt.
  assert.equal(withFocus.system.replace(`\n\n${HOMEWORK_FOCUS_RULES}`, ""), without.system);
  assert.equal(without.system.includes(HOMEWORK_FOCUS_RULES), false);
  // The learner note differs only by the focus line (describeLesson already
  // wrote it before this task; the rule reads it there).
  const stripped = withFocus.user
    .split("\n")
    .filter((line) => !line.startsWith("The tutor wants them to practise:"))
    .join("\n");
  assert.equal(stripped, without.user);
});

// ---------------------------------------------------------------------------
// A group's children: their own focus, never the other child's
// ---------------------------------------------------------------------------

test("a group child's focus comes from their own attributed summary, and so does their homework", async () => {
  const A = "kid-a";
  const B = "kid-b";
  // The tutor's labels, saved with the shared group lesson after the split.
  const group = lesson({
    id: "grp-1",
    kind: "group",
    studentId: "tut-focus",
    summary: undefined,
    transcript: [
      { t: 0, text: "What did you do at the weekend?", who: "tutor" },
      { t: 1000, text: "I goed to the zoo.", who: A },
      { t: 2000, text: "Went - I went to the zoo.", who: "tutor" },
      { t: 3000, text: "I buyed a kite.", who: B },
      { t: 4000, text: "Bought - I bought a kite.", who: "tutor" },
    ],
  });
  const mira = student(A, "Mira Testova");
  const lio = student(B, "Lio Testov");
  const split = (studentId) => ({
    ...group,
    id: `les-${studentId}`,
    kind: "lesson",
    studentId,
    groupId: group.id,
    transcript: linesForChild(group.transcript, studentId),
    debrief: debriefForChild(group, studentId),
    summary: undefined,
  });

  // Each child's summary is written from their own lines only, as the group
  // split does before the ordinary one-to-one path builds their homework.
  const lessonA = split(A);
  const lessonB = split(B);
  lessonA.summary = await summarizeLesson(lessonA, mira);
  lessonB.summary = await summarizeLesson(lessonB, lio);

  const summaryAsk = (word) => [...sent].find((s) => /"LessonSummary"/.test(s.system) && s.user.includes(word));
  assert.ok(!summaryAsk("goed").user.includes("buyed"), "A's summary never sees B's mistake");
  assert.ok(!summaryAsk("buyed").user.includes("goed"), "B's summary never sees A's mistake");
  assert.equal(lessonA.summary.homeworkFocus, "Practise just go/went.");
  assert.equal(lessonB.summary.homeworkFocus, "Practise just buy/bought.");

  games = usualGames();
  await buildExercises(lessonA, mira);
  const askA = lastBuild();
  await buildExercises(lessonB, lio);
  const askB = lastBuild();

  assert.match(askA.user, /Practise just go\/went\./);
  assert.doesNotMatch(askA.user, /buy\/bought|buyed/);
  assert.match(askB.user, /Practise just buy\/bought\./);
  assert.doesNotMatch(askB.user, /go\/went|goed/);
  for (const ask of [askA, askB]) assert.equal(ask.system.includes(HOMEWORK_FOCUS_RULES), true);
});
