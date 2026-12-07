/**
 * Live lesson modes and reveal (F05-T03 slice 3): the tutor-device mode that
 * takes no student devices, the explicit reveal that is the only way a child
 * device learns an answer (safeguard A), and the small amount of memory the
 * child's own device keeps for "Continue".
 *
 * Pure engine rules and the resume helper only; the route wiring is held in
 * liveRoutes.test.mjs. Fictional ids only. Run with `npm test`.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  advance,
  answerGuard,
  answerTexts,
  hide,
  join,
  newSession,
  reveal,
  stateFor,
} from "../src/lib/liveSession.ts";
import { clearLiveResume, liveResumeKey, readLiveResume, saveLiveResume } from "../src/lib/liveResume.ts";

const T0 = "2026-12-08T09:00:00.000Z";
const after = (minutes) => new Date(new Date(T0).getTime() + minutes * 60_000).toISOString();
const sessionOf = (over = {}) =>
  newSession({ id: "ls-1", lessonId: "les-1", tutorId: "tut-1", code: "ABC234", now: T0, ...over });

/** A check of any live kind, with one or more rounds. */
const checkOf = (kind, rounds, id = "c1") => ({ id, version: 1, mode: "check", exercise: { kind, title: "Activity", topic: "x", rounds } });
const choose = () =>
  checkOf("choose", [{ sentence: "I ___ home.", options: ["went", "go", "goes"], answer: 0, why: "Past simple." }]);

/** A session with the child joined and admitted. */
function admittedSession(over = {}) {
  const joined = join(sessionOf({ admission: "code", ...over }), {
    studentId: "stu-1",
    code: "ABC234",
    inLesson: true,
    now: T0,
  });
  assert.equal(joined.ok, true);
  return joined.session;
}

test("a session runs on student devices by default and keeps the mode it was opened in", () => {
  assert.equal(sessionOf().mode, "student_devices");
  assert.equal(sessionOf({ mode: "tutor_device" }).mode, "tutor_device");
  // The type keeps the future shared-device mode; slice 3 does not open it.
  assert.equal(sessionOf({ mode: "shared_device" }).mode, "shared_device");
});

test("a tutor-device session takes no child device, whatever code is typed", () => {
  const s = sessionOf({ mode: "tutor_device", admission: "code" });
  const right = join(s, { studentId: "stu-1", code: "ABC234", inLesson: true, now: T0 });
  assert.equal(right.ok, false);
  assert.equal(right.reason, "tutor_device");
  // The mode is answered before the code: there is no code that would work.
  assert.equal(join(s, { studentId: "stu-1", code: "ZZZ999", inLesson: true, now: T0 }).reason, "tutor_device");
  assert.equal(s.members.length, 0, "nobody was added");
});

test("no child device can answer a tutor-device session, even with a member record", () => {
  const s = {
    ...sessionOf({ mode: "tutor_device" }),
    currentCheckId: "c1",
    members: [{ studentId: "stu-1", joinedAt: T0, admittedAt: T0 }],
  };
  assert.equal(answerGuard(s, "stu-1", { checkId: "c1", now: after(1) }).reason, "tutor_device");
});

test("reveal marks the current check and bumps the revision; hide clears it", () => {
  const current = advance(sessionOf(), "c1");
  const shown = reveal(current, after(1));
  assert.equal(shown.revealedCheckId, "c1");
  assert.equal(shown.revealedAt, after(1));
  assert.ok(shown.rev > current.rev, "child devices are told something changed");

  const hidden = hide(shown);
  assert.equal("revealedCheckId" in hidden, false);
  assert.equal("revealedAt" in hidden, false);
  assert.ok(hidden.rev > shown.rev);
  assert.equal(hide(current), current, "hiding nothing changes nothing");
});

test("nothing to reveal before a check is in front of the class", () => {
  const s = sessionOf({ admission: "code" });
  assert.equal(reveal(s, after(1)), s);
  assert.equal(s.revealedCheckId, undefined);
});

test("advancing to another check clears the reveal without being asked", () => {
  const shown = reveal(advance(admittedSession(), "c1"), after(1));
  const moved = advance(shown, "c2");
  assert.equal(moved.currentCheckId, "c2");
  assert.equal("revealedCheckId" in moved, false);
  assert.equal("revealedAt" in moved, false);
});

test("a revealed current check carries its answer; before that the answer is absent", () => {
  const check = choose();
  const current = advance(admittedSession(), "c1");

  const quiet = stateFor(current, "stu-1", after(1), check);
  assert.equal("reveal" in quiet, false);
  assert.doesNotMatch(JSON.stringify(quiet), /went/, "no unrevealed answer in the payload");

  const shown = reveal(current, after(1));
  const loud = stateFor(shown, "stu-1", after(2), check);
  assert.deepEqual(loud.reveal, { checkId: "c1", answers: ["went"] });
  assert.match(JSON.stringify(loud), /went/);
});

test("a waiting child is not shown the answer, even once the class's check is revealed", () => {
  const check = choose();
  const waiting = join(sessionOf({ admission: "admit" }), {
    studentId: "stu-1",
    code: "ABC234",
    inLesson: true,
    now: T0,
  });
  assert.equal(waiting.ok, true);
  const shown = reveal(advance(waiting.session, "c1"), after(1));
  const state = stateFor(shown, "stu-1", after(2), check);
  assert.equal(state.admitted, false);
  assert.equal("reveal" in state, false);
});

test("a stale reveal for another check is never attached to the current one", () => {
  const check = { ...choose(), id: "c2" };
  const stale = { ...reveal(advance(admittedSession(), "c1"), after(1)), currentCheckId: "c2" };
  const state = stateFor(stale, "stu-1", after(2), check);
  assert.equal("reveal" in state, false);
  assert.doesNotMatch(JSON.stringify(state), /went/);
});

test("the answer text is worded for the child: option, sentence, order, keep or send away", () => {
  assert.deepEqual(answerTexts(choose().exercise), ["went"]);
  assert.deepEqual(
    answerTexts(checkOf("words", [{ meaning: "cat", options: ["cat", "dog"], answer: 0, why: "" }]).exercise),
    ["cat"],
  );
  assert.deepEqual(
    answerTexts(checkOf("questions", [{ question: "Who?", options: ["Ann", "Ben"], answer: 1, why: "" }]).exercise),
    ["Ben"],
  );
  assert.deepEqual(
    answerTexts(checkOf("build", [{ answer: ["I", "went", "home"], why: "" }]).exercise),
    ["I went home"],
  );
  assert.deepEqual(
    answerTexts(checkOf("order", [{ events: ["Opened it", "Read it"], why: "" }]).exercise),
    ["Opened it → Read it"],
  );
  assert.deepEqual(
    answerTexts(
      checkOf("catch", [
        { word: "walked", keep: true },
        { word: "goed", keep: false },
      ]).exercise,
    ),
    ["Keep it", "Send it away"],
  );
});

test("a child's device remembers its session and forgets it on request", () => {
  const memory = new Map();
  const store = {
    getItem: (k) => memory.get(k) ?? null,
    setItem: (k, v) => memory.set(k, v),
    removeItem: (k) => memory.delete(k),
  };
  assert.equal(readLiveResume("key-1", store), null);
  saveLiveResume("key-1", "ls-1", T0, store);
  assert.deepEqual(readLiveResume("key-1", store), { sessionId: "ls-1", at: T0 });
  assert.ok(memory.has(liveResumeKey("key-1")));
  assert.equal(readLiveResume("key-2", store), null, "another child's device sees nothing");
  clearLiveResume("key-1", store);
  assert.equal(readLiveResume("key-1", store), null);
});
