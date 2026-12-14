/**
 * H184: a debrief edited while the auto-homework pipeline is mid-generation
 * must never be lost or silently superseded by what was generated before the
 * edit landed.
 *
 * The bug: runAutoHomework/once() dedupes by lesson id alone. A tutor's
 * second debrief save while the first save's pipeline run is still in
 * flight does not start a second run - it is swallowed into the one already
 * running, because the dedup key does not change. When that run's model
 * call finally resolves, writeSummary used to save the result under
 * whatever debrief was current at SAVE time, stamping summary.generatedAt
 * fresh - after the edit - so summaryBehindDebrief (generatedAt < debriefAt)
 * read it as current even though its content was generated from the OLD
 * debrief. The edit's own trigger never got its own run, so it was lost for
 * good.
 *
 * The fix (autoHomework.ts): writeSummary snapshots lesson.debriefAt before
 * calling the model, and refuses to save if the stored debriefAt moved on
 * while it was working. pipeline() recognises that specific "superseded,
 * not moved to another child" case and retries itself once, from a fresh
 * lesson read, so the edit that got swallowed is the one that actually
 * produces the saved summary. The same guard covers the final send lock.
 *
 * Node's single-threaded await ordering makes the race deterministic here:
 * the model stub performs the "concurrent" debrief edit itself, synchronously
 * within the awaited call, before resolving - no timers, no flakiness.
 *
 * Run with:
 *   node --import ./scripts/ts-resolve.mjs --test scripts/debriefRaceCondition.test.mjs
 */
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, test } from "node:test";

const ROOT = mkdtempSync(path.join(tmpdir(), "aloudli-debrief-race-"));
process.chdir(ROOT);
process.env.DEEPSEEK_API_KEY = "test-only";
delete process.env.RESEND_API_KEY;
delete process.env.TELEGRAM_BOT_TOKEN;
delete process.env.AGENCY_TENANTS;

const store = await import("../src/lib/store.ts");
const { runAutoHomework } = await import("../src/lib/autoHomework.ts");
const { summaryBehindDebrief } = await import("../src/lib/debrief.ts");

let modelCalls = [];
/** Called once per LessonSummary model call, before the stub answers it. */
let onSummaryCall = null;
/** Called once per Homework (games) model call, before the stub answers it. */
let onGamesCall = null;

const json = (content) =>
  new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(content) } }], usage: {} }), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  });

const SUMMARY = (whatMatters) => ({
  covered: ["go/went"],
  struggles: [],
  improvements: [],
  teachingSignals: [],
  whatMatters,
  nextLesson: [],
  homeworkFocus: "",
});
const GAMES = () => ({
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

globalThis.fetch = async (url, init) => {
  const href = String(url);
  if (!href.includes("api.deepseek.com")) return new Response("{}", { status: 599 });
  const body = JSON.parse(String(init?.body ?? "{}"));
  const system = body.messages?.[0]?.content ?? "";
  const user = body.messages?.[1]?.content ?? "";
  if (/"LessonSummary"/.test(system)) {
    modelCalls.push("summary");
    if (onSummaryCall) await onSummaryCall();
    return json(SUMMARY(/past tense/i.test(user) ? "Past tense" : "General"));
  }
  if (/"ParentMessage"/.test(system)) return json({ en: "A short message.", zh: "一条消息。" });
  if (/"Homework"/.test(system)) {
    modelCalls.push("games");
    if (onGamesCall) await onGamesCall();
    return json(GAMES());
  }
  return json({});
};

afterEach(() => {
  modelCalls = [];
  onSummaryCall = null;
  onGamesCall = null;
});

async function makeTutor() {
  return store.createTutor({
    email: `race-${Math.random().toString(36).slice(2)}@example.test`,
    name: "TEST Race Tutor (fictional)",
    passwordHash: "not-a-real-password",
  });
}

async function makeStudent(tutorId) {
  const created = await store.createStudent("Race Testling", tutorId);
  return store.updateStudent(created.id, { profile: { age: 9, level: "beginner", goal: "school" } });
}

// Real wall-clock "now" throughout, like production: debriefAt for the
// concurrent edit must be stamped live, at the moment it happens, so it
// naturally lands before the generatedAt the retry's real model call stamps
// moments later - not a fixed future offset, which only a real debrief edit
// earns.
const T1 = new Date().toISOString();

async function makeDebriefedLesson(studentId, debrief, debriefAt) {
  const lesson = await store.createLesson({
    title: "Weekend stories",
    mode: "online",
    capture: "tutor",
    language: "en",
    studentId,
    endedAt: T1,
    transcript: [{ t: 0, text: "What did you do at the weekend?" }],
    debrief,
  });
  return store.updateLesson(lesson.id, { debriefAt });
}

test("no concurrent edit: one model call, one save, never flagged stale (regression)", async () => {
  const tutor = await makeTutor();
  const student = await makeStudent(tutor.id);
  const lesson = await makeDebriefedLesson(student.id, [{ promptId: "covered", text: "We did past tense" }], T1);

  const run = await runAutoHomework(lesson.id);
  assert.equal(run.ok, true);

  const saved = await store.getLesson(lesson.id);
  assert.equal(modelCalls.filter((c) => c === "summary").length, 1, "exactly one summary call - no spurious retry");
  assert.equal(saved.debriefAt, T1);
  assert.equal(summaryBehindDebrief(saved), false);
  assert.ok(saved.summary);
});

test("debrief edited mid-generation: the stale result is discarded and the run retries itself to pick up the edit", async () => {
  const tutor = await makeTutor();
  const student = await makeStudent(tutor.id);
  const lesson = await makeDebriefedLesson(student.id, [{ promptId: "covered", text: "We did general stuff" }], T1);

  let edited = false;
  let editedAt;
  onSummaryCall = async () => {
    // Simulate the tutor's correction landing while this call is in flight -
    // exactly once, on the first summary call only. Stamped live, like a
    // real edit, so it naturally precedes the generatedAt the retry's own
    // call stamps moments later.
    if (edited) return;
    edited = true;
    editedAt = new Date().toISOString();
    await store.updateLesson(lesson.id, {
      debrief: [{ promptId: "covered", text: "We did past tense" }],
      debriefAt: editedAt,
    });
  };

  const run = await runAutoHomework(lesson.id);
  assert.equal(run.ok, true, run.ok ? "" : run.error);

  const saved = await store.getLesson(lesson.id);
  assert.equal(
    modelCalls.filter((c) => c === "summary").length,
    2,
    "the first (stale) attempt and a second attempt that actually reflects the edit",
  );
  assert.equal(saved.debriefAt, editedAt, "the edit that was swallowed into the running job is still the one that counts");
  assert.equal(saved.summary.whatMatters, "Past tense", "the SAVED summary reflects the new debrief, not the discarded one");
  assert.equal(summaryBehindDebrief(saved), false, "must not look fresh while actually being stale, nor look stale once correctly rebuilt");
  // The pipeline went on to build and send the homework from the corrected summary.
  assert.ok(saved.homework?.exercises?.length, "homework was still built, from the corrected run");
});

test("debrief keeps moving on every attempt: never saves a stale summary, even once the single retry budget is used up", async () => {
  const tutor = await makeTutor();
  const student = await makeStudent(tutor.id);
  const lesson = await makeDebriefedLesson(student.id, [{ promptId: "covered", text: "edit 0" }], T1);

  let n = 0;
  let lastEditAt;
  onSummaryCall = async () => {
    n++;
    if (n > 2) return;
    lastEditAt = new Date().toISOString();
    await store.updateLesson(lesson.id, { debrief: [{ promptId: "covered", text: `edit ${n}` }], debriefAt: lastEditAt });
  };

  const run = await runAutoHomework(lesson.id);
  // One bounded retry only: the second supersession is reported, not retried forever.
  assert.equal(run.ok, false);
  assert.equal(run.status, 409);

  const saved = await store.getLesson(lesson.id);
  assert.equal(saved.summary, undefined, "no summary was ever saved from either stale attempt");
  assert.equal(saved.debriefAt, lastEditAt, "the lesson itself still carries the latest edit, untouched by the discarded runs");
  assert.equal(modelCalls.filter((c) => c === "summary").length, 2, "one original attempt plus exactly one retry, then stop");

  // Idempotent and safe to call again once the debrief settles: a plain retry
  // (the tutor reopening the page, or the next trigger) now succeeds normally.
  const retried = await runAutoHomework(lesson.id);
  assert.equal(retried.ok, true);
  const final = await store.getLesson(lesson.id);
  assert.equal(final.debriefAt, lastEditAt);
  assert.equal(summaryBehindDebrief(final), false);
});

test("debrief edited AFTER the summary saved but DURING the games build: the stale summary and games are discarded, not just the send (H184 games-build follow-up)", async () => {
  const tutor = await makeTutor();
  const student = await makeStudent(tutor.id);
  const lesson = await makeDebriefedLesson(student.id, [{ promptId: "covered", text: "We did general stuff" }], T1);

  let edited = false;
  let editedAt;
  onGamesCall = async () => {
    // The summary has already been saved (under T1) by the time this fires -
    // only the games call is still in flight. Exactly once.
    if (edited) return;
    edited = true;
    editedAt = new Date().toISOString();
    await store.updateLesson(lesson.id, {
      debrief: [{ promptId: "covered", text: "We did past tense" }],
      debriefAt: editedAt,
    });
  };

  const run = await runAutoHomework(lesson.id);
  assert.equal(run.ok, true, run.ok ? "" : run.error);

  assert.equal(
    modelCalls.filter((c) => c === "summary").length,
    2,
    "the stale summary (built under T1) plus a real rebuild once the clear notices debriefAt moved past it",
  );
  assert.equal(
    modelCalls.filter((c) => c === "games").length,
    2,
    "the stale games build (its own save has no debriefAt guard, so it succeeds under the old summary) plus a rebuild from the corrected summary",
  );

  const saved = await store.getLesson(lesson.id);
  assert.equal(saved.debriefAt, editedAt, "the edit that landed during the games call is still the one that counts");
  assert.equal(saved.summary.whatMatters, "Past tense", "the SAVED summary reflects the edited debrief, not the one in flight when it landed");
  assert.equal(summaryBehindDebrief(saved), false, "not left looking stale once correctly rebuilt");
  assert.ok(saved.homework?.exercises?.length, "games were rebuilt, not left as the stale set the first build saved");
  assert.ok(saved.homework?.sentAt, "the corrected homework still goes out - this is not a second 409, just one extra round inside the same run");
});
