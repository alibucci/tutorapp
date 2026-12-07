/**
 * Live lesson routes (F05-T03 slice 2): tutor auth and ownership, joining
 * with a child's own link plus the short code, admission, the one current
 * check, server marking, idempotent answers, polling state and 304s.
 *
 * Fictional children and ids only. The store writes under process.cwd()/data,
 * so the temp folder is entered before the app modules are imported. No model
 * is called. The route handlers are called directly with Request objects; the
 * only fake is the signed-in session (the store auth cookie is not available
 * outside a browser request).
 *
 * Run with `npm test`.
 */
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { registerHooks } from "node:module";
import { test } from "node:test";

const ROOT = mkdtempSync(path.join(tmpdir(), "aloudli-live-routes-"));
process.chdir(ROOT);
process.env.LEARNING_TUTORS = "*";
process.env.LESSON_PLANS_TUTORS = "*";

// The routes read the tutor session from @/lib/auth. Replace that one module
// with a small in-memory switch: the cookies() request context is the only
// part that cannot exist in a node:test process.
const AUTH = `data:text/javascript,${encodeURIComponent(`
export function getSession() { return globalThis.__liveRouteSession ?? null; }
export function getFamilySession() { return null; }
export function requireSession() { return globalThis.__liveRouteSession; }
`)}`;
registerHooks({
  resolve(specifier, context, next) {
    if (specifier === "@/lib/auth") return { url: AUTH, shortCircuit: true };
    return next(specifier, context);
  },
});

const store = await import("../src/lib/store.ts");
const { POST: openSessionRoute } = await import("../src/app/api/live/route.ts");
const { PATCH: sessionRoute } = await import("../src/app/api/live/[id]/route.ts");
const { GET: stateRoute } = await import("../src/app/api/live/[id]/state/route.ts");
const { POST: joinRoute } = await import("../src/app/api/live/[id]/join/route.ts");
const { POST: answerRoute } = await import("../src/app/api/live/[id]/answers/route.ts");

const T0 = "2026-12-08T09:00:00.000Z";
let seq = 0;

const asTutor = (tutor) => {
  globalThis.__liveRouteSession = { role: "tutor", id: tutor.id, name: tutor.name, v: tutor.tokenVersion };
};
const asAdmin = () => {
  globalThis.__liveRouteSession = { role: "admin", id: "superadmin", name: "Administrator" };
};
const asNobody = () => {
  globalThis.__liveRouteSession = null;
};

const post = (body) => new Request("http://localhost/api/live", {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify(body),
});
const get = (url) => new Request(url, { method: "GET" });
const patch = (body) => new Request("http://localhost/api/live/x", {
  method: "PATCH",
  headers: { "content-type": "application/json" },
  body: JSON.stringify(body),
});

async function read(res) {
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null, text };
}

const call = (handler, request, params = {}) => handler(request, { params: Promise.resolve(params) });

/** A tutor, child, plan card with two live checks, and a lesson taught from it. */
async function fixture(admission = "admit") {
  const n = ++seq;
  const now = new Date(T0).toISOString();
  const tutor = await store.createTutor({ email: `live${n}@example.test`, name: `Tutor ${n}`, passwordHash: "test-hash" });
  const student = await store.createStudent(`Child ${n}`, tutor.id);
  const other = await store.createStudent(`Other ${n}`, tutor.id);
  const firstCheck = {
    id: `chk-${n}-a`,
    version: 1,
    mode: "practice",
    exercise: {
      kind: "choose",
      title: "Pick the past tense",
      topic: "Past simple",
      rounds: [{ sentence: "I ___ home.", options: ["went", "go", "goes"], answer: 0, why: "Past simple." }],
    },
  };
  const secondCheck = {
    id: `chk-${n}-b`,
    version: 1,
    mode: "check",
    exercise: {
      kind: "choose",
      title: "Pick the animal",
      topic: "Animals",
      rounds: [{ sentence: "A ___ says meow.", options: ["cat", "dog"], answer: 0, why: "A cat." }],
    },
  };
  const card = {
    id: `card-${n}`,
    topic: "Past simple",
    words: [],
    goal: "",
    source: "tutor",
    status: "planned",
    updatedAt: now,
    materials: {
      slides: [
        { id: `s-${n}-a`, part: "activity", title: "Check one", check: firstCheck },
        { id: `s-${n}-b`, part: "activity", title: "Check two", check: secondCheck },
      ],
      sheets: [],
      videos: [],
      builtAt: now,
    },
  };
  const plan = await store.createPlan({ tutorId: tutor.id, studentId: student.id, durationMinutes: 45 });
  await store.updatePlan(plan.id, { cards: [card] });
  const lesson = await store.createLesson({
    title: `Live lesson ${n}`,
    mode: "online",
    studentId: student.id,
    capture: "tutor",
    language: "en",
    planCard: { planId: plan.id, cardId: card.id },
  });
  return { tutor, student, other, plan, card, lesson, firstCheck, secondCheck, admission };
}

async function open(fx, extra = {}) {
  asTutor(fx.tutor);
  const res = await read(await call(openSessionRoute, post({ lessonId: fx.lesson.id, admission: fx.admission, ...extra })));
  assert.equal(res.status, 200, `open: ${res.text}`);
  return res.body;
}

async function join(sessionId, key, code) {
  return read(await call(joinRoute, post({ key, code }), { id: sessionId }));
}

async function answer(sessionId, key, result) {
  return read(await call(answerRoute, post({ key, result }), { id: sessionId }));
}

async function act(sessionId, body) {
  return read(await call(sessionRoute, patch(body), { id: sessionId }));
}

async function childStateOf(sessionId, key) {
  return read(
    await call(stateRoute, get(`http://localhost/api/live/${sessionId}/state?key=${encodeURIComponent(key)}`), {
      id: sessionId,
    }),
  );
}

async function tutorStateOf(sessionId) {
  return read(await call(stateRoute, get(`http://localhost/api/live/${sessionId}/state`), { id: sessionId }));
}

// ---------------------------------------------------------------------------

test("only the owning tutor, while learning is open, can start a live session", async () => {
  const fx = await fixture();
  asNobody();
  assert.equal((await read(await call(openSessionRoute, post({ lessonId: fx.lesson.id })))).status, 404, "signed out");

  asAdmin();
  assert.equal((await read(await call(openSessionRoute, post({ lessonId: fx.lesson.id })))).status, 404, "admin is not a tutor session");

  asTutor(fx.tutor);
  delete process.env.LEARNING_TUTORS;
  assert.equal((await read(await call(openSessionRoute, post({ lessonId: fx.lesson.id })))).status, 404, "continuous learning closed");
  process.env.LEARNING_TUTORS = "*";

  const opened = await open(fx);
  assert.match(opened.joinCode, /^[A-HJ-NP-Z2-9]{6}$/);
  const stored = await store.getLiveSessionRecord(opened.id);
  assert.equal(stored.tutorId, fx.tutor.id);
  assert.equal(stored.lessonId, fx.lesson.id);
  assert.equal(stored.rev, 0);
  assert.equal((await store.listLiveSessionRecords(fx.tutor.id)).length, 1);
});

test("a tutor cannot open a session on another tutor's lesson", async () => {
  const mine = await fixture();
  const theirs = await fixture();
  asTutor(mine.tutor);
  const res = await read(await call(openSessionRoute, post({ lessonId: theirs.lesson.id })));
  assert.equal(res.status, 404);
});

test("a child joins with their own link and the code; wrong code, wrong child and wrong key are refused", async () => {
  const fx = await fixture();
  const opened = await open(fx);

  const wrongCode = await join(opened.id, fx.student.studentKey, "ZZZ999");
  assert.equal(wrongCode.status, 403);
  assert.match(wrongCode.body.error, /code/i);

  const wrongChild = await join(opened.id, fx.other.studentKey, opened.joinCode);
  assert.equal(wrongChild.status, 403, "same tutor, not in this lesson");

  const outsider = (await fixture()).student;
  const wrongKey = await join(opened.id, outsider.studentKey, opened.joinCode);
  assert.equal(wrongKey.status, 403, "another tutor's child is not in this lesson");

  const joined = await join(opened.id, fx.student.studentKey, opened.joinCode.toLowerCase());
  assert.equal(joined.status, 200);
  assert.equal(joined.body.state.joined, true);
  assert.equal(joined.body.state.admitted, false, "admission session waits for the tutor");
  assert.equal(joined.body.state.rev, 1);
});

test("the child's state payload is stateFor() only: no peers, no names, no answers", async () => {
  const fx = await fixture("code");
  const opened = await open(fx);
  await join(opened.id, fx.student.studentKey, opened.joinCode);
  await join(opened.id, fx.other.studentKey, opened.joinCode).catch(() => {});

  const res = await read(await call(stateRoute, get(`http://localhost/api/live/${opened.id}/state?key=${fx.student.studentKey}`), { id: opened.id }));
  assert.equal(res.status, 200);
  assert.deepEqual(Object.keys(res.body).sort(), ["admitted", "expiresIn", "joined", "open", "rev"]);
  assert.equal("members" in res.body, false);
  assert.equal("currentCheckId" in res.body, false, "nothing is in front of the class yet");
  assert.doesNotMatch(res.text, new RegExp(fx.other.id));
  assert.doesNotMatch(res.text, /Child \d|Other \d|members|right/i);
});

test("the tutor sees the roster and current check; another tutor gets a 404", async () => {
  const fx = await fixture();
  const opened = await open(fx);
  await join(opened.id, fx.student.studentKey, opened.joinCode);
  asTutor(fx.tutor);
  const tutorState = await read(await call(stateRoute, get(`http://localhost/api/live/${opened.id}/state`), { id: opened.id }));
  assert.equal(tutorState.status, 200);
  assert.deepEqual(tutorState.body.members.map((m) => m.studentId), [fx.student.id]);
  assert.equal(tutorState.body.open, true);

  const other = (await fixture()).tutor;
  asTutor(other);
  const denied = await read(await call(stateRoute, get(`http://localhost/api/live/${opened.id}/state`), { id: opened.id }));
  assert.equal(denied.status, 404);
});

test("admission is required before answering, and bumps the revision", async () => {
  const fx = await fixture();
  const opened = await open(fx);
  await join(opened.id, fx.student.studentKey, opened.joinCode);

  const waiting = await answer(opened.id, fx.student.studentKey, {
    id: "answer-waiting-1",
    checkId: fx.firstCheck.id,
    round: 0,
    reply: 0,
  });
  assert.equal(waiting.status, 403, "not admitted yet");

  await act(opened.id, { action: "advance", checkId: fx.firstCheck.id });
  const beforeAdmit = await answer(opened.id, fx.student.studentKey, {
    id: "answer-waiting-2",
    checkId: fx.firstCheck.id,
    round: 0,
    reply: 0,
  });
  assert.equal(beforeAdmit.status, 403, "still not admitted");

  const admitted = await act(opened.id, { action: "admit", studentId: fx.student.id });
  assert.equal(admitted.status, 200);
  assert.ok(admitted.body.rev > 1);

  const allowed = await answer(opened.id, fx.student.studentKey, {
    id: "answer-admitted-1",
    checkId: fx.firstCheck.id,
    round: 0,
    reply: 0,
    right: false,
  });
  assert.equal(allowed.status, 200);
  assert.equal(allowed.body.saved, true);
  assert.equal(allowed.body.right, true, "marked on the server, the page's right is ignored");
  assert.equal(allowed.body.attempt, 1);
});

test("a check hides the verdict until the tutor says; a practice game may show it", async () => {
  const fx = await fixture("verdict");
  const opened = await open(fx);
  await join(opened.id, fx.student.studentKey, opened.joinCode);
  await act(opened.id, { action: "admit", studentId: fx.student.id });

  await act(opened.id, { action: "advance", checkId: fx.secondCheck.id });
  const checked = await answer(opened.id, fx.student.studentKey, {
    id: "check-verdict-1",
    checkId: fx.secondCheck.id,
    round: 0,
    reply: 0,
  });
  assert.equal(checked.status, 200);
  assert.equal(checked.body.saved, true, "the answer is kept");
  assert.equal("right" in checked.body, false, "the verdict never leaves the server for a check");

  await act(opened.id, { action: "advance", checkId: fx.firstCheck.id });
  const practised = await answer(opened.id, fx.student.studentKey, {
    id: "practice-verdict-1",
    checkId: fx.firstCheck.id,
    round: 0,
    reply: 0,
  });
  assert.equal(practised.status, 200);
  assert.equal(practised.body.right, true, "a practice game may answer at once");
});

test("a duplicate result id is kept once and gets the first verdict", async () => {
  const fx = await fixture("code");
  const opened = await open(fx);
  await join(opened.id, fx.student.studentKey, opened.joinCode);
  await act(opened.id, { action: "advance", checkId: fx.firstCheck.id });

  const result = { id: "same-answer-1234", checkId: fx.firstCheck.id, round: 0, reply: 1 };
  const first = await answer(opened.id, fx.student.studentKey, result);
  assert.equal(first.status, 200);
  assert.equal(first.body.right, false);
  const again = await answer(opened.id, fx.student.studentKey, result);
  assert.equal(again.status, 200);
  assert.equal(again.body.duplicate, true);
  assert.equal(again.body.right, false, "the first verdict stays");

  const card = (await store.getPlan(fx.plan.id)).cards.find((c) => c.id === fx.card.id);
  assert.equal((card.live ?? []).filter((r) => r.id === result.id).length, 1, "one copy on the card");
});

test("only the check in front of the class can be answered; advance bumps the revision", async () => {
  const fx = await fixture("code");
  const opened = await open(fx);
  await join(opened.id, fx.student.studentKey, opened.joinCode);

  const noCheck = await answer(opened.id, fx.student.studentKey, {
    id: "answer-no-check-1",
    checkId: fx.firstCheck.id,
    round: 0,
    reply: 0,
  });
  assert.equal(noCheck.status, 409, "nothing put in front of the class yet");

  const advanced = await act(opened.id, { action: "advance", checkId: fx.firstCheck.id });
  assert.equal(advanced.status, 200);
  assert.equal(advanced.body.currentCheckId, fx.firstCheck.id);

  const wrongCheck = await answer(opened.id, fx.student.studentKey, {
    id: "answer-wrong-check-1",
    checkId: fx.secondCheck.id,
    round: 0,
    reply: 0,
  });
  assert.equal(wrongCheck.status, 409, "an answer to another activity is refused");

  const wrongActivity = await act(opened.id, { action: "advance", checkId: "not-in-this-lesson" });
  assert.equal(wrongActivity.status, 400);

  asTutor(fx.tutor);
  const state = await read(await call(stateRoute, get(`http://localhost/api/live/${opened.id}/state`), { id: opened.id }));
  assert.equal(state.body.rev, 2, "join (1) and advance (2)");
  assert.equal(state.body.currentCheckId, fx.firstCheck.id);
});

test("closing the session blocks joins and answers, and keeps the record", async () => {
  const fx = await fixture("code");
  const opened = await open(fx);
  await join(opened.id, fx.student.studentKey, opened.joinCode);
  await act(opened.id, { action: "advance", checkId: fx.firstCheck.id });

  const closed = await act(opened.id, { action: "close" });
  assert.equal(closed.status, 200);
  assert.equal(closed.body.closed, true);

  const late = await join(opened.id, fx.other.studentKey, opened.joinCode);
  assert.equal(late.status, 409, "an expired/closed session takes no new child");
  const afterClose = await answer(opened.id, fx.student.studentKey, {
    id: "answer-closed-1",
    checkId: fx.firstCheck.id,
    round: 0,
    reply: 0,
  });
  assert.equal(afterClose.status, 409);

  const stored = await store.getLiveSessionRecord(opened.id);
  assert.equal(stored.status, "closed");
  assert.ok(stored.closedAt);
  assert.equal(stored.members.length, 1, "attendance stays");
});

test("cross-tutor answer, admit, advance, reveal, hide and close are all 404", async () => {
  const fx = await fixture();
  const opened = await open(fx);
  const other = (await fixture()).tutor;
  asTutor(other);

  assert.equal((await act(opened.id, { action: "advance", checkId: fx.firstCheck.id })).status, 404);
  assert.equal((await act(opened.id, { action: "admit", studentId: fx.student.id })).status, 404);
  assert.equal((await act(opened.id, { action: "reveal" })).status, 404);
  assert.equal((await act(opened.id, { action: "hide" })).status, 404);
  assert.equal((await act(opened.id, { action: "close" })).status, 404);
  const denied = await answer(opened.id, fx.student.studentKey, {
    id: "answer-other-tutor-1",
    checkId: fx.firstCheck.id,
    round: 0,
    reply: 0,
  });
  assert.equal(denied.status, 403, "the child has not joined this session");
});

test("a tutor-device session stores its mode, signs no child in, and still puts checks up", async () => {
  const fx = await fixture();
  asTutor(fx.tutor);
  const unsupported = await read(await call(openSessionRoute, post({ lessonId: fx.lesson.id, mode: "shared_device" })));
  assert.equal(unsupported.status, 400, "slice 3 offers student devices or this device only");

  const opened = await open(fx, { mode: "tutor_device" });
  assert.equal(opened.mode, "tutor_device");
  assert.equal((await store.getLiveSessionRecord(opened.id)).mode, "tutor_device");

  const refused = await join(opened.id, fx.student.studentKey, opened.joinCode);
  assert.equal(refused.status, 409);
  assert.match(refused.body.error, /tutor's device/i);

  // The tutor can still advance the lesson; no child device can answer it.
  assert.equal((await act(opened.id, { action: "advance", checkId: fx.firstCheck.id })).status, 200);
  const fromChild = await answer(opened.id, fx.student.studentKey, {
    id: "tutor-mode-answer-1",
    checkId: fx.firstCheck.id,
    round: 0,
    reply: 0,
  });
  assert.equal(fromChild.status, 409);
  assert.match(fromChild.body.error, /tutor's device/i);

  asTutor(fx.tutor);
  const state = await tutorStateOf(opened.id);
  assert.equal(state.body.mode, "tutor_device");
  assert.deepEqual(state.body.members, [], "there are no members on a tutor's device");
  assert.deepEqual(state.body.readings.attendance, []);
});

test("reveal belongs to the current check only, and hide puts the answer away", async () => {
  const fx = await fixture("code");
  const opened = await open(fx);
  await join(opened.id, fx.student.studentKey, opened.joinCode);

  const early = await act(opened.id, { action: "reveal" });
  assert.equal(early.status, 409, "nothing in front of the class to reveal");

  await act(opened.id, { action: "advance", checkId: fx.firstCheck.id });
  const before = await childStateOf(opened.id, fx.student.studentKey);
  assert.equal("reveal" in before.body, false);
  assert.doesNotMatch(before.text, /went/, "no unrevealed answer in the child's JSON");

  const shown = await act(opened.id, { action: "reveal" });
  assert.equal(shown.status, 200);
  assert.equal(shown.body.revealedCheckId, fx.firstCheck.id);

  const after = await childStateOf(opened.id, fx.student.studentKey);
  assert.deepEqual(after.body.reveal, { checkId: fx.firstCheck.id, answers: ["went"] });
  assert.match(after.text, /went/);

  const hidden = await act(opened.id, { action: "hide" });
  assert.equal(hidden.status, 200);
  assert.equal("revealedCheckId" in hidden.body, false);
  const quiet = await childStateOf(opened.id, fx.student.studentKey);
  assert.equal("reveal" in quiet.body, false);
  assert.doesNotMatch(quiet.text, /went/);
});

test("advancing clears the reveal, and the next check's answer is the only one shown", async () => {
  const fx = await fixture("code");
  const opened = await open(fx);
  await join(opened.id, fx.student.studentKey, opened.joinCode);
  await act(opened.id, { action: "advance", checkId: fx.firstCheck.id });
  await act(opened.id, { action: "reveal" });

  const moved = await act(opened.id, { action: "advance", checkId: fx.secondCheck.id });
  assert.equal(moved.status, 200);
  asTutor(fx.tutor);
  const tutor = await tutorStateOf(opened.id);
  assert.equal("revealedCheckId" in tutor.body, false, "advancing clears the reveal on the record");

  const child = await childStateOf(opened.id, fx.student.studentKey);
  assert.equal("reveal" in child.body, false);
  assert.doesNotMatch(child.text, /went/);

  await act(opened.id, { action: "reveal" });
  const shown = await childStateOf(opened.id, fx.student.studentKey);
  assert.deepEqual(shown.body.reveal, { checkId: fx.secondCheck.id, answers: ["cat"] });
  assert.doesNotMatch(shown.text, /went/, "an earlier check's answer never comes back");
});

test("the tutor's readings are per child, from the card, with no total and no score", async () => {
  const fx = await fixture("code");
  // The same lesson with two children in it: both may join, one answers.
  await store.updateLesson(fx.lesson.id, { groupStudentIds: [fx.student.id, fx.other.id] });
  const opened = await open(fx);
  await join(opened.id, fx.student.studentKey, opened.joinCode);
  await join(opened.id, fx.other.studentKey, opened.joinCode);
  await act(opened.id, { action: "advance", checkId: fx.firstCheck.id });
  const answered = await answer(opened.id, fx.student.studentKey, {
    id: "readings-answer-1",
    checkId: fx.firstCheck.id,
    round: 0,
    reply: 0,
  });
  assert.equal(answered.status, 200);

  asTutor(fx.tutor);
  const state = await tutorStateOf(opened.id);
  const readings = state.body.readings;
  assert.deepEqual(Object.keys(readings).sort(), ["access", "attendance", "participation", "performance"]);
  assert.deepEqual(readings.attendance.map((r) => r.studentId), [fx.student.id, fx.other.id]);
  assert.equal(readings.participation.find((r) => r.studentId === fx.student.id).answers, 1);
  assert.equal(readings.participation.find((r) => r.studentId === fx.other.id).answers, 0);
  assert.deepEqual(readings.performance.find((r) => r.studentId === fx.student.id), {
    studentId: fx.student.id,
    right: 1,
    answered: 1,
    notCounted: 0,
  });
  assert.equal("score" in readings, false, "no score");
  assert.equal("total" in readings, false, "no total");
  assert.doesNotMatch(JSON.stringify(readings), /"score"|"total"/i);
});

test("a child who comes back keeps the same membership, so Continue resumes the lesson", async () => {
  const fx = await fixture("code");
  const opened = await open(fx);
  const first = await join(opened.id, fx.student.studentKey, opened.joinCode);
  assert.equal(first.body.state.joined, true);
  assert.equal(first.body.state.admitted, true);

  // What the child's home does after "Continue": the same normal join, no
  // auto-answer and no other way in.
  const again = await join(opened.id, fx.student.studentKey, opened.joinCode);
  assert.equal(again.status, 200);
  assert.equal(again.body.state.joined, true);
  assert.equal(again.body.state.admitted, true);
  assert.equal(again.body.state.rev, first.body.state.rev, "a second tap is not a new arrival");

  asTutor(fx.tutor);
  const tutor = await tutorStateOf(opened.id);
  assert.equal(tutor.body.members.length, 1);
  assert.equal(tutor.body.readings.attendance.length, 1);
});

test("state answers 304 with an empty body when since equals the revision", async () => {
  const fx = await fixture("code");
  const opened = await open(fx);
  const joined = await join(opened.id, fx.student.studentKey, opened.joinCode);
  const rev = joined.body.state.rev;

  const child = await call(stateRoute, get(`http://localhost/api/live/${opened.id}/state?key=${fx.student.studentKey}&since=${rev}`), { id: opened.id });
  assert.equal(child.status, 304);
  assert.equal(await child.text(), "");

  asTutor(fx.tutor);
  const tutor = await call(stateRoute, get(`http://localhost/api/live/${opened.id}/state?since=${rev}`), { id: opened.id });
  assert.equal(tutor.status, 304);
  assert.equal(await tutor.text(), "");
});

test("a lesson's activity is the only one offered, and the code expires with the session", async () => {
  const fx = await fixture();
  const opened = await open(fx);
  const stored = await store.getLiveSessionRecord(opened.id);
  assert.equal(stored.expiresAt > stored.openedAt, true, "expiry is after opening");

  // Moving the clock past expiry is the rule the session engine already holds;
  // the route reads the record, so a stale session takes no answers.
  const past = new Date(Date.now() - 1000).toISOString();
  await store.updateLiveSessionRecord(opened.id, { expiresAt: past });
  const joined = await join(opened.id, fx.student.studentKey, opened.joinCode);
  assert.equal(joined.status, 410);
  assert.match(joined.body.error, /expired/i);
});
