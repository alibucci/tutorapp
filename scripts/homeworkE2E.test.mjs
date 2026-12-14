/**
 * F11-T05: the end-to-end homework matrix.
 *
 * Every scenario the task names, run through the code that actually does the
 * work - the lesson split, the summary/parent-message/games pipeline, the send,
 * the store, the assignment read model, the marking, the schedule and the
 * notice channels - against a real temp store and a stubbed model. Fictional
 * learners only. No model is called, no key is needed, nothing is sent.
 *
 * Scenarios: mixed group lessons, missing skill attribution, skipped lesson
 * content, assisted retries and alternate accepted answers, invalid/empty
 * activity, partial generation, delivery failure, duplicate debrief,
 * rescheduling, corrected evidence, expired/rotated access, tenant isolation,
 * privacy, the cost baseline, and legacy/pilot compatibility.
 *
 * Two notes on what is deliberately NOT claimed here:
 * - Latency is not measured: a number timed around this stub would be the
 *   stub's, not the model's. The live measurement plan is the F11-T05 report's
 *   open item; no real model or message call is made by this file.
 * - "Delivery" for a child is in-app (the homework appears on their page). The
 *   external channels are the tutor's notices; a failure there must never be
 *   reported or recorded as the homework being sent.
 *
 * Run with:
 *   node --import ./scripts/ts-resolve.mjs --test scripts/homeworkE2E.test.mjs
 */
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, test } from "node:test";

// The store writes under process.cwd()/data, so this must happen before any
// module that reads a path at import time is loaded.
const ROOT = mkdtempSync(path.join(tmpdir(), "aloudli-homework-e2e-"));
process.chdir(ROOT);
process.env.DEEPSEEK_API_KEY = "test-only";
delete process.env.RESEND_API_KEY;
delete process.env.TELEGRAM_BOT_TOKEN;
delete process.env.AGENCY_TENANTS;
delete process.env.LEARNING_TUTORS;

const AT = "2026-12-06T10:00:00.000Z";
const LATER = "2026-12-06T11:00:00.000Z";
const TUTOR_NAME = "TEST Homework Tutor (fictional)";
const CHILD_NAME = "Zara Testling";
const PRIVATE_NOTE = "PRIVATE-TUTOR-NOTE-MUST-NEVER-REACH-A-MODEL";
const SAID_MARKER = "PIANO-WAS-LOUD-TOO";

// ---------------------------------------------------------------------------
// The model stub
// ---------------------------------------------------------------------------

/** Every model call made: body, system, user, full messages, model. */
let modelCalls = [];
/** Every non-DeepSeek network attempt (Telegram, Resend, or an invented one). */
let outbound = [];
/** What the next homework build answers; null for the default three games. */
let nextGames = null;
/** Optional fn({ body, system, user, index }) -> Response|undefined. */
let fault = null;

const json = (content, usage = { prompt_tokens: 2000, completion_tokens: 500 }) =>
  new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(content) } }], usage }), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  });

const MODEL_FAILURE = () =>
  new Response(JSON.stringify({ error: { message: "test-only model failure" } }), {
    status: 500,
    headers: { "Content-Type": "application/json" },
  });

/** The three games the usual nine-year-old profile gets. */
const DEFAULT_GAMES = () => ({
  topic: "Past simple",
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

/** What the extra-homework planner answers. */
const PLAN = {
  kinds: ["choose", "build"],
  numbers: {
    only: false,
    add: false,
    subtract: false,
    multiply: false,
    divide: false,
    upTo: 100,
    tables: [],
    counting: false,
    countTo: 20,
    countBy: [],
    topic: "Past simple",
    chooseTitle: "Yesterday",
    buildTitle: "In order",
    catchTitle: "What already happened",
  },
};

/** The focus the stub writes, taken from the lines it was given. */
function focusFrom(user) {
  if (/\bbuyed\b/.test(user)) return "Practise just buy/bought.";
  if (/\bgoed\b/.test(user)) return "Practise just go/went.";
  return "Practise just go/went.";
}

function summaryContent(user) {
  const buy = /\bbuyed\b/.test(user);
  const go = !buy && /\bgoed\b/.test(user);
  return {
    covered: [go ? "go/went" : buy ? "buy/bought" : "Past simple"],
    struggles: [{ what: "past forms", evidence: go ? "I goed" : buy ? "I buyed" : "I goed" }],
    improvements: [],
    teachingSignals: buy
      ? [{ concept: "buy/bought", correction: "Bought, not buyed" }]
      : [{ concept: "go/went", correction: "Went, not goed" }],
    whatMatters: "Past forms",
    nextLesson: [],
    homeworkFocus: focusFrom(user),
    profileSignals: [],
    disagreements: /\bwrong-again\b/.test(user)
      ? [{ what: "go/went", debrief: "said it was solid", lesson: "still said goed" }]
      : [],
  };
}

function replyFor(system, user) {
  if (/"SpeakerLabels"/.test(system)) {
    const lines = user.split("\n").filter(Boolean);
    return json({ labels: lines.map((_, i) => ({ index: i, speaker: i % 2 ? "student" : "tutor" })) });
  }
  if (/"LessonSummary"/.test(system)) return json(summaryContent(user));
  if (/"ParentMessage"/.test(system)) return json({ en: "A short message about the lesson.", zh: "一条关于这节课的短消息。" });
  if (/"Translation"/.test(system)) return json({ zh: "一条关于这节课的短消息。" });
  if (/"Plan"/.test(system)) return json(PLAN);
  if (/"Homework"/.test(system)) return json(nextGames ?? DEFAULT_GAMES());
  return json({});
}

globalThis.fetch = async (url, init) => {
  const href = String(url);
  const bodyText = String(init?.body ?? "{}");
  if (!href.includes("api.deepseek.com")) {
    const body = (() => {
      try {
        return JSON.parse(bodyText);
      } catch {
        return {};
      }
    })();
    outbound.push({ url: href, body });
    if (href.includes("api.telegram.org")) {
      // Telegram answers 200 with ok:false when it will not take the message.
      return new Response(JSON.stringify({ ok: false, description: "test-only telegram is down" }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }
    if (href.includes("api.resend.com")) {
      return new Response(JSON.stringify({ message: "test-only email is down" }), {
        status: 503,
        headers: { "Content-Type": "application/json" },
      });
    }
    // Anything else would be a channel the homework must not have.
    return new Response("{}", { status: 599 });
  }

  const body = JSON.parse(bodyText || "{}");
  const system = body.messages?.[0]?.content ?? "";
  const user = body.messages?.[1]?.content ?? "";
  modelCalls.push({ body, system, user, messages: body.messages, model: body.model });
  if (fault) {
    const answer = await fault({ body, system, user, index: modelCalls.length });
    if (answer) return answer;
  }
  return replyFor(system, user);
};

// ---------------------------------------------------------------------------
// The app
// ---------------------------------------------------------------------------

const store = await import("../src/lib/store.ts");
const { assignmentOf, reopened } = await import("../src/lib/assignment.ts");
const {
  autoApplies,
  buildApplies,
  buildGamesOnce,
  markSent,
  runAutoHomework,
  summarizeOnce,
} = await import("../src/lib/autoHomework.ts");
const { buildExercisesChecked } = await import("../src/lib/exercises.ts");
const { trackExercises } = await import("../src/lib/autoHomework.ts");
const { costOf, summariseUsage } = await import("../src/lib/usageCost.ts");
const { readUsage } = await import("../src/lib/usage.ts");
const { complete } = await import("../src/lib/llm.ts");
const { summarizeLesson } = await import("../src/lib/summarize.ts");
const { markRound } = await import("../src/lib/marking.ts");
const { resultScore, homeworkDone } = await import("../src/lib/homework.ts");
const { homeworkViewer, unavailableReason } = await import("../src/lib/accessRules.ts");
const { owns } = await import("../src/lib/access.ts");
const { backgroundRecordOpen } = await import("../src/lib/agency.ts");
const { sendEmail, canEmail } = await import("../src/lib/email.ts");
const { notify, canNotify } = await import("../src/lib/telegram.ts");
const { noticeReviewWaiting } = await import("../src/lib/notices.ts");
const { whyCannotMove } = await import("../src/lib/moveLesson.ts");
const { nextSlot, latestSlot, decide } = await import("../src/lib/schedule.ts");
const { deleteLessonForever } = await import("../src/lib/deleteRun.ts");
const { pilotWeek, pilotReport } = await import("../src/lib/pilot.ts");
const { weekBounds } = await import("../src/lib/week.ts");
const { linesForChild, debriefForChild } = await import("../src/lib/groupLesson.ts");
const { childPromptIds, GROUP_PROMPT } = await import("../src/lib/types.ts");
const { GENESIS } = await import("../src/content/christianity/genesis.ts");
const { CHARACTER_CARDS } = await import("../src/content/character/cards.ts");
const { characterGoal } = await import("../src/lib/character.ts");

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

let made = 0;

async function makeTutor(over = {}) {
  return store.createTutor({
    email: `e2e-tutor-${++made}@example.test`,
    name: TUTOR_NAME,
    passwordHash: "not-a-real-password",
    ...over,
  });
}

const PROFILE = { age: 9, level: "beginner", goal: "school", interests: "dinosaurs" };

async function makeStudent(tutorId, over = {}) {
  const created = await store.createStudent(over.name ?? CHILD_NAME, tutorId);
  return store.updateStudent(created.id, {
    profile: PROFILE,
    ...over,
  });
}

/** Create a lesson, then apply fields createLesson does not take (summary, planCheck...). */
async function makeLesson(studentId, { patch = {}, ...input } = {}) {
  const lesson = await store.createLesson({
    title: "Weekend stories",
    mode: "online",
    capture: "tutor",
    language: "en",
    studentId,
    ...input,
  });
  if (Object.keys(patch).length) await store.updateLesson(lesson.id, patch);
  return store.getLesson(lesson.id);
}

const summaryOf = (focus = "Practise just go/went.") => ({
  covered: ["go/went", "eat/ate"],
  struggles: [{ what: "past forms", evidence: "I goed" }],
  improvements: [],
  teachingSignals: [{ concept: "go/went", correction: "Went, not goed" }],
  whatMatters: "Past forms",
  nextLesson: [],
  homeworkFocus: focus,
  generatedAt: AT,
  model: "stub",
});

const chooseGame = (skillIds) => ({
  kind: "choose",
  title: "Yesterday",
  topic: "Past simple",
  rounds: [
    { sentence: "Yesterday I ___ home.", options: ["went", "go", "goes"], answer: 0, why: "Yesterday is over." },
    { sentence: "Last week we ___ a film.", options: ["saw", "see", "sees"], answer: 0, why: "Last week is over." },
    { sentence: "This morning she ___ toast.", options: ["ate", "eat", "eats"], answer: 0, why: "This morning is over." },
  ],
  ...(skillIds ? { skillIds } : {}),
});

const repeatExercise = (sentence = "I went to the park yesterday") => ({
  kind: "repeat",
  title: "Say it back",
  topic: "Past simple",
  rounds: [{ sentence, tip: "Say the whole line." }],
});

async function waitFor(check, ms = 2000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await check()) return true;
    await new Promise((r) => setTimeout(r, 10));
  }
  return false;
}

const callsFor = (name) => modelCalls.filter((c) => new RegExp(`"${name}"`).test(c.system));

afterEach(() => {
  modelCalls = [];
  outbound = [];
  nextGames = null;
  fault = null;
  delete process.env.RESEND_API_KEY;
  delete process.env.TELEGRAM_BOT_TOKEN;
  delete process.env.AGENCY_TENANTS;
  delete process.env.LEARNING_TUTORS;
});

// ---------------------------------------------------------------------------
// 1. Mixed group lessons: each child one homework, the group none
// ---------------------------------------------------------------------------

test("a group lesson is split per child; each child gets exactly one homework and the group none", async () => {
  const tutor = await makeTutor();
  const a = await makeStudent(tutor.id, { name: "Mira Testova" });
  const b = await makeStudent(tutor.id, { name: "Lio Testov" });

  const group = await makeLesson(a.id, {
    kind: "group",
    groupStudentIds: [a.id, b.id],
    capture: "tutor",
    endedAt: AT,
    transcript: [
      { t: 0, text: "What did you do at the weekend?", who: "tutor" },
      { t: 1000, text: "I goed to the zoo.", who: a.id },
      { t: 2000, text: "Went - I went to the zoo.", who: "tutor" },
      { t: 3000, text: "I buyed a kite.", who: b.id },
      { t: 4000, text: "Bought - I bought a kite.", who: "tutor" },
    ],
    debrief: [
      { promptId: childPromptIds(a.id).worked, text: "Mira worked on past forms", source: "said" },
      { promptId: childPromptIds(a.id).hard, text: "irregular verbs", source: "corrected" },
      { promptId: childPromptIds(a.id).next, text: "more stories" },
      { promptId: childPromptIds(b.id).worked, text: "Lio worked on past forms", source: "said" },
      { promptId: childPromptIds(b.id).hard, text: "irregular verbs", source: "typed" },
      { promptId: childPromptIds(b.id).next, text: "more stories" },
      { promptId: GROUP_PROMPT.id, text: "someone kept saying goed", source: "said" },
    ],
  });

  // The split route's own code, done here directly so no request/cookie is needed.
  const children = [];
  for (const child of [a, b]) {
    children.push(
      await makeLesson(child.id, {
        groupId: group.id,
        capture: "tutor",
        endedAt: AT,
        transcript: linesForChild(group.transcript, child.id),
        debrief: debriefForChild(group, child.id),
      }),
    );
  }
  await store.updateLesson(group.id, { groupLessonIds: children.map((l) => l.id) });

  // Each child's lines are theirs alone: no sibling's mistake, no sibling's name.
  assert.doesNotMatch(JSON.stringify(children[0].transcript), /buyed|Lio/);
  assert.doesNotMatch(JSON.stringify(children[1].transcript), /goed|Mira/);

  // The group is not an assignment, is never built or sent, and is not a child lesson.
  assert.equal(assignmentOf(group), null);
  assert.equal(buildApplies(group, a), false);
  assert.equal(autoApplies(group, a), false);
  assert.equal((await store.listLessons(a.id)).some((l) => l.id === group.id), false);

  const before = modelCalls.length;
  const groupRun = await runAutoHomework(group.id);
  assert.equal(groupRun.ok, true);
  assert.equal(groupRun.value, undefined);
  assert.equal(modelCalls.length, before, "the group lesson made no model call");
  assert.equal((await store.getLesson(group.id)).homework, undefined);

  // Each child's ordinary pipeline: their own summary, their own games, one send.
  for (const child of children) {
    const run = await runAutoHomework(child.id);
    assert.equal(run.ok, true, `pipeline for ${child.studentId}`);
  }
  const aLesson = await store.getLesson(children[0].id);
  const bLesson = await store.getLesson(children[1].id);
  assert.ok(aLesson.homework.sentAt && bLesson.homework.sentAt, "each child's homework went out once");
  assert.ok(aLesson.homework.exercises.length > 0 && bLesson.homework.exercises.length > 0);
  assert.equal(assignmentOf(aLesson).status, "assigned");
  assert.equal(assignmentOf(bLesson).status, "assigned");

  // No double count: two sent homeworks in all, one per child, the group none.
  const sentForA = (await store.listLessons(a.id)).filter((l) => l.homework?.sentAt);
  const sentForB = (await store.listLessons(b.id)).filter((l) => l.homework?.sentAt);
  assert.equal(sentForA.length, 1);
  assert.equal(sentForB.length, 1);
  assert.equal(sentForA[0].id, children[0].id);
  assert.equal(sentForB[0].id, children[1].id);

  // Their homework prompts are built from their own lines only.
  const asks = callsFor("Homework");
  assert.equal(asks.length, 2);
  const askA = asks.find((c) => /go\/went/.test(c.user));
  const askB = asks.find((c) => /buy\/bought/.test(c.user));
  assert.ok(askA && askB, "each child's focus reached their own build");
  assert.doesNotMatch(askA.user, /buy\/bought|buyed|Lio/);
  assert.doesNotMatch(askB.user, /go\/went|goed|Mira/);
});

// ---------------------------------------------------------------------------
// 2. Missing skill attribution: no honest attribution, no invented link
// ---------------------------------------------------------------------------

test("a game with no honest skill attribution is left unlinked, not guessed", async () => {
  const tutor = await makeTutor();
  const student = await makeStudent(tutor.id, {
    skills: [
      { id: "sk-past", topic: "Past simple", status: "improving", note: "went", firstSeen: AT, lastSeen: AT, lessonIds: [], evidence: [] },
      { id: "sk-order", topic: "Word order", status: "improving", note: "questions", firstSeen: AT, lastSeen: AT, lessonIds: [], evidence: [] },
    ],
  });
  const practice = await makeLesson(student.id, { kind: "practice", request: "Past tense", endedAt: AT });

  const linkedOf = (games) => {
    nextGames = games;
    return buildExercisesChecked(practice, student);
  };

  // Two skills named for one game: the model wrote the whole list again. One
  // game is not evidence for both, so it keeps neither.
  let built = await linkedOf({ ...DEFAULT_GAMES(), skill_ids: ["sk-past", "sk-order"], chooseSkill: "sk-past sk-order", buildSkill: "sk-past" });
  assert.equal(built.exercises.find((e) => e.kind === "choose").skillIds, undefined);
  assert.deepEqual(built.exercises.find((e) => e.kind === "build").skillIds, ["sk-past"]);

  // Nothing named: no attribution rather than a guess from the topic.
  built = await linkedOf({ ...DEFAULT_GAMES(), skill_ids: [], chooseSkill: "", buildSkill: "" });
  assert.equal(built.exercises.find((e) => e.kind === "choose").skillIds, undefined);
  assert.equal(built.exercises.find((e) => e.kind === "build").skillIds, undefined);

  // An id that is not this learner's is dropped, not trusted; if one real id
  // is left beside it, that one is still honest attribution.
  built = await linkedOf({ ...DEFAULT_GAMES(), chooseSkill: "sk-ghost", buildSkill: "sk-ghost sk-past" });
  assert.equal(built.exercises.find((e) => e.kind === "choose").skillIds, undefined);
  assert.deepEqual(built.exercises.find((e) => e.kind === "build").skillIds, ["sk-past"]);

  // One id, in the learner's list: linked, exactly once.
  built = await linkedOf({ ...DEFAULT_GAMES(), chooseSkill: "sk-past", buildSkill: "sk-order" });
  assert.deepEqual(built.exercises.find((e) => e.kind === "choose").skillIds, ["sk-past"]);
  assert.deepEqual(built.exercises.find((e) => e.kind === "build").skillIds, ["sk-order"]);
});

// ---------------------------------------------------------------------------
// 3. Skipped lesson content: homework reflects what the lesson reached
// ---------------------------------------------------------------------------

test("a story the lesson mostly skipped builds no story homework; one it reached does", () => {
  const card = GENESIS.find((c) => c.approved);
  assert.ok(card, "an approved story card exists");
  const facts = card.facts.filter((f) => !f.frame).map((f) => f.say);
  assert.ok(facts.length >= 3);
  const lesson = (missed) => ({
    id: "les-story",
    planCard: { planId: "p", cardId: "c", storyId: card.id },
    planCheck: { done: [], partial: [], missed, at: AT },
  });

  // Most facts never taught: no homework about them.
  const mostlySkipped = trackExercises(lesson(facts.slice(0, facts.length - 1)));
  assert.equal(mostlySkipped.exercises.length, 0);

  // The lesson reached most of the story: the story's own games are built.
  const reached = trackExercises(lesson(facts.slice(0, 1)));
  assert.ok(reached.exercises.length > 0);
  assert.ok(reached.exercises.every((e) => ["questions", "recall", "order", "kindness"].includes(e.kind)));
});

test("a Character card proves the lesson reached its goal, or builds nothing about it", () => {
  const card = CHARACTER_CARDS[0];
  const lesson = (missed) => ({
    id: "les-character",
    planCard: { planId: "p", cardId: "c", characterId: card.id },
    planCheck: { done: [], partial: [], missed, at: AT },
  });

  // The card's goal point was skipped: no homework about a scenario not taught.
  const skipped = trackExercises(lesson([characterGoal(card)]));
  assert.equal(skipped.exercises.length, 0);
  assert.equal(skipped.read, undefined);

  // The goal was reached: its games, and the unscored reflection read.
  const reached = trackExercises(lesson([]));
  assert.ok(reached.exercises.length > 0);
  assert.ok(reached.read, "the Character read is offered with its games");
});

// ---------------------------------------------------------------------------
// 3b. A group child's story homework must read the group's plan check
// ---------------------------------------------------------------------------

test("a group child's story homework uses the group's plan check, and skipped content stays out", async () => {
  const tutor = await makeTutor();
  const student = await makeStudent(tutor.id);
  const card = GENESIS.find((c) => c.approved);
  const facts = card.facts.filter((f) => !f.frame).map((f) => f.say);
  const planCard = { planId: "p1", cardId: "c1", storyId: card.id };

  const splitChild = async (missed) => {
    const group = await makeLesson(student.id, {
      kind: "group",
      groupStudentIds: [student.id],
      endedAt: AT,
      planCard,
      transcript: [{ t: 0, text: "Today we read the story.", who: "tutor" }],
      debrief: [{ promptId: "covered", text: "the story", source: "said" }],
      patch: { planCheck: { done: [], partial: [], missed, at: AT } },
    });
    return makeLesson(student.id, {
      groupId: group.id,
      endedAt: AT,
      planCard,
      transcript: [{ t: 0, text: "Today we read the story." }],
      debrief: [{ promptId: "struggled", text: "the order of events" }],
    });
  };

  // The group's check says the story was reached: its questions belong in the
  // child's homework, and the story still waits for the tutor's send.
  const reached = await splitChild(facts.slice(0, 1));
  const run = await runAutoHomework(reached.id);
  assert.equal(run.ok, true);
  const built = await store.getLesson(reached.id);
  const kinds = built.homework.exercises.map((e) => e.kind);
  assert.ok(kinds.includes("questions") && kinds.includes("order"), `story games reached the child (got ${kinds})`);
  assert.equal(built.homework.sentAt, undefined, "a story is still held for the tutor");

  // The group's check says most of it was skipped: no story homework.
  const skipped = await splitChild(facts.slice(0, facts.length - 1));
  const skippedRun = await runAutoHomework(skipped.id);
  assert.equal(skippedRun.ok, true);
  const skippedLesson = await store.getLesson(skipped.id);
  const skippedKinds = skippedLesson.homework.exercises.map((e) => e.kind);
  assert.ok(!skippedKinds.includes("questions") && !skippedKinds.includes("order"));
});

// ---------------------------------------------------------------------------
// 3c. Missing attribution: a line nobody owns belongs to no child
// ---------------------------------------------------------------------------

test("an unlabelled line and the group answer reach no child's lesson", () => {
  const a = "kid-a";
  const b = "kid-b";
  const transcript = [
    { t: 0, text: "What did you do at the weekend?", who: "tutor" },
    { t: 1000, text: "I goed to the zoo.", who: a },
    { t: 2000, text: "SOMEBODY-MUMBLED-THIS", who: "unknown" },
    { t: 3000, text: "Bought - I bought a kite.", who: "tutor" },
    { t: 4000, text: "I buyed a kite.", who: b },
  ];

  const forA = linesForChild(transcript, a);
  const forB = linesForChild(transcript, b);
  assert.doesNotMatch(JSON.stringify(forA), /SOMEBODY-MUMBLED-THIS|buyed/);
  assert.doesNotMatch(JSON.stringify(forB), /SOMEBODY-MUMBLED-THIS|goed/);
  assert.match(JSON.stringify(forA), /goed/);
  assert.match(JSON.stringify(forB), /buyed/);

  const group = {
    debrief: [
      { promptId: childPromptIds(a).hard, text: "A's own struggle", source: "said" },
      { promptId: childPromptIds(b).hard, text: "B's own struggle", source: "said" },
      { promptId: GROUP_PROMPT.id, text: "GROUP-ONLY-SECRET", source: "said" },
    ],
  };
  for (const child of [a, b]) {
    const answers = debriefForChild(group, child);
    assert.doesNotMatch(JSON.stringify(answers), /GROUP-ONLY-SECRET/);
    assert.doesNotMatch(JSON.stringify(answers), child === a ? /B's own struggle/ : /A's own struggle/);
    assert.match(JSON.stringify(answers), child === a ? /A's own struggle/ : /B's own struggle/);
  }
});

// ---------------------------------------------------------------------------
// 4. Assisted retries: the validation error is fed back, the fallback asked
// ---------------------------------------------------------------------------

test("a call whose answer is the wrong shape is retried with the reason fed back", async () => {
  const tutor = await makeTutor();
  const student = await makeStudent(tutor.id);
  const lesson = {
    id: "les-retry",
    title: "Weekend stories",
    studentId: student.id,
    mode: "online",
    capture: "tutor",
    language: "en",
    createdAt: AT,
    transcript: [{ t: 0, text: "I goed to the zoo." }],
    debrief: [{ promptId: "struggled", text: "past forms" }],
    debriefTranscript: [],
    interruptions: [],
  };
  let first = true;
  fault = ({ system }) => {
    if (first && /"LessonSummary"/.test(system)) {
      first = false;
      // Parses as JSON, but is not the shape asked for.
      return json({});
    }
  };

  const summary = await summarizeLesson(lesson, student);
  assert.match(summary.homeworkFocus, /go\/went/);
  const asks = callsFor("LessonSummary");
  assert.equal(asks.length, 2, "one retry, not a loop");
  assert.match(JSON.stringify(asks[1].messages), /did not match the schema/);
  assert.match(JSON.stringify(asks[1].messages), /covered: Invalid input/);
});

test("a model that is busy is answered by the fallback model instead", async () => {
  const tutor = await makeTutor();
  const student = await makeStudent(tutor.id);
  const lesson = {
    id: "les-fallback",
    title: "Weekend stories",
    studentId: student.id,
    mode: "online",
    capture: "tutor",
    language: "en",
    createdAt: AT,
    transcript: [{ t: 0, text: "I goed to the zoo." }],
    debrief: [{ promptId: "struggled", text: "past forms" }],
    debriefTranscript: [],
    interruptions: [],
  };
  fault = ({ body }) => (body.model === "deepseek-v4-pro" ? MODEL_FAILURE() : undefined);

  const summary = await summarizeLesson(lesson, student);
  assert.match(summary.homeworkFocus, /go\/went/);
  const models = callsFor("LessonSummary").map((c) => c.model);
  assert.deepEqual(models, ["deepseek-v4-pro", "deepseek-flash"], "the fallback was asked");
});

// ---------------------------------------------------------------------------
// 5. Alternate accepted answers, and what is not an answer at all
// ---------------------------------------------------------------------------

test("spoken answers: a near miss and an extra word count; a different sentence does not", () => {
  const repeat = repeatExercise("I went to the park yesterday");
  const right = (said) => markRound(repeat, 0, said).right;

  assert.equal(right("I went to the park yesterday"), true, "exact");
  assert.equal(right("i went to the park yesterday"), true, "recogniser case");
  assert.equal(right("I went to the park today"), true, "one misheard word in order still counts");
  assert.equal(right("I went to the park yesterday yeah"), true, "a small extra word is allowed");
  assert.equal(right("I goed to the park yesterday"), true, "the recogniser cannot know the grammar");
  assert.equal(right("The dog is sleeping"), false, "nothing of the target came back");
  assert.equal(right("I went to the park yesterday and then I went to the shops and the cinema and home"), false, "padded past the allowance");

  // Nothing heard is a skip, not a wrong answer, and never lowers a score.
  const silence = markRound(repeat, 0, "");
  assert.equal(silence.skipped, true);
  assert.equal(resultScore({ kind: "repeat", topic: "t", right: 0, total: 1, rounds: [silence] }).total, 0);

  const speak = { kind: "speak", title: "You", topic: "t", rounds: [{ question: "What did you do?", example: "I played." }] };
  assert.equal(markRound(speak, 0, "I played with my dog").right, true, "a few words of their own");
  assert.equal(markRound(speak, 0, "yes").right, false, "not an answer");
});

test("invalid activity is refused: no verdict for a reply the game could not make", () => {
  const choose = chooseGame();
  const build = { kind: "build", title: "Order", topic: "t", rounds: [{ answer: ["I", "went", "home"], why: "Who then what." }] };
  const catchGame = { kind: "catch", title: "Catch", topic: "t", rule: "Keep it", rounds: [{ word: "went", keep: true }] };
  const words = { kind: "words", title: "Words", topic: "t", rounds: [{ meaning: "m", options: ["a", "b", "c"], answer: 0, why: "w" }] };
  const order = { kind: "order", title: "Order", topic: "t", rounds: [{ events: ["a", "b", "c"], why: "w" }] };

  assert.equal(markRound(choose, 0, "0"), null, "a string is not an option index");
  assert.equal(markRound(choose, 9, 0), null, "no such round");
  assert.equal(markRound(build, 0, "I went home"), null, "a sentence is not a word list");
  assert.equal(markRound(words, 0, null), null);
  assert.equal(markRound(order, 0, "a b c"), null);
  assert.equal(markRound(catchGame, 0, "keep"), null, "not a boolean");
  assert.equal(markRound(repeatExercise(), 0, null), null);
  assert.equal(markRound({ kind: "invented", title: "t", topic: "t", rounds: [] }, 0, 0), null);

  // An empty homework has nothing to send, so it is not marked sent.
  const empty = markSent({ id: "l", studentId: "s", createdAt: AT, homework: { focus: "" } }, { profile: PROFILE }, true);
  assert.ok("error" in empty);
  assert.equal(empty.status, 400);
  assert.equal(empty.homework?.sentAt, undefined);
});

// ---------------------------------------------------------------------------
// 6. Partial generation: nothing half-written, nothing falsely sent
// ---------------------------------------------------------------------------

test("a model failure mid-build leaves the summary but no homework, and a retry sends once", async () => {
  const tutor = await makeTutor();
  const student = await makeStudent(tutor.id);
  const lesson = await makeLesson(student.id, {
    endedAt: AT,
    transcript: [{ t: 0, text: "I goed to the zoo with my sister." }],
    debrief: [{ promptId: "struggled", text: "past forms", source: "said" }],
  });

  fault = ({ system }) => (/"Homework"/.test(system) ? MODEL_FAILURE() : undefined);
  const failed = await runAutoHomework(lesson.id);
  assert.equal(failed.ok, false);
  assert.equal(failed.status, 502);

  const afterFailure = await store.getLesson(lesson.id);
  assert.ok(afterFailure.summary, "the summary that did succeed is kept");
  assert.equal(afterFailure.homework, undefined, "no half a set of games is stored");
  assert.equal(afterFailure.autoFailed.error, "DeepSeek 500: test-only model failure");
  assert.equal(assignmentOf(afterFailure).status, "failed");

  // The tutor's retry (or the next run) builds and sends exactly once.
  fault = null;
  const retried = await runAutoHomework(lesson.id);
  assert.equal(retried.ok, true);
  const sent = await store.getLesson(lesson.id);
  assert.ok(sent.homework.sentAt);
  assert.equal(sent.homework.exercises.length, 3);
  assert.equal(sent.autoFailed, undefined, "the failure is cleared by the successful run");
  assert.equal(assignmentOf(sent).status, "assigned");

  const before = modelCalls.length;
  await runAutoHomework(lesson.id);
  assert.equal(modelCalls.length, before, "a sent homework is never rebuilt by the pipeline");
  assert.equal((await store.getLesson(lesson.id)).homework.exercises.length, 3);
});

// ---------------------------------------------------------------------------
// 7. Duplicate debrief: one summary, one parent message, one send
// ---------------------------------------------------------------------------

test("the same debrief saved twice sends nothing twice", async () => {
  const tutor = await makeTutor();
  const student = await makeStudent(tutor.id);
  const lesson = await makeLesson(student.id, {
    endedAt: AT,
    transcript: [{ t: 0, text: "I goed to the zoo." }],
    debrief: [{ promptId: "struggled", text: "past forms", source: "said" }],
  });

  const [first, second] = await Promise.all([runAutoHomework(lesson.id), runAutoHomework(lesson.id)]);
  assert.equal(first.ok && second.ok, true);
  const once = await store.getLesson(lesson.id);
  assert.ok(once.homework.sentAt);
  assert.equal(callsFor("LessonSummary").length, 1, "two joins of one run, one summary");
  assert.equal(callsFor("ParentMessage").length, 1);
  assert.equal(callsFor("Homework").length, 1);

  // The debrief is saved whole again, as the check screen does (never appended).
  await store.updateLesson(lesson.id, (current) => ({
    debrief: current.debrief.map((a) => ({ ...a })),
    debriefAt: LATER,
  }));
  const before = modelCalls.length;
  await runAutoHomework(lesson.id);
  await runAutoHomework(lesson.id);
  const after = await store.getLesson(lesson.id);
  assert.equal(modelCalls.length, before, "no model call for a debrief already handled");
  assert.equal(after.homework.sentAt, once.homework.sentAt);
  assert.deepEqual(after.homework.exercises, once.homework.exercises);
  assert.equal(after.debrief.length, 1);
});

test("summarizeOnce joins a run already in progress instead of paying twice", async () => {
  const tutor = await makeTutor();
  const student = await makeStudent(tutor.id);
  const lesson = await makeLesson(student.id, {
    endedAt: AT,
    transcript: [{ t: 0, text: "I goed to the zoo." }],
    debrief: [{ promptId: "struggled", text: "past forms" }],
  });
  const [a, b] = await Promise.all([
    summarizeOnce(lesson.id, lesson, student),
    summarizeOnce(lesson.id, lesson, student),
  ]);
  assert.equal(a.ok && b.ok, true);
  assert.equal(callsFor("LessonSummary").length, 1);
  assert.equal(callsFor("ParentMessage").length, 1);
});

// ---------------------------------------------------------------------------
// 8. Invalid output, as opposed to a network failure: still no partial set
// ---------------------------------------------------------------------------

test("a model that twice answers with unusable games stores no homework and says why", async () => {
  const tutor = await makeTutor();
  const student = await makeStudent(tutor.id);
  const lesson = await makeLesson(student.id, {
    endedAt: AT,
    transcript: [{ t: 0, text: "I goed to the zoo." }],
    debrief: [{ promptId: "struggled", text: "past forms" }],
  });

  const unusable = {
    topic: "Past simple",
    skill_ids: [],
    chooseTitle: "Yesterday",
    choose: [{ sentence: "Yesterday I ___ home.", options: ["went", "go", "goes"], answer: 0, why: "w" }],
    buildTitle: "In order",
    build: [{ answer: ["I", "went", "home"], why: "w" }],
    catchTitle: "What already happened",
    catchRule: "Keep the things that already happened",
    catchWords: [{ word: "went", keep: true }],
  };
  fault = ({ system }) => (/"Homework"/.test(system) ? json(unusable) : undefined);

  const result = await runAutoHomework(lesson.id);
  assert.equal(result.ok, false);
  assert.equal(result.status, 502);
  assert.equal(callsFor("Homework").length, 2, "the one retry models.ts allows, then stop");
  const saved = await store.getLesson(lesson.id);
  assert.equal(saved.homework, undefined, "one short choose round is not a homework");
  assert.match(saved.autoFailed.error, /could not produce valid output/i);
  assert.equal(assignmentOf(saved).status, "failed");
});

// ---------------------------------------------------------------------------
// 9. Delivery failure: channels unavailable, never a false "sent"
// ---------------------------------------------------------------------------

test("email and Telegram that are off or down fail quietly and never mark anything sent", async () => {
  const tutor = await makeTutor();
  const student = await makeStudent(tutor.id);
  await store.updateTutor(tutor.id, {
    telegram: { chatId: "9000001", name: TUTOR_NAME, linkedAt: AT },
    noticeEmail: { address: "tutor@fictional-tutor.cn", confirmedAt: AT },
  });
  const lesson = await makeLesson(student.id, {
    endedAt: AT,
    transcript: [{ t: 0, text: "I goed to the zoo." }],
    debrief: [{ promptId: "struggled", text: "past forms" }],
  });
  const review = await makeLesson(student.id, {
    kind: "practice",
    request: "Past tense",
    patch: { homework: { focus: "Past tense", exercises: [chooseGame()] } },
  });

  // No keys at all: the features do not exist, and nothing is attempted.
  assert.equal(canEmail(), false);
  assert.equal(await sendEmail({ to: "tutor@fictional-tutor.cn", subject: "s", text: "t", html: "<p>t</p>" }), false);
  await notify("9000001", "hello");
  assert.equal(outbound.length, 0, "no channel attempted without a key");

  // Configured but down: both report failure, neither throws.
  process.env.RESEND_API_KEY = "test-only-resend";
  process.env.TELEGRAM_BOT_TOKEN = "test-only-bot";
  assert.equal(canEmail(), true);
  assert.equal(await sendEmail({ to: "tutor@fictional-tutor.cn", subject: "s", text: "t", html: "<p>t</p>" }), false);
  await notify("9000001", "hello");
  assert.equal(outbound.length, 2, "both channels were tried");
  assert.equal(outbound.filter((o) => o.url.includes("api.resend.com")).length, 1);
  assert.equal(outbound.filter((o) => o.url.includes("api.telegram.org")).length, 1);

  // A waiting-review notice whose channels are down: the review is not sent.
  outbound = [];
  await noticeReviewWaiting(review);
  const waiting = await store.getLesson(review.id);
  assert.equal(waiting.homework.sentAt, undefined, "a notice failure never sends the homework");
  assert.equal(waiting.parentMessage, undefined, "and writes no parent message");
  assert.equal(outbound.length, 2, "both configured channels were tried");

  // The pipeline's send is a separate, deliberate step: it still marks sent
  // exactly once even while both notice channels are down.
  const run = await runAutoHomework(lesson.id);
  assert.equal(run.ok, true);
  const sent = await store.getLesson(lesson.id);
  assert.ok(sent.homework.sentAt);
  assert.equal(sent.homework.sentAt, (await store.getLesson(lesson.id)).homework.sentAt);
  // The notice is fire-and-forget and only goes out for a homework just finished.
  assert.equal(sent.homework.results, undefined);
  assert.equal(sent.parentMessage.copiedAt, undefined, "the parent message is only ever copied by the tutor");
});

// ---------------------------------------------------------------------------
// 10. Rescheduling: a move or a changed timetable never duplicates an assignment
// ---------------------------------------------------------------------------

test("a lesson with homework out cannot be moved to another child; one not yet out can", () => {
  const base = { id: "l1", kind: "lesson", createdAt: AT, endedAt: AT };
  const sent = { ...base, homework: { focus: "", exercises: [chooseGame()], sentAt: AT } };
  assert.match(whyCannotMove(sent, "Zara", []), /homework has gone/);

  const done = {
    ...base,
    homework: { focus: "", exercises: [chooseGame()], sentAt: AT, results: [{ kind: "choose", topic: "t", right: 3, total: 3, finishedAt: AT }] },
  };
  assert.match(whyCannotMove(done, "Zara", []), /already done/);

  // Taken back is still a sent record: undo the send before moving.
  const takenBack = { ...base, homework: { focus: "", exercises: [chooseGame()], takenBackAt: LATER } };
  assert.equal(whyCannotMove(takenBack, "Zara", []), null, "nothing reached the child, so the lesson can move");

  // A group or a recording lesson does not move either, but for its own reason.
  assert.match(whyCannotMove({ ...sent, kind: "group", homework: undefined }, "Zara", []), /group lesson/);
});

test("re-timetabling moves the next slot and never remakes a slot already dealt with", () => {
  const schedule = {
    enabled: true,
    reviewDays: [3], // Wednesday
    time: "17:00",
    timezone: "UTC",
    minutes: 10,
    maxPerWeek: 2,
    mode: "auto",
    lastSlot: "2026-11-25",
  };
  const now = Date.parse("2026-12-02T18:00:00.000Z"); // Wednesday, just after the slot

  assert.equal(latestSlot(schedule, now).key, "2026-12-02");
  assert.deepEqual(decide(schedule, [], now), {
    kind: "make",
    slot: { key: "2026-12-02", at: Date.parse("2026-12-02T17:00:00.000Z") },
    attempt: 1,
  });

  // Same slot, already recorded: a second tick (or a rescheduled clock) does nothing.
  const dealt = { ...schedule, lastSlot: "2026-12-02" };
  assert.deepEqual(decide(dealt, [], now), { kind: "wait" });

  // The tutor moves the learner to Tuesdays at 08:00: the next slot follows it.
  const moved = { ...schedule, reviewDays: [2], time: "08:00", lastSlot: "2026-12-02" };
  assert.equal(nextSlot(moved, now).key, "2026-12-08");
  assert.equal(nextSlot(moved, now).at, Date.parse("2026-12-08T08:00:00.000Z"));

  // Nothing is ever "overdue": no homework deadline exists yet (F13-T02).
  const sent = { id: "l1", studentId: "s1", homework: { focus: "", exercises: [chooseGame()], sentAt: "2026-01-01T00:00:00.000Z" } };
  assert.notEqual(assignmentOf(sent).status, "overdue");
  assert.equal(assignmentOf(sent).status, "assigned");
});

// ---------------------------------------------------------------------------
// 11. Corrected evidence: a corrected debrief rewrites what reads it
// ---------------------------------------------------------------------------

test("a corrected debrief rewrites the summary, replaces conflicts and keeps the tutor's edited message", async () => {
  const tutor = await makeTutor();
  const student = await makeStudent(tutor.id);
  const editedMessage = { en: "The tutor's own words.", zh: "老师自己的话。", generatedAt: AT, editedAt: LATER, model: "stub" };
  const lesson = await makeLesson(student.id, {
    endedAt: AT,
    transcript: [{ t: 0, text: "I goed to the zoo." }],
    debrief: [{ promptId: "struggled", text: "it was solid", source: "said" }],
    patch: {
      debriefAt: AT,
      summary: summaryOf("Practise just go/went."),
      conflicts: [{ what: "go/went", debrief: "solid", lesson: "still said goed" }],
      parentMessage: editedMessage,
    },
  });
  const { summaryBehindDebrief, debriefSource } = await import("../src/lib/debrief.ts");
  assert.equal(summaryBehindDebrief({ summary: lesson.summary, debriefAt: LATER }), true);

  // The tutor corrects the debrief, saying what was actually still wrong.
  const corrected = await store.updateLesson(lesson.id, {
    debrief: [{ promptId: "struggled", text: "still mixed up buyed and bought", source: "corrected" }],
    debriefAt: LATER,
  });
  assert.equal(debriefSource("it was solid", "", "still mixed up buyed and bought"), "corrected");

  const run = await summarizeOnce(lesson.id, corrected, student);
  assert.equal(run.ok, true);
  const after = await store.getLesson(lesson.id);
  assert.match(after.summary.homeworkFocus, /buy\/bought/, "the corrected words reached the summary");
  assert.equal(after.conflicts, undefined, "a disagreement the correction settled is gone, not kept");
  assert.deepEqual(after.parentMessage, editedMessage, "a tutor-edited parent message is never rewritten");
  assert.ok(Date.parse(after.summary.generatedAt) > Date.parse(after.debriefAt));
  assert.equal(summaryBehindDebrief(after), false);
});

// ---------------------------------------------------------------------------
// 12. Expired/archived access and link rotation
// ---------------------------------------------------------------------------

test("an archived child loses every link and session door; rotation is how a shared link expires", async () => {
  const tutor = await makeTutor();
  const student = await makeStudent(tutor.id);
  const lesson = await makeLesson(student.id, { patch: { homework: { focus: "", exercises: [chooseGame()], sentAt: AT } } });

  assert.equal(homeworkViewer({ lesson, student, staff: null, familyId: null, key: student.studentKey }), "child");
  assert.equal(homeworkViewer({ lesson, student, staff: null, familyId: null, key: "wrong" }), null);

  // Archived: the family's keys stop resolving, and no viewer is let in.
  const archived = (await store.updateStudent(student.id, { archivedAt: AT }));
  assert.equal(await store.getStudentByKey("studentKey", student.studentKey), null);
  assert.equal(await store.getStudentByKey("parentKey", student.parentKey), null);
  assert.equal(homeworkViewer({ lesson, student: archived, staff: null, familyId: archived.id, key: null }), null);
  assert.equal(unavailableReason({ lesson, student: archived, familyId: archived.id, key: null }), null);
  assert.equal(buildApplies(lesson, archived), false);
  const before = modelCalls.length;
  const run = await runAutoHomework(lesson.id);
  assert.equal(run.ok, true, "there is nothing to do for an archived child");
  assert.equal(modelCalls.length, before);
  assert.equal((await store.getLesson(lesson.id)).homework.sentAt, AT, "the record stands as it was");

  // Restored, then a link is rotated: the old key is dead, the new one works.
  await store.updateStudent(student.id, { archivedAt: undefined });
  const rotated = await store.updateStudent(student.id, { studentKey: store.accessKey(), parentKey: store.accessKey() });
  assert.equal(await store.getStudentByKey("studentKey", student.studentKey), null);
  assert.equal((await store.getStudentByKey("studentKey", rotated.studentKey)).id, student.id);
  assert.equal(homeworkViewer({ lesson, student: rotated, staff: null, familyId: null, key: rotated.studentKey }), "child");
  // There is no time-based expiry: a key stays valid until rotated or archived.
  assert.notEqual(rotated.studentKey, student.studentKey);
});

test("the child is told why homework is shut, and strangers are told nothing", async () => {
  const tutor = await makeTutor();
  const student = await makeStudent(tutor.id);
  const lesson = (homework, over = {}) => ({ id: "l1", studentId: student.id, kind: "lesson", createdAt: AT, homework, ...over });
  const ask = (l, s = student, who = { familyId: null, key: student.studentKey }) => unavailableReason({ lesson: l, student: s, ...who });

  assert.equal(ask(lesson({ focus: "" })), "not_ready");
  assert.equal(ask(lesson({ focus: "", takenBackAt: AT })), "taken_back");
  assert.equal(ask(lesson({ focus: "" }, { review: { state: "skipped", stateAt: AT, skillIds: [], minutes: 5, by: "tutor" } })), "put_away");
  assert.equal(ask(lesson({ focus: "", sentAt: AT })), null, "open");
  assert.equal(ask(lesson({ focus: "" }), student, { familyId: null, key: "guess" }), null);
  assert.equal(ask(lesson({ focus: "" }), student, { familyId: "someone-else", key: null }), null);
});

// ---------------------------------------------------------------------------
// 13. Tenant isolation
// ---------------------------------------------------------------------------

test("one tutor never opens another's child, and a background job honours the record's tenant", async () => {
  const t1 = await makeTutor();
  const t2 = await makeTutor();
  const child = await makeStudent(t1.id);
  const session = (tutor) => ({ role: "tutor", id: tutor.id, name: TUTOR_NAME });

  assert.equal(owns(session(t1), child), true);
  assert.equal(owns(session(t2), child), false);
  assert.equal(owns({ role: "admin", id: "admin-1", name: "Admin" }, child), true, "the superadmin may read every learner");

  // The flag off: the new tenant rule is inert and behaves exactly as before.
  assert.equal(await backgroundRecordOpen(t1.id), true);
  assert.equal(await backgroundRecordOpen("no-such-tutor"), true);

  // The flag on: an active tutor is open; a suspended one, a missing one and
  // an archived agency are closed - at execution, not only at request time.
  process.env.AGENCY_TENANTS = "1";
  const agency = await store.createAgency("TEST Agency (fictional)");
  await store.updateTutor(t1.id, { agencyId: agency.id });
  assert.equal(await backgroundRecordOpen(t1.id), true);
  await store.updateTutor(t1.id, { active: false });
  assert.equal(await backgroundRecordOpen(t1.id), false);
  assert.equal(await backgroundRecordOpen("no-such-tutor"), false);

  // A suspended tutor's homework is not built or sent by any background run.
  const lesson = await makeLesson(child.id, {
    endedAt: AT,
    transcript: [{ t: 0, text: "I goed to the zoo." }],
    debrief: [{ promptId: "struggled", text: "past forms" }],
  });
  const before = modelCalls.length;
  const refused = await runAutoHomework(lesson.id);
  assert.equal(refused.ok, false);
  assert.equal(refused.status, 404, "the job answers exactly as if the lesson were gone");
  assert.equal(modelCalls.length, before, "nothing was built or sent");
  assert.equal((await store.getLesson(lesson.id)).homework, undefined);

  // The same for a notice: it is not delivered for a closed tenant.
  process.env.TELEGRAM_BOT_TOKEN = "test-only-bot";
  await store.updateTutor(t1.id, { telegram: { chatId: "9000002", name: TUTOR_NAME, linkedAt: AT } });
  await noticeReviewWaiting(lesson);
  assert.equal(outbound.length, 0, "a suspended tenant gets no notice");

  // Agency archived: even an active tutor's agency is closed to background work.
  await store.updateTutor(t1.id, { active: true });
  await store.updateAgency(agency.id, { archivedAt: AT });
  assert.equal(await backgroundRecordOpen(t1.id), false);
});

// ---------------------------------------------------------------------------
// 14. Privacy: no unapproved parent message, no name where it is not needed
// ---------------------------------------------------------------------------

test("the summary is sent without the child's name, and no private tutor note or audio reaches any model", async () => {
  const tutor = await makeTutor();
  const student = await makeStudent(tutor.id, {
    profile: { ...PROFILE, tutorNotes: PRIVATE_NOTE },
  });
  const lesson = await makeLesson(student.id, {
    endedAt: AT,
    transcript: [
      { t: 0, text: `Tutor: Well done, ${CHILD_NAME}.`, speaker: "tutor" },
      { t: 1, text: `${CHILD_NAME} said: ${SAID_MARKER}.`, speaker: "student" },
    ],
    debrief: [{ promptId: "struggled", text: "past forms", source: "said" }],
  });

  const run = await runAutoHomework(lesson.id);
  assert.equal(run.ok, true);
  const summaryAsk = callsFor("LessonSummary")[0];
  const parentAsk = callsFor("ParentMessage")[0];
  const homeworkAsk = callsFor("Homework")[0];
  assert.ok(summaryAsk && parentAsk && homeworkAsk);

  // The summary is the tutor's alone: the name is masked, the words still there.
  assert.doesNotMatch(summaryAsk.user, /Zara/);
  assert.match(summaryAsk.user, /PIANO-WAS-LOUD-TOO/, "the transcript itself is sent");
  assert.match(summaryAsk.user, /Student: Learner/);

  // These write for the child/parent, so the name is allowed by the data map -
  // but the private tutor note never is.
  assert.match(parentAsk.user, /Zara/, "the parent message may name the child");
  for (const ask of [summaryAsk, parentAsk, homeworkAsk]) {
    assert.doesNotMatch(ask.user, /PRIVATE-TUTOR-NOTE/);
    assert.doesNotMatch(ask.system, /PRIVATE-TUTOR-NOTE/);
  }

  // Nothing was sent to a chat or mail service, and the parent message waits
  // for the tutor: only copying it (a tutor action) sets copiedAt.
  assert.equal(outbound.length, 0);
  const saved = await store.getLesson(lesson.id);
  assert.ok(saved.parentMessage?.en);
  assert.equal(saved.parentMessage.copiedAt, undefined, "no parent message is sent without the tutor");

  // The usage log is ids and numbers only, never the child's name or words.
  const month = new Date().toISOString().slice(0, 7);
  const wants = (entry) => entry.studentId === student.id;
  await waitFor(async () => (await readUsage(month)).some(wants));
  const usage = (await readUsage(month)).filter(wants);
  assert.ok(usage.length >= 3, "the pipeline's paid calls were recorded");
  assert.doesNotMatch(JSON.stringify(usage), /Zara|PRIVATE-TUTOR-NOTE|PIANO/);
  assert.ok(usage.every((e) => e.studentId === student.id && e.lessonId === lesson.id));
});

test("failure logs and the deletion audit carry ids only", async () => {
  const tutor = await makeTutor();
  const student = await makeStudent(tutor.id, { profile: { ...PROFILE, tutorNotes: PRIVATE_NOTE } });
  const lesson = await makeLesson(student.id, {
    endedAt: AT,
    transcript: [{ t: 0, text: `${CHILD_NAME} said ${SAID_MARKER}.` }],
    debrief: [{ promptId: "struggled", text: "past forms" }],
  });

  const logs = [];
  const saved = { log: console.log, error: console.error, warn: console.warn };
  console.log = (...a) => logs.push(a.map(String).join(" "));
  console.error = (...a) => logs.push(a.map(String).join(" "));
  console.warn = (...a) => logs.push(a.map(String).join(" "));
  try {
    fault = ({ system }) => (/"Homework"/.test(system) ? MODEL_FAILURE() : undefined);
    await runAutoHomework(lesson.id);
  } finally {
    console.log = saved.log;
    console.error = saved.error;
    console.warn = saved.warn;
  }
  assert.ok(logs.some((l) => /\[auto\]/.test(l)), "the failure was logged");
  assert.doesNotMatch(JSON.stringify(logs), /Zara|PIANO|PRIVATE-TUTOR-NOTE/);

  // Permanent deletion writes what kind, which id and counts - never a name or a word.
  mkdirSync(path.join(ROOT, "data", "audit"), { recursive: true });
  const doomed = await makeLesson(student.id, { transcript: [{ t: 0, text: `${CHILD_NAME} ${SAID_MARKER}` }] });
  await deleteLessonForever(doomed, { role: "tutor", id: tutor.id, name: TUTOR_NAME });
  const audit = readFileSync(path.join(ROOT, "data", "audit", "deletions.jsonl"), "utf8");
  assert.match(audit, new RegExp(doomed.id));
  assert.doesNotMatch(audit, /Zara|PIANO|PRIVATE-TUTOR-NOTE/);
  const line = JSON.parse(audit.trim().split("\n").at(-1));
  assert.deepEqual(Object.keys(line).sort(), ["at", "by", "counts", "id", "what"]);
});

// ---------------------------------------------------------------------------
// 14b. One-to-one speaker labelling is a tutor-only pass: no name needed
// ---------------------------------------------------------------------------

test("one-to-one speaker labelling sends the lines without the child's name", async () => {
  const tutor = await makeTutor();
  const student = await makeStudent(tutor.id);
  const lesson = await makeLesson(student.id, {
    mode: "classroom",
    capture: "both",
    endedAt: AT,
    transcript: [
      { t: 0, text: `Tutor: Well done, ${CHILD_NAME}.` },
      { t: 1, text: `${CHILD_NAME}: I goed to the zoo.` },
      // A lower-case occurrence is still the child's name to a privacy mask.
      { t: 2, text: `${CHILD_NAME.toLowerCase()}: I goed to the zoo too.` },
    ],
    debrief: [{ promptId: "struggled", text: "past forms", source: "said" }],
  });

  const run = await runAutoHomework(lesson.id);
  assert.equal(run.ok, true);
  const label = callsFor("SpeakerLabels")[0];
  assert.ok(label, "the in-room labelling pass ran");
  assert.doesNotMatch(label.user, /Zara/i);
  assert.match(label.user, /Well done, Learner/);
  // The labels are applied to the real transcript, which is stored untouched.
  const saved = await store.getLesson(lesson.id);
  assert.equal(saved.transcript[0].speaker, "tutor");
  assert.match(saved.transcript[0].text, /Zara/);
});
// ---------------------------------------------------------------------------
// 15. Cost baseline: a fixed fixture through the real price table
// ---------------------------------------------------------------------------

/**
 * Per-assignment model cost, from usageCost.ts and a FIXED fixture of calls -
 * no live call is made and no live number is invented:
 *
 *   cost(call) = (inputTokens * priceIn + outputTokens * priceOut) / 1e6
 *   priceIn/priceOut = usageCost.ts placeholder table (env overrides unset)
 *   deepseek-v4-pro: $1.32 in / $3.96 out per 1M tokens (peak rate)
 *   deepseek-flash:  $0.30 in / $1.20 out per 1M tokens (peak rate)
 *
 * Assumptions: every input token is a cache miss (the estimate leans high),
 * a failed attempt is paid for exactly like a successful one, and this
 * assignment draws no pictures, speech or pronunciation scoring.
 */
test("the per-assignment cost baseline is arithmetic on a fixed fixture, not a live number", async () => {
  const price = (model, inputTokens, outputTokens) =>
    costOf({ meter: "tokens", model, inputTokens, outputTokens }, {});
  const close = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-12, `${actual} != ${expected}`);

  const FIXTURE = {
    // One ordinary homework assignment: summary, parent message, games.
    summary: { model: "deepseek-v4-pro", input: 24_000, output: 2_500 },
    parent: { model: "deepseek-v4-pro", input: 18_000, output: 900 },
    homework: { model: "deepseek-flash", input: 9_000, output: 3_800 },
    // Extra homework: the planner pass and then the build.
    plan: { model: "deepseek-flash", input: 1_500, output: 300 },
  };

  close(price(FIXTURE.summary.model, FIXTURE.summary.input, FIXTURE.summary.output), 0.04158);
  close(price(FIXTURE.parent.model, FIXTURE.parent.input, FIXTURE.parent.output), 0.027324);
  close(price(FIXTURE.homework.model, FIXTURE.homework.input, FIXTURE.homework.output), 0.00726);
  close(price(FIXTURE.plan.model, FIXTURE.plan.input, FIXTURE.plan.output), 0.00081);

  const ordinary =
    price(FIXTURE.summary.model, FIXTURE.summary.input, FIXTURE.summary.output) +
    price(FIXTURE.parent.model, FIXTURE.parent.input, FIXTURE.parent.output) +
    price(FIXTURE.homework.model, FIXTURE.homework.input, FIXTURE.homework.output);
  close(ordinary, 0.076164);

  // A failed build is paid for, then the retry is paid for again.
  close(ordinary + price(FIXTURE.homework.model, FIXTURE.homework.input, FIXTURE.homework.output), 0.083424);

  // Extra homework has no summary/parent message: planner + build.
  const extra =
    price(FIXTURE.plan.model, FIXTURE.plan.input, FIXTURE.plan.output) +
    price(FIXTURE.homework.model, FIXTURE.homework.input, FIXTURE.homework.output);
  close(extra, 0.00807);

  // The same fixtures through the real summing code: failed attempts counted.
  const entry = (purpose, model, input, output, ok = true) => ({
    at: AT,
    purpose,
    provider: "deepseek",
    model,
    inputTokens: input,
    outputTokens: output,
    costUsd: price(model, input, output),
    ok,
    studentId: "legacy-student",
  });
  const usage = summariseUsage([
    entry("lesson_summary", FIXTURE.summary.model, FIXTURE.summary.input, FIXTURE.summary.output),
    entry("parent_message", FIXTURE.parent.model, FIXTURE.parent.input, FIXTURE.parent.output),
    entry("lesson_homework", FIXTURE.homework.model, FIXTURE.homework.input, FIXTURE.homework.output, false),
    entry("lesson_homework", "deepseek-v4-pro", FIXTURE.homework.input, FIXTURE.homework.output),
  ]);
  assert.equal(usage.total.calls, 4);
  assert.equal(usage.total.failed, 1);
  close(usage.total.failedUsd, 0.00726);
  close(
    usage.total.costUsd,
    ordinary + price("deepseek-v4-pro", FIXTURE.homework.input, FIXTURE.homework.output),
  );

  // An ordinary assignment draws no picture and transcribes no audio, so its
  // asset cost is zero; the same table prices them when it does (placeholders).
  assert.equal(costOf({ meter: "images", model: "wan2.6-t2i", units: 0 }, {}), 0);
  close(costOf({ meter: "audio_seconds", model: "nova-3", units: 60 }, {}), 0.0043);
  close(costOf({ meter: "calls", model: "sent.eval.promax", units: 1 }, {}), 0.002);

  // The measured latency question is left for a live run (see the report):
  // no timing in this file is presented as model latency.
  assert.equal((await import("../src/lib/llm.ts")).WRITING.fallbackTimeoutMs, 180_000);
});

// ---------------------------------------------------------------------------
// 16. Legacy migration and pilot compatibility
// ---------------------------------------------------------------------------

test("a legacy lesson (no new fields, old result shape) still reads, counts and never auto-sends", async () => {
  const tutor = await makeTutor();
  const student = await makeStudent(tutor.id);

  // An old sent homework: results saved before games had an index.
  const legacy = await makeLesson(student.id, {
    endedAt: AT,
    transcript: [{ t: 0, text: "I goed to the zoo." }],
    debrief: [{ promptId: "struggled", text: "past forms" }],
    patch: {
      createdAt: "2026-11-01T10:00:00.000Z", // before AUTO_SINCE
      homework: {
        focus: "",
        exercises: [chooseGame()],
        sentAt: "2026-11-01T11:00:00.000Z",
        results: [{ kind: "choose", topic: "Past simple", right: 2, total: 3, finishedAt: "2026-11-01T12:00:00.000Z", attempts: 1, firstRight: 2, firstTotal: 3 }],
      },
    },
  });
  assert.equal(assignmentOf(legacy).status, "completed");
  assert.equal(homeworkDone(legacy.homework), true, "the old result is the first choose game's");
  assert.equal(buildApplies(legacy, student), false, "a lesson from before automation is never sent by the server");

  // An old lesson that is not sent: still not the server's to build.
  const oldDraft = await makeLesson(student.id, {
    endedAt: "2026-11-01T10:00:00.000Z",
    transcript: [{ t: 0, text: "I goed to the zoo." }],
    debrief: [{ promptId: "struggled", text: "past forms" }],
    patch: { createdAt: "2026-11-01T10:00:00.000Z" },
  });
  assert.equal(buildApplies(oldDraft, student), false);

  // The pilot counts the legacy sent+finished homework exactly as it counts a new one.
  const week = weekBounds(Date.parse("2026-11-01T12:00:00.000Z"), "UTC");
  const usage = [
    {
      at: "2026-11-01T13:00:00.000Z",
      purpose: "lesson_homework",
      provider: "deepseek",
      model: "deepseek-flash",
      inputTokens: 9000,
      outputTokens: 3800,
      costUsd: 0.002324,
      ok: true,
      studentId: student.id,
      lessonId: legacy.id,
    },
  ];
  const weekOf = pilotWeek(student, [legacy, oldDraft], usage, week);
  assert.equal(weekOf.sent, 1);
  assert.equal(weekOf.finished, 1);
  assert.deepEqual(weekOf.firstGo, { right: 2, total: 3 });
  assert.equal(weekOf.costUsd, 0.002324);
  assert.equal(weekOf.rebuilds, 0);

  const report = pilotReport(student, [legacy, oldDraft], usage, "2026-11-01T00:00:00.000Z", 1, Date.parse("2026-11-05T00:00:00.000Z"));
  assert.equal(report.total.sent, 1);
  assert.equal(report.total.finished, 1);
});

test("F11 adds no data migration: the assignment read model needs no new stored field", async () => {
  // Everything assignment.ts reads is a field lessons already saved; there is
  // no migration script, and a record lacking every F11-era field still reads.
  const old = {
    id: "legacy-1",
    studentId: "legacy-student",
    kind: "lesson",
    createdAt: "2026-10-01T00:00:00.000Z",
    homework: { focus: "", exercises: [chooseGame()], sentAt: "2026-10-01T01:00:00.000Z" },
  };
  assert.equal(assignmentOf(old).status, "assigned");
  assert.equal(assignmentOf(old).earlier, 0);
  assert.equal(assignmentOf({ ...old, homework: undefined }), null);
  // The read model never invents "overdue": a deadline is F13-T02, not F11.
  assert.notEqual(assignmentOf(old).status, "overdue");
});

