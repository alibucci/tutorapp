/**
 * F10-T05: the debrief -> auto-homework handoff boundary.
 *
 * F10 ends when the tutor's debrief is in; F11's auto-homework is what picks
 * it up. This file verifies the seam between them, not F11's own homework
 * matrix (scripts/homeworkE2E.test.mjs covers that): what context crosses the
 * boundary, what must never cross it, how the states and retries read, and
 * what the handoff costs. The pipeline is the real one (autoHomework.ts,
 * summarize.ts, planCheck.ts, exercises.ts, store.ts) against a temp store and
 * a stubbed model. Fictional learners only; no model or message is sent.
 *
 * Deliberately not claimed here:
 * - Latency is measured around the stub, so it is the harness's own wall
 *   clock, never model latency. A live number needs a live run, which this
 *   task forbids; the cost figure is arithmetic on a fixed token fixture and
 *   usageCost.ts's (placeholder) price table, the same method as F11-T05.
 * - The evidence trail stops at what is built today: usage rows, the saved
 *   summary (generatedAt against debriefAt), the plan check and the
 *   assignment read model. Debrief extraction into the learner's skill
 *   evidence is not built (learningEvidence.ts says so), and F12-T05/F14/
 *   F16/F17-T04 are incomplete; no test here fakes that trail. Nothing in
 *   this file depends on those tasks.
 * - A model-built game is instructed not to use a topic the plan check
 *   marked missed; only code-built story/character homework can be proven to
 *   exclude it (F11-T05 tests that). Here the handoff's own marking is proven.
 * - "Live edit" is the plan card edited after the lesson (F10-T02's
 *   taughtFrom snapshot). A debrief saved while a build is still running is
 *   not asserted: the second request joins the first, so the delivered set
 *   reflects the earlier wording and summaryBehindDebrief flags it. The
 *   review page already tells the tutor to regenerate; whether an in-flight
 *   run should abandon and rebuild instead is a product question.
 *
 * Run with:
 *   node --import ./scripts/ts-resolve.mjs --test scripts/debriefHandoff.test.mjs
 */
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, test } from "node:test";

// The store writes under process.cwd()/data, so this must happen before any
// module that reads a path at import time is loaded.
const ROOT = mkdtempSync(path.join(tmpdir(), "aloudli-debrief-handoff-"));
process.chdir(ROOT);
process.env.DEEPSEEK_API_KEY = "test-only";
delete process.env.RESEND_API_KEY;
delete process.env.TELEGRAM_BOT_TOKEN;
delete process.env.AGENCY_TENANTS;
delete process.env.LEARNING_TUTORS;
delete process.env.PARENT_QUOTE_TUTORS;

const AT = "2026-12-06T10:00:00.000Z";
const LATER = "2026-12-06T11:00:00.000Z";
const TUTOR_NAME = "TEST Handoff Tutor (fictional)";
const CHILD_NAME = "Zara Testling";
const FOCUS = "Practise just go/went.";
const PRIVATE_NOTE = "PRIVATE-TUTOR-NOTE-MUST-NEVER-REACH-A-MODEL";
const SAID_MARKER = "PIANO-WAS-LOUD-TOO";
const DEBRIEF_AUDIO_MARKER = "RAW-DEBRIEF-AUDIO-MARKER";
const GROUP_SECRET = "GROUP-ONLY-SECRET-ANSWER";

// ---------------------------------------------------------------------------
// The model stub
// ---------------------------------------------------------------------------

/** Every DeepSeek call: body, system, user, model and the schema asked for. */
let modelCalls = [];
/** Every non-DeepSeek network attempt (Telegram, Resend, or an invented one). */
let outbound = [];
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

/** The focus the stub writes: a corrected debrief names buy/bought, else go/went. */
function focusFrom(user) {
  return /buyed and bought/.test(user) ? "Practise just buy/bought." : FOCUS;
}

function summaryContent(user) {
  const buy = /buyed and bought/.test(user);
  return {
    covered: ["Past simple"],
    struggles: [{ what: "past forms", evidence: buy ? "I buyed" : "I goed" }],
    improvements: [],
    teachingSignals: [{ concept: buy ? "buy/bought" : "go/went", correction: buy ? "Bought, not buyed" : "Went, not goed" }],
    whatMatters: "Past forms",
    // Planning for the tutor's next lesson, not the child's homework; the
    // handoff deliberately sends homeworkFocus, the child-facing next step.
    nextLesson: ["Practise went and saw"],
    homeworkFocus: focusFrom(user),
    profileSignals: [],
    disagreements: [],
  };
}

/** The plan check: every point it was asked about was reached. */
function planCheckContent(user) {
  const points = user.split("WHAT WAS SAID IN THE LESSON")[0].split("\n").filter((l) => /^\d+\. /.test(l));
  return { items: points.map((_, i) => ({ n: i + 1, status: "done" })) };
}

function replyFor(system, user) {
  if (/"PlanCheck"/.test(system)) return json(planCheckContent(user));
  if (/"LessonSummary"/.test(system)) return json(summaryContent(user));
  if (/"ParentMessage"/.test(system)) return json({ en: "A short message about the lesson.", zh: "一条关于这节课的短消息。" });
  if (/"Translation"/.test(system)) return json({ zh: "一条关于这节课的短消息。" });
  if (/"Homework"/.test(system)) return json(DEFAULT_GAMES());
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
      return new Response(JSON.stringify({ ok: true }), { status: 200, headers: { "Content-Type": "application/json" } });
    }
    if (href.includes("api.resend.com")) {
      return new Response(JSON.stringify({ id: "test-only-email" }), { status: 200, headers: { "Content-Type": "application/json" } });
    }
    // Anything else would be a channel the handoff must not have.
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
const { assignmentOf, assignmentTag } = await import("../src/lib/assignment.ts");
const { autoApplies, buildApplies, runAutoHomework, summarizeOnce } = await import("../src/lib/autoHomework.ts");
const { summaryBehindDebrief } = await import("../src/lib/debrief.ts");
const { describeLessonContext, wordPoint } = await import("../src/lib/coverage.ts");
const { lessonContext } = await import("../src/lib/lessonContext.ts");
const { noticeHomeworkDone } = await import("../src/lib/notices.ts");
const { homeworkDone } = await import("../src/lib/homework.ts");
const { costOf, summariseUsage } = await import("../src/lib/usageCost.ts");
const { readUsage } = await import("../src/lib/usage.ts");
const { updateCard, linkLesson } = await import("../src/lib/plans.ts");
const { linesForChild, debriefForChild } = await import("../src/lib/groupLesson.ts");
const { childPromptIds, GROUP_PROMPT } = await import("../src/lib/types.ts");

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

let made = 0;

async function makeTutor(over = {}) {
  return store.createTutor({
    email: `handoff-tutor-${++made}@example.test`,
    name: TUTOR_NAME,
    passwordHash: "not-a-real-password",
    ...over,
  });
}

const PROFILE = { age: 9, level: "beginner", goal: "school", interests: "dinosaurs" };

async function makeStudent(tutorId, over = {}) {
  const created = await store.createStudent(over.name ?? CHILD_NAME, tutorId);
  return store.updateStudent(created.id, { profile: PROFILE, ...over });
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

// A plan card with a goal and words, so the check has points to sort. It is
// the lesson's own snapshot (taughtFrom) that the handoff must read.
const CARD = {
  id: "card-handoff",
  topic: "Weekend stories",
  words: ["went", "saw"],
  goal: "Tell a short story about the weekend",
  source: "tutor",
  status: "planned",
  updatedAt: AT,
};

async function makePlanWithCard(tutorId, studentId, card = CARD) {
  const plan = await store.createPlan({ tutorId, studentId, durationMinutes: 45 });
  await store.updatePlan(plan.id, () => ({ cards: [card] }));
  return plan;
}

async function waitFor(check, ms = 3000) {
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
  fault = null;
  delete process.env.RESEND_API_KEY;
  delete process.env.TELEGRAM_BOT_TOKEN;
  delete process.env.AGENCY_TENANTS;
  delete process.env.LEARNING_TUTORS;
  delete process.env.PARENT_QUOTE_TUTORS;
});

// ---------------------------------------------------------------------------
// 1. Only the saved, verified context crosses into F11's build
// ---------------------------------------------------------------------------

test("the homework build reads the saved summary and the plan check, never the raw lesson", async () => {
  const tutor = await makeTutor();
  const student = await makeStudent(tutor.id, { profile: { ...PROFILE, tutorNotes: PRIVATE_NOTE } });
  const plan = await makePlanWithCard(tutor.id, student.id);
  const lesson = await makeLesson(student.id, {
    planCard: { planId: plan.id, cardId: CARD.id },
    endedAt: AT,
    transcript: [{ t: 0, text: `Tutor: ${SAID_MARKER}.` }],
    debrief: [
      { promptId: "covered", text: "past forms", source: "said" },
      { promptId: "next", text: "more stories", source: "corrected" },
    ],
    debriefTranscript: [{ t: 0, text: DEBRIEF_AUDIO_MARKER }],
    patch: { debriefAt: AT, privateNote: PRIVATE_NOTE },
  });

  const run = await runAutoHomework(lesson.id);
  assert.equal(run.ok, true, run.ok ? "" : run.error);

  const summaryAsk = callsFor("LessonSummary")[0];
  const planAsk = callsFor("PlanCheck")[0];
  const parentAsk = callsFor("ParentMessage")[0];
  const homeworkAsk = callsFor("Homework")[0];
  assert.ok(summaryAsk && planAsk && parentAsk && homeworkAsk, "summary, plan check, parent message and build each ran");

  // The summary reads the recording once; the build never gets the transcript.
  assert.match(summaryAsk.user, new RegExp(SAID_MARKER), "the summary is written from the lesson");
  assert.doesNotMatch(homeworkAsk.user, new RegExp(SAID_MARKER), "the raw transcript must not cross the handoff");
  // The saved summary is what the build is given: covered, struggles, focus.
  assert.match(homeworkAsk.user, /What they got wrong today/);
  assert.match(homeworkAsk.user, /Past simple/);
  assert.match(homeworkAsk.user, new RegExp(FOCUS));
  assert.match(homeworkAsk.user, /The tutor wants them to practise/);
  // The plan check's verdicts reach it as lesson context, not the whole card.
  assert.match(planAsk.user, /the word "went"/);
  assert.match(homeworkAsk.user, /TAUGHT FROM A LESSON PLAN/);
  assert.match(homeworkAsk.user, /Covered in the lesson/);
  assert.match(homeworkAsk.user, /The lesson's planned words: went, saw/);

  // The tutor's private note and the raw debrief audio never reach a model.
  for (const ask of modelCalls) {
    assert.doesNotMatch(ask.user, new RegExp(PRIVATE_NOTE));
    assert.doesNotMatch(ask.system, new RegExp(PRIVATE_NOTE));
    assert.doesNotMatch(ask.user, new RegExp(DEBRIEF_AUDIO_MARKER));
    assert.doesNotMatch(ask.user, /data:audio/);
  }
  // The summary is the tutor's alone: the child is a stand-in there.
  assert.doesNotMatch(summaryAsk.user, /Zara/);
  assert.match(summaryAsk.user, /Student: Learner/);
  // The build, though, is for this child and names them; that is their own data.
  assert.match(homeworkAsk.user, /Zara/);
});

// ---------------------------------------------------------------------------
// 2. Parent communication stays tutor-approved
// ---------------------------------------------------------------------------

test("a parent message is written but never sent, and every notice is the tutor's", async () => {
  const tutor = await makeTutor();
  const student = await makeStudent(tutor.id);
  await store.updateTutor(tutor.id, {
    telegram: { chatId: "9000001", name: TUTOR_NAME, linkedAt: AT },
    noticeEmail: { address: "tutor@fictional-tutor.cn", confirmedAt: AT },
  });
  // Both channels configured, so an accidental send would be visible.
  process.env.TELEGRAM_BOT_TOKEN = "test-only-bot";
  process.env.RESEND_API_KEY = "test-only-resend";

  const lesson = await makeLesson(student.id, {
    endedAt: AT,
    transcript: [{ t: 0, text: "I goed to the zoo." }],
    debrief: [{ promptId: "struggled", text: "past forms", source: "said" }],
    patch: { debriefAt: AT },
  });

  const run = await runAutoHomework(lesson.id);
  assert.equal(run.ok, true);
  const saved = await store.getLesson(lesson.id);
  assert.ok(saved.parentMessage?.en, "the tutor's draft exists");
  assert.equal(saved.parentMessage.copiedAt, undefined, "nothing was sent on the tutor's behalf");
  assert.equal(outbound.length, 0, "the background handoff opened no outbound channel");

  // The notice the handoff path knows is the tutor's own: the child's page
  // finishing the homework tells the tutor, never the family.
  const results = saved.homework.exercises.map((exercise, index) => ({
    kind: exercise.kind,
    topic: exercise.topic,
    right: 1,
    total: 1,
    finishedAt: AT,
    index,
  }));
  const done = { ...saved, homework: { ...saved.homework, results } };
  assert.equal(homeworkDone(done.homework), true);
  await noticeHomeworkDone(saved, done);
  assert.ok(await waitFor(() => outbound.length === 2), "the tutor's two configured channels were told");
  const telegram = outbound.find((o) => o.url.includes("api.telegram.org"));
  const email = outbound.find((o) => o.url.includes("api.resend.com"));
  assert.ok(telegram && email);
  assert.match(JSON.stringify(telegram.body), /9000001/);
  assert.match(JSON.stringify(email.body), /tutor@fictional-tutor\.cn/);
  assert.doesNotMatch(JSON.stringify(outbound), /studentKey|parentKey/);
  assert.equal((await store.getLesson(lesson.id)).parentMessage.copiedAt, undefined, "a notice never sends the parent message");
  assert.match(JSON.stringify(outbound), /Zara/, "the notice is about the child, to the tutor");
});

// ---------------------------------------------------------------------------
// 3. Explicit waiting / preparing / failed / assigned states, safe retry
// ---------------------------------------------------------------------------

test("the handoff says where it is: waits for the debrief, prepares, fails visibly, then sends once on retry", async () => {
  const tutor = await makeTutor();
  const student = await makeStudent(tutor.id);

  // No debrief yet: F11 is not authorized to build anything.
  const waiting = await makeLesson(student.id, { endedAt: AT, transcript: [{ t: 0, text: "I goed to the zoo." }] });
  assert.equal(buildApplies(waiting, student), false);
  const idle = await runAutoHomework(waiting.id);
  assert.equal(idle.ok, true);
  assert.equal(idle.value, undefined);
  assert.equal(modelCalls.length, 0, "nothing is paid for before the debrief");
  assert.equal(assignmentOf(waiting), null);

  const lesson = await makeLesson(student.id, {
    endedAt: AT,
    transcript: [{ t: 0, text: "I goed to the zoo." }],
    debrief: [{ promptId: "struggled", text: "past forms", source: "said" }],
    patch: { debriefAt: AT },
  });

  fault = ({ system }) => (/"Homework"/.test(system) ? MODEL_FAILURE() : undefined);
  const failedRun = await runAutoHomework(lesson.id);
  assert.equal(failedRun.ok, false);
  assert.equal(failedRun.status, 502);

  const partial = await store.getLesson(lesson.id);
  assert.ok(partial.summary, "the summary that did succeed is kept");
  assert.equal(partial.homework, undefined, "no half-built homework is stored");
  assert.equal(partial.autoFailed.error, "DeepSeek 500: test-only model failure");
  const failed = assignmentOf(partial);
  assert.equal(failed.status, "failed");
  assert.match(failed.error, /test-only model failure/);
  // Being rebuilt this moment wins over an old failure in the panel's words.
  assert.equal(assignmentTag(failed, { building: true, goesItself: true, story: false }).label, "Preparing…");
  assert.equal(assignmentTag(failed, { building: false, goesItself: true, story: false }).label, "Needs you");

  // The retry builds and sends exactly once, and clears the failure.
  fault = null;
  const retried = await runAutoHomework(lesson.id);
  assert.equal(retried.ok, true);
  const sent = await store.getLesson(lesson.id);
  assert.ok(sent.homework.sentAt);
  assert.equal(sent.autoFailed, undefined);
  assert.equal(assignmentOf(sent).status, "assigned");
  assert.equal(assignmentTag(assignmentOf(sent), { building: false, goesItself: true, story: false }).label, "Sent · waiting");

  const before = modelCalls.length;
  await runAutoHomework(lesson.id);
  assert.equal(modelCalls.length, before, "a sent homework is never rebuilt");
  assert.equal((await store.getLesson(lesson.id)).homework.sentAt, sent.homework.sentAt);
});

// ---------------------------------------------------------------------------
// 4. Duplicate debrief and a repeated delivery attempt never double-send
// ---------------------------------------------------------------------------

test("a duplicate debrief and a repeated delivery attempt build and send once", async () => {
  const tutor = await makeTutor();
  const student = await makeStudent(tutor.id);
  const lesson = await makeLesson(student.id, {
    endedAt: AT,
    transcript: [{ t: 0, text: "I goed to the zoo." }],
    debrief: [{ promptId: "struggled", text: "past forms", source: "said" }],
    patch: { debriefAt: AT },
  });

  const [a, b] = await Promise.all([runAutoHomework(lesson.id), runAutoHomework(lesson.id)]);
  assert.equal(a.ok && b.ok, true);
  const once = await store.getLesson(lesson.id);
  assert.ok(once.homework.sentAt);
  assert.equal(callsFor("LessonSummary").length, 1, "two joins of one run, one summary");
  assert.equal(callsFor("ParentMessage").length, 1);
  assert.equal(callsFor("Homework").length, 1);

  // The check screen saves the debrief whole again; so does a slow page.
  await store.updateLesson(lesson.id, (current) => ({
    debrief: current.debrief.map((answer) => ({ ...answer })),
    debriefAt: LATER,
  }));
  const before = modelCalls.length;
  await runAutoHomework(lesson.id);
  await runAutoHomework(lesson.id);
  const after = await store.getLesson(lesson.id);
  assert.equal(modelCalls.length, before, "a repeat of the same debrief costs nothing");
  assert.equal(after.homework.sentAt, once.homework.sentAt, "and sends nothing again");
  assert.deepEqual(after.homework.exercises, once.homework.exercises);
});

// ---------------------------------------------------------------------------
// 5. Group ambiguity: the group itself hands off nothing
// ---------------------------------------------------------------------------

test("a group lesson hands off nothing; only a child's own attributed answers reach their build", async () => {
  const tutor = await makeTutor();
  const a = await makeStudent(tutor.id, { name: "Mira Testova" });
  const b = await makeStudent(tutor.id, { name: "Lio Testov" });

  const group = await makeLesson(a.id, {
    kind: "group",
    groupStudentIds: [a.id, b.id],
    endedAt: AT,
    transcript: [
      { t: 0, text: "What did you do at the weekend?", who: "tutor" },
      { t: 1000, text: "I goed to the zoo.", who: a.id },
      { t: 2000, text: "I buyed a kite.", who: b.id },
    ],
    debrief: [
      { promptId: childPromptIds(a.id).hard, text: "A-OWNED-STRUGGLE", source: "said" },
      { promptId: childPromptIds(b.id).hard, text: "B-OWNED-STRUGGLE", source: "said" },
      { promptId: GROUP_PROMPT.id, text: GROUP_SECRET, source: "said" },
    ],
  });

  const child = await makeLesson(a.id, {
    groupId: group.id,
    endedAt: AT,
    transcript: linesForChild(group.transcript, a.id),
    debrief: debriefForChild(group, a.id),
  });

  // The group is not an assignment and is never built or sent.
  assert.equal(assignmentOf(group), null);
  assert.equal(autoApplies(group, a), false);
  const before = modelCalls.length;
  const groupRun = await runAutoHomework(group.id);
  assert.equal(groupRun.ok, true);
  assert.equal(groupRun.value, undefined);
  assert.equal(modelCalls.length, before, "the group lesson made no model call");
  assert.equal((await store.getLesson(group.id)).homework, undefined);

  // The child's own pipeline reads only their lines and their own answers.
  const run = await runAutoHomework(child.id);
  assert.equal(run.ok, true);
  const summaryAsk = callsFor("LessonSummary")[0];
  const homeworkAsk = callsFor("Homework")[0];
  assert.ok(summaryAsk && homeworkAsk);
  assert.match(summaryAsk.user, /A-OWNED-STRUGGLE/);
  assert.doesNotMatch(summaryAsk.user, /B-OWNED-STRUGGLE|buyed a kite|Lio/);
  assert.doesNotMatch(summaryAsk.user, new RegExp(GROUP_SECRET));
  assert.doesNotMatch(homeworkAsk.user, /B-OWNED-STRUGGLE|Lio/);
  assert.doesNotMatch(homeworkAsk.user, new RegExp(GROUP_SECRET));
  const sent = await store.getLesson(child.id);
  assert.ok(sent.homework.sentAt);
  assert.equal(assignmentOf(sent).studentId, a.id, "the assignment belongs to that child");
});

// ---------------------------------------------------------------------------
// 6. Privacy gate: no recording consent stays tutor-only
// ---------------------------------------------------------------------------

test("without recording consent the lesson stays tutor-only, and a typed debrief still hands off", async () => {
  const tutor = await makeTutor();
  // No recordingConsent on file: the route's fallback is capture "tutor".
  const student = await makeStudent(tutor.id);
  const lesson = await makeLesson(student.id, {
    capture: "tutor",
    endedAt: AT,
    transcript: [],
    debrief: [{ promptId: "struggled", text: "Typed: past forms were hard", source: "typed" }],
    patch: { debriefAt: AT },
  });

  const run = await runAutoHomework(lesson.id);
  assert.equal(run.ok, true);
  const summaryAsk = callsFor("LessonSummary")[0];
  const homeworkAsk = callsFor("Homework")[0];
  assert.ok(summaryAsk && homeworkAsk);
  assert.match(summaryAsk.system, /TUTOR-ONLY audio/, "only the tutor's voice was ever captured");
  assert.match(summaryAsk.user, /no lesson transcript captured/);
  assert.match(summaryAsk.user, /Typed: past forms were hard/, "the tutor's own words are the source");
  assert.match(homeworkAsk.user, new RegExp(FOCUS));
  assert.doesNotMatch(JSON.stringify(modelCalls), /data:audio|base64/);

  // The child's page key is not a recording consent: nothing was recorded.
  const sent = await store.getLesson(lesson.id);
  assert.equal(sent.capture, "tutor");
  assert.ok(sent.homework.sentAt, "the typed debrief is enough to build and send");
});

// ---------------------------------------------------------------------------
// 7. A failed transcription falls back to the typed answers
// ---------------------------------------------------------------------------

test("a failed transcription hands off the typed answers, with no audio or transcript to leak", async () => {
  const tutor = await makeTutor();
  const student = await makeStudent(tutor.id, { recordingConsent: { grantedAt: AT, grantedBy: "A. Parent (fictional)" } });
  const lesson = await makeLesson(student.id, {
    capture: "both",
    endedAt: AT,
    transcript: [],
    debrief: [{ promptId: "struggled", text: "Typed answer: past forms", source: "typed" }],
    patch: { debriefAt: AT },
  });

  const run = await runAutoHomework(lesson.id);
  assert.equal(run.ok, true);
  const summaryAsk = callsFor("LessonSummary")[0];
  const homeworkAsk = callsFor("Homework")[0];
  assert.ok(summaryAsk && homeworkAsk);
  assert.match(summaryAsk.system, /Both voices were recorded/);
  assert.match(summaryAsk.user, /no lesson transcript captured/);
  assert.match(summaryAsk.user, /Typed answer: past forms/);
  assert.ok((await store.getLesson(lesson.id)).homework.sentAt);
  assert.doesNotMatch(JSON.stringify(modelCalls), /data:audio|base64/);
  assert.doesNotMatch(homeworkAsk.user, /no lesson transcript captured/, "the build reads the summary, not the failed recording");
});

// ---------------------------------------------------------------------------
// 8. A live edit to the plan card after the lesson changes nothing
// ---------------------------------------------------------------------------

test("a plan card edited after the lesson does not change what the handoff reads", async () => {
  const tutor = await makeTutor();
  const student = await makeStudent(tutor.id);
  const plan = await makePlanWithCard(tutor.id, student.id);
  const lesson = await makeLesson(student.id, {
    planCard: { planId: plan.id, cardId: CARD.id },
    endedAt: AT,
    transcript: [{ t: 0, text: "We went to the zoo and saw a lion." }],
    debrief: [{ promptId: "covered", text: "went and saw", source: "said" }],
    patch: { debriefAt: AT },
  });
  // What the lesson was taught from, kept at the start (F10-T02).
  await linkLesson({ planId: plan.id, cardId: CARD.id }, lesson.id);

  // The tutor edits the card afterwards: a new word, a new goal.
  const edited = await updateCard(plan.id, CARD.id, () => ({ words: ["bought"], goal: "Go shopping" }));
  assert.deepEqual(edited.card.words, ["bought"]);

  const run = await runAutoHomework(lesson.id);
  assert.equal(run.ok, true);
  const planAsk = callsFor("PlanCheck")[0];
  const homeworkAsk = callsFor("Homework")[0];
  assert.ok(planAsk && homeworkAsk);
  assert.match(planAsk.user, /the word "went"/);
  assert.doesNotMatch(planAsk.user, /the word "bought"/, "the check still reads the plan as the lesson was taught");
  assert.match(homeworkAsk.user, /The lesson's planned words: went, saw/);
  assert.doesNotMatch(homeworkAsk.user, /bought|Go shopping/, "the edited card never reaches the built homework");

  const saved = await store.getLesson(lesson.id);
  assert.ok(saved.planCheck.done.includes(wordPoint("went")));
  assert.ok(!saved.planCheck.done.includes(wordPoint("bought")));
  // And the handoff's own reading agrees with what was saved.
  const context = await lessonContext(saved);
  assert.deepEqual(context.notReached, []);
  assert.ok(describeLessonContext(context).includes('the word "went"'));
  assert.ok(!describeLessonContext(context).includes('the word "bought"'));
});

// ---------------------------------------------------------------------------
// 9. A skipped topic is marked not reached, not quietly practised
// ---------------------------------------------------------------------------

test("a skipped topic is marked not reached and the build is told not to use it", async () => {
  const tutor = await makeTutor();
  const student = await makeStudent(tutor.id);
  const card = { ...CARD, words: ["went", "saw", "ate"] };
  const plan = await makePlanWithCard(tutor.id, student.id, card);
  const lesson = await makeLesson(student.id, {
    planCard: { planId: plan.id, cardId: card.id },
    endedAt: AT,
    transcript: [{ t: 0, text: "We went to the zoo and saw a lion." }],
    debrief: [{ promptId: "covered", text: "went and saw", source: "said" }],
    patch: {
      debriefAt: AT,
      // A check that recorded two words reached and one never taught.
      planCheck: {
        done: [card.goal, wordPoint("went"), wordPoint("saw")],
        partial: [],
        missed: [wordPoint("ate")],
        unclear: [],
        at: AT,
      },
    },
  });

  const run = await runAutoHomework(lesson.id);
  assert.equal(run.ok, true);
  const homeworkAsk = callsFor("Homework")[0];
  const planAsks = callsFor("PlanCheck");
  assert.equal(planAsks.length, 0, "the existing check is read, not paid for again");
  assert.match(homeworkAsk.user, /Planned but NOT reached - do not use: the word "ate"/);
  assert.match(homeworkAsk.user, /The lesson's planned words: went, saw/);
  assert.match(homeworkAsk.system, /A point planned but\s+NOT reached is not used anywhere/);

  const saved = await store.getLesson(lesson.id);
  assert.equal(saved.planCheck.missed[0], wordPoint("ate"));
  // The code can only prove exclusion for the games it builds itself
  // (trackExercises); a model-built set is instructed, not verified. F11-T05
  // holds the story/character exclusion proof; this file holds the handoff's.
});

// ---------------------------------------------------------------------------
// 10. Corrected evidence after the assignment was made
// ---------------------------------------------------------------------------

test("a corrected debrief after delivery never rewrites or re-sends the homework", async () => {
  const tutor = await makeTutor();
  const student = await makeStudent(tutor.id);
  const lesson = await makeLesson(student.id, {
    endedAt: AT,
    transcript: [{ t: 0, text: "I goed to the zoo." }],
    debrief: [{ promptId: "struggled", text: "past forms", source: "said" }],
    patch: { debriefAt: AT },
  });

  const run = await runAutoHomework(lesson.id);
  assert.equal(run.ok, true);
  const delivered = await store.getLesson(lesson.id);
  assert.ok(delivered.homework.sentAt);
  assert.equal(assignmentOf(delivered).status, "assigned");

  // The delivered summary was written at AT; the tutor then corrects the
  // debrief at LATER, so what is on the lesson is now behind the correction.
  await store.updateLesson(lesson.id, (current) => ({ summary: { ...current.summary, generatedAt: AT } }));
  const corrected = await store.updateLesson(lesson.id, {
    debrief: [{ promptId: "struggled", text: "still mixed up buyed and bought", source: "corrected" }],
    debriefAt: LATER,
  });
  assert.equal(summaryBehindDebrief(corrected), true, "the saved summary is now behind the debrief");
  assert.deepEqual(corrected.conflicts ?? [], []);

  // A repeat delivery attempt sees a sent homework and does nothing.
  const before = modelCalls.length;
  await runAutoHomework(corrected.id);
  await runAutoHomework(corrected.id);
  const still = await store.getLesson(lesson.id);
  assert.equal(modelCalls.length, before, "delivery already happened: no rebuild, no resend");
  assert.equal(still.homework.sentAt, delivered.homework.sentAt);
  assert.deepEqual(still.homework.exercises, delivered.homework.exercises);
  assert.equal(assignmentOf(still).status, "assigned");

  // The tutor rewrites the summary from the correction: the words change,
  // the homework already handed out does not.
  const rewritten = await summarizeOnce(corrected.id, corrected, student);
  assert.equal(rewritten.ok, true);
  const after = await store.getLesson(lesson.id);
  assert.match(after.summary.homeworkFocus, /buy\/bought/);
  assert.equal(summaryBehindDebrief(after), false);
  assert.equal(after.homework.sentAt, delivered.homework.sentAt);
  assert.deepEqual(after.homework.exercises, delivered.homework.exercises, "the delivered set is immutable");
});

// ---------------------------------------------------------------------------
// 11. Traceability and the cost baseline
// ---------------------------------------------------------------------------

test("the handoff is traceable, and its cost is arithmetic on a fixed fixture", async (t) => {
  const tutor = await makeTutor();
  const student = await makeStudent(tutor.id, { profile: { ...PROFILE, tutorNotes: PRIVATE_NOTE } });
  const plan = await makePlanWithCard(tutor.id, student.id);
  const lesson = await makeLesson(student.id, {
    planCard: { planId: plan.id, cardId: CARD.id },
    endedAt: AT,
    transcript: [{ t: 0, text: `Tutor: ${SAID_MARKER}.` }],
    debrief: [{ promptId: "struggled", text: "past forms", source: "said" }],
    patch: { debriefAt: AT, privateNote: PRIVATE_NOTE },
  });

  const started = performance.now();
  const run = await runAutoHomework(lesson.id);
  const wallMs = performance.now() - started;
  assert.equal(run.ok, true);

  // What the handoff used is on the record: summary (with focus), plan check.
  const saved = await store.getLesson(lesson.id);
  assert.match(saved.summary.homeworkFocus, /go\/went/);
  assert.equal(saved.summary.model, "deepseek-v4-pro");
  assert.ok(saved.planCheck?.done.length, "the plan check is kept with the lesson");
  assert.equal(saved.autoFailed, undefined);
  assert.equal(assignmentOf(saved).lessonId, lesson.id);
  assert.equal(assignmentOf(saved).studentId, student.id);

  // One fixture: the stub reports 2000 prompt / 500 completion tokens for
  // every call; prices are usageCost.ts's placeholders (env overrides unset):
  // pro $1.32/$3.96, flash $0.30/$1.20 per 1M (peak rate). No live call, no live figure.
  const month = new Date().toISOString().slice(0, 7);
  const mine = async () => (await readUsage(month)).filter((e) => e.studentId === student.id);
  assert.ok(await waitFor(async () => (await mine()).length >= 4), "the calls were recorded");
  const usage = await mine();
  assert.deepEqual(
    usage.map((e) => e.purpose).sort(),
    ["lesson_homework", "lesson_summary", "lesson_summary", "parent_message"],
    "summary, plan check, parent message and build each carry their purpose",
  );
  assert.deepEqual(
    usage.map((e) => e.model).sort(),
    ["deepseek-flash", "deepseek-flash", "deepseek-v4-pro", "deepseek-v4-pro"],
  );
  assert.ok(usage.every((e) => e.lessonId === lesson.id && e.tutorId === tutor.id), "ids only, no words");
  assert.doesNotMatch(JSON.stringify(usage), /Zara|PRIVATE-TUTOR-NOTE|PIANO/);

  // Each recorded amount is costOf() on the same fixture, and the sum is
  // the handoff's cost: summary 0.00462 + plan check 0.0012 + parent 0.00462
  // + homework 0.0012 = 0.01164 USD.
  for (const entry of usage) {
    const expected =
      Math.round(
        costOf({ meter: "tokens", model: entry.model, inputTokens: entry.inputTokens, outputTokens: entry.outputTokens }, {}) *
          1e8,
      ) / 1e8;
    assert.equal(entry.costUsd, expected);
  }
  const summary = summariseUsage(usage);
  assert.equal(summary.total.calls, 4);
  assert.equal(summary.total.failed, 0);
  assert.ok(Math.abs(summary.total.costUsd - 0.01164) < 1e-12, `got ${summary.total.costUsd}`);

  // The latency measured here is the stub pipeline's own wall clock, not a
  // model's: no real call is made, so this is a harness number, reported as
  // such. The real per-lesson latency is an open live-run item (F11/F12).
  t.diagnostic(`handoff wall clock (stubbed, not model latency): ${wallMs.toFixed(1)} ms`);
  t.diagnostic(`handoff cost on the fixed fixture: $${summary.total.costUsd.toFixed(5)} (4 calls)`);
  assert.ok(wallMs >= 0 && wallMs < 5000, `stub pipeline took ${wallMs.toFixed(1)} ms`);
});
