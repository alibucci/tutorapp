/**
 * Live lesson sessions (F05-T03, slice 1): the rules the tutor's session and
 * the child's link will rely on — who may join, who is let in, which check is
 * in front of the class, and the four readings that must stay apart.
 * Fictional children and ids only. Run with `npm test`.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  MEMBER_MAX,
  SESSION_TTL_MS,
  admittedMembers,
  advance,
  answerGuard,
  close,
  join,
  keepResult,
  makeJoinCode,
  newSession,
  readingsOf,
  removeMember,
  stateFor,
  admit,
} from "../src/lib/liveSession.ts";

const T0 = "2026-12-08T09:00:00.000Z";
const after = (minutes) => new Date(new Date(T0).getTime() + minutes * 60_000).toISOString();
const sessionOf = (over = {}) =>
  newSession({ id: "ls-1", lessonId: "les-1", tutorId: "tut-1", code: "ABC234", now: T0, ...over });

const answer = (over = {}) => ({
  id: "r1",
  at: T0,
  checkId: "c1",
  checkVersion: 1,
  round: 1,
  reply: { kind: "choose", choice: 0 },
  right: true,
  assistance: "none",
  attempt: 1,
  studentId: "stu-1",
  ...over,
});

test("a code is six characters a child can read out, with no look-alikes", () => {
  const code = makeJoinCode(() => 0.5);
  assert.equal(code.length, 6);
  assert.doesNotMatch(code, /[01OIl]/);
  assert.match(code, /^[A-HJ-NP-Z2-9]+$/);
});

test("a new session is open, empty, and expires on its own", () => {
  const s = sessionOf();
  assert.equal(s.status, "open");
  assert.equal(s.rev, 0);
  assert.equal(s.members.length, 0);
  assert.equal(new Date(s.expiresAt).getTime() - new Date(T0).getTime(), SESSION_TTL_MS);
});

test("the right child with the right code joins; the wrong code and the wrong child do not", () => {
  const s = sessionOf();
  assert.deepEqual(join(s, { studentId: "stu-1", code: "abc234", inLesson: true, now: T0 }).ok, true, "code is case-blind");
  assert.equal(join(s, { studentId: "stu-1", code: "ZZZ999", inLesson: true, now: T0 }).reason, "wrong_code");
  assert.equal(join(s, { studentId: "stu-9", code: "ABC234", inLesson: false, now: T0 }).reason, "not_in_lesson");
});

test("a code-only session lets the child in at the door; an admit session waits for the tutor", () => {
  const codeOnly = sessionOf({ admission: "code" });
  const joined = join(codeOnly, { studentId: "stu-1", code: "ABC234", inLesson: true, now: T0 });
  assert.equal(joined.ok, true);
  assert.ok(joined.member.admittedAt, "let in on the code");

  const admitted = sessionOf({ admission: "admit" });
  const waiting = join(admitted, { studentId: "stu-1", code: "ABC234", inLesson: true, now: T0 });
  assert.equal(waiting.ok, true);
  assert.equal(waiting.member.admittedAt, undefined, "waiting, not admitted");
  assert.equal(admittedMembers(waiting.session).length, 0);
  const letIn = admit(waiting.session, "stu-1", after(1));
  assert.equal(admittedMembers(letIn).length, 1);
  assert.ok(letIn.rev > waiting.session.rev, "the devices are told something changed");
});

test("no answer before the tutor admits, and none after a remove", () => {
  const s = sessionOf({ admission: "admit" });
  const j = join(s, { studentId: "stu-1", code: "ABC234", inLesson: true, now: T0 });
  const current = advance(j.session, "c1");
  assert.equal(answerGuard(current, "stu-1", { checkId: "c1", now: after(1) }).reason, "not_admitted");
  const admitted = admit(current, "stu-1", after(1));
  assert.equal(answerGuard(admitted, "stu-1", { checkId: "c1", now: after(2) }).ok, true);
  const gone = removeMember(admitted, "stu-1", after(3));
  assert.equal(answerGuard(gone, "stu-1", { checkId: "c1", now: after(4) }).reason, "not_joined");
});

test("a closed or expired session refuses joins and answers, and the code stops working", () => {
  const s = sessionOf({ admission: "code" });
  const j = join(s, { studentId: "stu-1", code: "ABC234", inLesson: true, now: T0 });
  const current = advance(j.session, "c1");
  assert.equal(answerGuard(current, "stu-1", { checkId: "c1", now: current.expiresAt }).reason, "expired");
  assert.equal(join(current, { studentId: "stu-2", code: "ABC234", inLesson: true, now: current.expiresAt }).reason, "expired");
  const shut = close(current, after(5));
  assert.equal(join(shut, { studentId: "stu-2", code: "ABC234", inLesson: true, now: after(6) }).reason, "closed");
  assert.equal(answerGuard(shut, "stu-1", { checkId: "c1", now: after(6) }).reason, "closed");
});

test("only the check in front of the class may be answered, and moving on bumps the revision", () => {
  const s = sessionOf({ admission: "code" });
  const j = join(s, { studentId: "stu-1", code: "ABC234", inLesson: true, now: T0 });
  assert.equal(answerGuard(j.session, "stu-1", { checkId: "c1", now: after(1) }).reason, "no_check");
  const one = advance(j.session, "c1");
  assert.equal(answerGuard(one, "stu-1", { checkId: "c0", now: after(1) }).reason, "wrong_check");
  assert.equal(answerGuard(one, "stu-1", { checkId: "c1", now: after(1) }).ok, true);
  const two = advance(one, "c2");
  assert.equal(two.rev, one.rev + 1);
  assert.equal(answerGuard(two, "stu-1", { checkId: "c1", now: after(2) }).reason, "wrong_check");
});

test("a child's device is told the current check and nothing about anyone else", () => {
  const s = sessionOf({ admission: "code" });
  const j = join(s, { studentId: "stu-1", code: "ABC234", inLesson: true, now: T0 });
  const j2 = join(j.session, { studentId: "stu-2", code: "ABC234", inLesson: true, now: T0 });
  const current = advance(j2.session, "c1");
  const state = stateFor(current, "stu-1", after(1));
  assert.deepEqual(Object.keys(state).sort(), ["admitted", "currentCheckId", "expiresIn", "joined", "open", "rev"]);
  assert.equal(state.currentCheckId, "c1");
  assert.equal(state.joined, true);
  assert.doesNotMatch(JSON.stringify(state), /stu-2/);
});

test("a second tap is not a second child, and coming back keeps the history", () => {
  const s = sessionOf({ admission: "code" });
  const first = join(s, { studentId: "stu-1", code: "ABC234", inLesson: true, now: T0 });
  const again = join(first.session, { studentId: "stu-1", code: "ABC234", inLesson: true, now: after(1) });
  assert.equal(again.ok, true);
  assert.equal(again.session.members.length, 1);
  assert.equal(again.session.members[0].joinedAt, T0, "the first arrival is the one kept");

  const gone = removeMember(again.session, "stu-1", after(2));
  const back = join(gone, { studentId: "stu-1", code: "ABC234", inLesson: true, now: after(3) });
  assert.equal(back.ok, true);
  assert.equal(back.session.members.length, 1, "no second row for the same child");
  assert.equal(back.session.members[0].joinedAt, T0, "history of the first arrival survives");
  assert.equal(back.session.members[0].leftAt, undefined);
});

test("a full classroom refuses the next child instead of dropping one", () => {
  const s = sessionOf({ admission: "code" });
  let room = s;
  for (let i = 0; i < MEMBER_MAX; i++) room = join(room, { studentId: `s${i}`, code: "ABC234", inLesson: true, now: T0 }).session;
  assert.equal(room.members.length, MEMBER_MAX);
  assert.equal(join(room, { studentId: "late", code: "ABC234", inLesson: true, now: T0 }).reason, "full");
});

test("an answer is kept once: a retried send is the same answer, not a second one", () => {
  const kept = keepResult([], answer());
  assert.equal(kept.length, 1);
  assert.equal(keepResult(kept, answer()).length, 1);
  assert.equal(keepResult(kept, answer({ id: "r2" })).length, 2);
});

test("attendance, access, participation and performance are four readings, never one score", () => {
  const s = sessionOf({ admission: "admit" });
  const joined = join(s, { studentId: "stu-1", code: "ABC234", inLesson: true, now: T0 }).session;
  const letIn = admit(joined, "stu-1", after(1));
  const current = advance(letIn, "c1");
  const four = readingsOf(current, [
    answer({ id: "a1", right: true }),
    answer({ id: "a2", right: false, at: after(2) }),
    answer({ id: "a3", right: true, skipped: true, at: after(3) }),
    answer({ id: "a4", right: true, voidedAt: after(4) }),
  ]);
  assert.equal(four.attendance.find((r) => r.studentId === "stu-1")?.joinedAt, T0);
  assert.ok(four.access.find((r) => r.studentId === "stu-1")?.admittedAt);
  assert.equal(four.participation.find((r) => r.studentId === "stu-1")?.answers, 3, "the struck-out answer is not counted");
  const perf = four.performance.find((r) => r.studentId === "stu-1");
  assert.deepEqual(perf, { studentId: "stu-1", right: 1, answered: 2, notCounted: 1 }, "the skipped answer is kept, not counted");
  // The four readings are separate fields with different shapes: no total, no rank.
  assert.deepEqual(Object.keys(four).sort(), ["access", "attendance", "participation", "performance"]);
});

test("a group session's readings are per child, and a peer's answers never appear in another child's row", () => {
  const s = sessionOf({ admission: "code" });
  let room = s;
  for (const id of ["stu-1", "stu-2"]) room = join(room, { studentId: id, code: "ABC234", inLesson: true, now: T0 }).session;
  room = advance(room, "c1");
  const four = readingsOf(room, [answer({ id: "a1", studentId: "stu-1", right: true }), answer({ id: "a2", studentId: "stu-2", right: false })]);
  assert.equal(four.participation.find((r) => r.studentId === "stu-1")?.answers, 1);
  assert.equal(four.participation.find((r) => r.studentId === "stu-2")?.answers, 1);
  assert.equal(four.performance.find((r) => r.studentId === "stu-1")?.right, 1);
  assert.equal(four.performance.find((r) => r.studentId === "stu-2")?.right, 0);
});
