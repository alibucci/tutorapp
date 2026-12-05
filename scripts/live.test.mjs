/**
 * Live lesson answers (F05-T02, T04, T05): what the server keeps, how a
 * correction is kept, and how an answer becomes a learner's evidence - once,
 * only for the child the tutor named, and never for the class. Fictional
 * learners and lessons only. Run with `npm test`.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { assessSkill, readEvidence } from "../src/lib/evidence.ts";
import { learnerEvidence } from "../src/lib/learningEvidence.ts";
import {
  AnswerIn,
  FixIn,
  LIVE_KEPT,
  attemptFor,
  liveEvidenceOf,
  liveSummary,
  liveWriteFor,
  reattribute,
  recordAnswer,
  roundOutcome,
  voidResult,
} from "../src/lib/live.ts";
import { EvidenceRefIn, applyMemoryWrite, tutorActor } from "../src/lib/memoryPolicy.ts";

const T0 = "2026-11-10T10:00:00.000Z";
const at = (s) => new Date(Date.parse(T0) + s * 1000).toISOString();
const tutor = tutorActor({ id: "t1", role: "tutor" });

const choose = {
  kind: "choose",
  title: "Pick the right word",
  topic: "Past simple",
  rounds: [
    { sentence: "Yesterday I ___ to the park.", options: ["go", "went"], answer: 1, why: "Past." },
    { sentence: "She ___ a cake last week.", options: ["made", "makes"], answer: 0, why: "Last week: past." },
    { sentence: "We ___ football on Monday.", options: ["play", "played"], answer: 1, why: "Monday has gone." },
  ],
};
const CHECK = { id: "chk-1", version: 2, mode: "practice", exercise: choose, objectiveIds: ["obj-1"] };

const card = (over = {}) => ({
  id: "card-1",
  topic: "Last weekend",
  words: [],
  goal: "",
  source: "tutor",
  status: "planned",
  updatedAt: T0,
  materials: { slides: [{ id: "sl-1", part: "activity", title: "Check", layout: "check", check: CHECK }], sheets: [], videos: [], builtAt: T0 },
  blueprint: { objectives: [{ id: "obj-1", text: "Talk about last weekend", skill: "Past simple" }] },
  ...over,
});
const LEARNERS = ["s-ana", "s-ben"];
const ctx = (s = 0) => ({ learners: LEARNERS, now: at(s) });

let n = 0;
const answer = (over = {}) => AnswerIn.parse({ id: `answer-${String(++n).padStart(4, "0")}`, checkId: "chk-1", checkVersion: 2, round: 0, reply: 1, assistance: "independent", ...over });

/** Answers in order onto a card, as the route does under the plan's lock. */
function play(c, answers) {
  let live = c.live ?? [];
  answers.forEach((a, i) => {
    const r = recordAnswer({ ...c, live }, a, ctx(i));
    assert.ok(r.ok && !r.duplicate, r.error);
    live = r.live;
  });
  return { ...c, live };
}

// ---------------------------------------------------------------------------
// Taking an answer
// ---------------------------------------------------------------------------

test("an answer is marked on the server with the shared marking", () => {
  const right = recordAnswer(card(), answer({ reply: 1, studentId: "s-ana" }), ctx());
  assert.equal(right.ok && right.result.right, true);
  const wrong = recordAnswer(card(), answer({ reply: 0 }), ctx());
  assert.equal(wrong.ok && wrong.result.right, false);
  assert.equal(wrong.ok && wrong.result.studentId, undefined, "nobody named: the class, never pinned on anyone");
});

test("the same answer sent twice is kept once and gets the first verdict", () => {
  const a = answer({ reply: 0, studentId: "s-ana" });
  const first = recordAnswer(card(), a, ctx());
  assert.ok(first.ok && !first.duplicate);
  const again = recordAnswer({ ...card(), live: first.live }, { ...a, reply: 1 }, ctx(5));
  assert.ok(again.ok && again.duplicate);
  assert.equal(again.result.right, false);
  assert.equal(again.result.at, at(0));
});

test("attempts are counted on the server, per round and per child or the class", () => {
  const c = play(card(), [
    answer({ reply: 0, studentId: "s-ana" }),
    answer({ reply: 1, studentId: "s-ana", attempt: 99 }),
    answer({ reply: 1, studentId: "s-ben" }),
    answer({ reply: 1 }),
    answer({ reply: 0, round: 1, studentId: "s-ana" }),
  ]);
  assert.deepEqual(
    c.live.map((r) => [r.studentId ?? "class", r.round, r.attempt]),
    [
      ["s-ana", 0, 1],
      ["s-ana", 0, 2],
      ["s-ben", 0, 1],
      ["class", 0, 1],
      ["s-ana", 1, 1],
    ],
  );
});

test("an unknown or changed activity is refused in plain words", () => {
  const gone = recordAnswer(card(), answer({ checkId: "chk-gone" }), ctx());
  assert.equal(gone.ok, false);
  assert.equal(gone.status, 409);
  assert.match(gone.error, /no longer in the lesson/);
  const stale = recordAnswer(card(), answer({ checkVersion: 1 }), ctx());
  assert.equal(stale.ok, false);
  assert.equal(stale.status, 409);
  assert.match(stale.error, /changed after the slides were opened/);
});

test("a child who is not in this plan cannot be named", () => {
  const r = recordAnswer(card(), answer({ studentId: "s-from-another-plan" }), ctx());
  assert.equal(r.ok, false);
  assert.equal(r.status, 400);
  assert.match(r.error, /not in this lesson's plan/);
});

test("answers that do not fit, rounds that do not exist and a full card are refused", () => {
  assert.equal(recordAnswer(card(), answer({ reply: ["went"] }), ctx()).ok, false);
  assert.equal(recordAnswer(card(), answer({ round: 7 }), ctx()).ok, false);
  assert.equal(recordAnswer(card(), answer({ reply: undefined }), ctx()).ok, false);
  const full = Array.from({ length: LIVE_KEPT }, (_, i) => ({ id: `old-${i}`, at: T0, checkId: "chk-1", checkVersion: 2, round: 0, reply: 1, right: true, assistance: "independent", attempt: 1 }));
  assert.equal(recordAnswer(card({ live: full }), answer(), ctx()).ok, false);
  // Only the fields the deck may send: anything else is dropped.
  assert.equal(AnswerIn.parse({ ...answer(), right: true }).right, undefined);
  assert.equal(AnswerIn.safeParse({ ...answer(), id: "<script>" }).success, false);
});

test("not observed and can't tell are kept, never wrong, never an attempt", () => {
  const c = play(card(), [answer({ reply: undefined, outcome: "not_observed", studentId: "s-ben" }), answer({ reply: 1, studentId: "s-ben" })]);
  const [unseen, given] = c.live;
  assert.equal(unseen.unmarked, "not_observed");
  assert.equal(unseen.skipped, true);
  assert.equal(unseen.right, false);
  assert.equal(unseen.attempt, 0);
  assert.equal(given.attempt, 1, "not observed was not a go");
  assert.equal(roundOutcome([unseen]), "not_observed");
  assert.equal(liveEvidenceOf([unseen], "chk-1", "s-ben"), null, "absent is not incorrect");
});

// ---------------------------------------------------------------------------
// Corrections
// ---------------------------------------------------------------------------

test("a struck-out answer is kept, marked, and stops counting", () => {
  const c = play(card(), [answer({ reply: 0, studentId: "s-ana" })]);
  const fixed = voidResult(c.live, c.live[0].id, { by: "tutor:t1", now: at(30), reason: "Slip of the finger." });
  assert.ok(fixed.ok);
  assert.equal(fixed.live.length, 1, "never deleted");
  assert.equal(fixed.live[0].voidedAt, at(30));
  assert.equal(fixed.live[0].voidedBy, "tutor:t1");
  assert.equal(fixed.live[0].voidReason, "Slip of the finger.");
  assert.equal(fixed.live[0].right, false, "what was answered stays as it was");
  assert.equal(attemptFor(fixed.live, { checkId: "chk-1", checkVersion: 2, round: 0, studentId: "s-ana" }), 1);
  const twice = voidResult(fixed.live, c.live[0].id, { by: "tutor:t1", now: at(40) });
  assert.ok(twice.ok);
  assert.equal(twice.changed.length, 0);
  assert.equal(twice.live[0].voidedAt, at(30));
  assert.equal(voidResult(c.live, "no-such", { by: "tutor:t1", now: at(40) }).ok, false);
});

test("an answer given to the wrong child: the original kept struck out, a corrected copy for the right one", () => {
  const c = play(card(), [answer({ reply: 1, studentId: "s-ben" }), answer({ reply: 0, studentId: "s-ana" })]);
  const fixed = reattribute(c.live, c.live[1].id, "s-ben", { by: "tutor:t1", now: at(60), newId: "copy-1", learners: LEARNERS });
  assert.ok(fixed.ok);
  assert.equal(fixed.live.length, 3);
  const [, original, copy] = fixed.live;
  assert.equal(original.studentId, "s-ana");
  assert.ok(original.voidedAt);
  assert.equal(copy.studentId, "s-ben");
  assert.equal(copy.correctionOf, original.id);
  assert.equal(copy.at, original.at, "kept as answered when it was");
  assert.equal(copy.attempt, 2, "Ben's second go, where it really happened");
  assert.deepEqual(fixed.touched, ["s-ana", "s-ben"]);
  // To the class: no one's.
  const toClass = reattribute(c.live, c.live[0].id, null, { by: "tutor:t1", now: at(60), newId: "copy-2", learners: LEARNERS });
  assert.ok(toClass.ok);
  assert.equal(toClass.live.at(-1).studentId, undefined);
  // Not to a stranger, not to the same child, not a struck-out one.
  assert.equal(reattribute(c.live, c.live[0].id, "s-stranger", { by: "t", now: at(60), newId: "x", learners: LEARNERS }).ok, false);
  assert.equal(reattribute(c.live, c.live[0].id, "s-ben", { by: "t", now: at(60), newId: "x", learners: LEARNERS }).ok, false);
  assert.equal(reattribute(fixed.live, original.id, "s-ben", { by: "t", now: at(60), newId: "x", learners: LEARNERS }).ok, false);
  assert.ok(FixIn.safeParse({ action: "reattribute", resultId: "a", studentId: null }).success);
  assert.ok(!FixIn.safeParse({ action: "delete", resultId: "a" }).success);
});

// ---------------------------------------------------------------------------
// Evidence
// ---------------------------------------------------------------------------

const skill = (over = {}) => ({
  id: "past-simple-1",
  topic: "Past simple",
  status: "improving",
  note: "went, saw, had",
  firstSeen: T0,
  lastSeen: T0,
  lessonIds: [],
  ...over,
});
const student = (id, over = {}) => ({ id, tutorId: "t1", name: "Fictional Learner", createdAt: T0, studentKey: "k", parentKey: "p", skills: [skill()], ...over });
const apply = (s, write) => {
  const r = applyMemoryWrite(s, write, tutor, at(100));
  return { r, s: r.patch ? { ...s, ...r.patch } : s };
};
const liveOf = (s) => s.skills.flatMap((k) => (k.evidence ?? []).filter((e) => e.source === "live"));

test("first goes count; a wrong go, a hint, then right is kept whole and counts as not yet", () => {
  const c = play(card(), [
    answer({ reply: 0, studentId: "s-ana" }),
    answer({ reply: 1, studentId: "s-ana", assistance: "assisted" }),
    answer({ round: 1, reply: 0, studentId: "s-ana" }),
  ]);
  assert.equal(c.live.length, 3, "both answers to round 1 kept");
  const e = liveEvidenceOf(c.live, "chk-1", "s-ana");
  assert.deepEqual(e.result, { at: at(0), right: 1, total: 2, assistance: "independent" });
  assert.equal(e.attempts, 3);
  const summary = liveSummary(c, [{ id: "s-ana", name: "Fictional Ana" }]);
  assert.deepEqual(
    summary[0].learners[0].rounds.map((r) => r.outcome),
    ["correct_with_help", "independent_correct"],
  );
  assert.deepEqual(summary[0].learners[0].firstGo, { right: 1, total: 2 });
  assert.equal(summary[0].learners[0].withHelp, 1);
});

test("help before a first go makes the result assisted, which never reads as shown alone", () => {
  const c = play(card(), [
    answer({ reply: 1, studentId: "s-ana", assistance: "assisted" }),
    answer({ round: 1, reply: 0, studentId: "s-ana" }),
    answer({ round: 2, reply: 1, studentId: "s-ana" }),
  ]);
  const write = liveWriteFor("plan-1", c, "chk-1", "s-ana");
  assert.equal(write.result.assistance, "assisted");
  const { s } = apply(student("s-ana"), write);
  const [reading] = readEvidence(s.skills[0]);
  assert.equal(reading.assistance, "assisted");
  assert.equal(reading.outcome, "partial", "3 of 3 with help is partly there");

  const alone = play(card(), [
    answer({ reply: 1, studentId: "s-ana" }),
    answer({ round: 1, reply: 0, studentId: "s-ana" }),
    answer({ round: 2, reply: 1, studentId: "s-ana" }),
  ]);
  const { s: s2 } = apply(student("s-ana"), liveWriteFor("plan-1", alone, "chk-1", "s-ana"));
  assert.equal(readEvidence(s2.skills[0])[0].outcome, "success");
});

test("a replay is not a first go: at best it is right with help", () => {
  // Ben got round 1 wrong; the tutor reset; Ana, never named before, answers it in the replay.
  const c = play(card(), [answer({ reply: 0, studentId: "s-ben" }), answer({ reply: 1, studentId: "s-ana", play: 2 })]);
  assert.equal(c.live[1].play, 2);
  assert.equal(c.live[1].attempt, 1, "her first answer, but not a first go for the room");
  assert.equal(liveEvidenceOf(c.live, "chk-1", "s-ana").result.assistance, "assisted");
  const [s] = liveSummary(c, [{ id: "s-ana", name: "Fictional Ana" }]);
  assert.equal(s.learners[0].rounds[0].outcome, "correct_with_help");
  // A reset before anyone answered changes nothing.
  const early = play(card(), [answer({ reply: 1, studentId: "s-ana", play: 2 })]);
  assert.equal(liveEvidenceOf(early.live, "chk-1", "s-ana").result.assistance, "independent");
});

test("evidence is written once, on the skill the objective names, traceable to the check", () => {
  const c = play(card({ lessonId: "lesson-9" }), [answer({ reply: 1, studentId: "s-ana" }), answer({ round: 1, reply: 1, studentId: "s-ana" })]);
  const write = liveWriteFor("plan-1", c, "chk-1", "s-ana");
  const first = apply(student("s-ana"), write);
  assert.equal(first.r.outcome, "applied");
  const [e] = liveOf(first.s);
  assert.deepEqual(
    { source: e.source, lessonId: e.lessonId, right: e.right, total: e.total, kind: e.kind, assessment: e.assessment, assistance: e.assistance },
    { source: "live", lessonId: "", right: 1, total: 2, kind: "choose", assessment: "recognition", assistance: "independent" },
  );
  assert.deepEqual(e.live, { planId: "plan-1", cardId: "card-1", checkId: "chk-1", version: 2, attempts: 2, lessonId: "lesson-9", objectiveIds: ["obj-1"] });
  assert.equal(first.s.memoryLog.length, 1);
  // The same answers again - a second sync, a resend: nothing new.
  const again = apply(first.s, liveWriteFor("plan-1", c, "chk-1", "s-ana"));
  assert.equal(again.r.outcome, "ignored");
  assert.equal(liveOf(again.s).length, 1);
  // A new answer changes the one entry, never adds a second.
  const more = play(c, [answer({ round: 2, reply: 1, studentId: "s-ana" })]);
  const third = apply(first.s, liveWriteFor("plan-1", more, "chk-1", "s-ana"));
  assert.equal(third.r.outcome, "applied");
  assert.equal(liveOf(third.s).length, 1);
  assert.equal(liveOf(third.s)[0].total, 3);
  assert.equal(third.r.change.before.evidence.total, 2, "what it was is in the log");
});

test("the class's answers never touch a child's skills", () => {
  const c = play(card(), [answer({ reply: 1 }), answer({ round: 1, reply: 1 })]);
  assert.equal(liveWriteFor("plan-1", c, "chk-1", undefined), null);
  assert.equal(liveWriteFor("plan-1", c, "chk-1", "s-ana"), null, "Ana never named");
  // And a write for one child is refused on another's record.
  const named = play(card(), [answer({ reply: 1, studentId: "s-ana" })]);
  const { r } = apply(student("s-ben"), liveWriteFor("plan-1", named, "chk-1", "s-ana"));
  assert.equal(r.outcome, "refused");
});

test("a struck-out answer after recording comes off the skill; the log keeps what it was", () => {
  const c = play(card(), [answer({ reply: 1, studentId: "s-ana" }), answer({ round: 1, reply: 1, studentId: "s-ana" })]);
  const recorded = apply(student("s-ana"), liveWriteFor("plan-1", c, "chk-1", "s-ana")).s;
  // Both were Ben's: given to him. Ana's entry goes, Ben's is made.
  let live = c.live;
  for (const id of c.live.map((r) => r.id)) {
    const f = reattribute(live, id, "s-ben", { by: "tutor:t1", now: at(200), newId: `copy-${id}`, learners: LEARNERS });
    assert.ok(f.ok);
    live = f.live;
  }
  const fixed = { ...c, live };
  const ana = apply(recorded, liveWriteFor("plan-1", fixed, "chk-1", "s-ana"));
  assert.equal(ana.r.outcome, "applied");
  assert.equal(liveOf(ana.s).length, 0);
  assert.equal(ana.r.change.before.evidence.total, 2);
  assert.match(ana.r.change.reason, /struck out or given to another child/);
  const ben = apply(student("s-ben"), liveWriteFor("plan-1", fixed, "chk-1", "s-ben"));
  assert.equal(liveOf(ben.s)[0].total, 2);
  // Ana answers the same check later: counted again - a correction is not a ban.
  const later = play(fixed, [answer({ round: 2, reply: 1, studentId: "s-ana" })]);
  const back = apply(ana.s, liveWriteFor("plan-1", later, "chk-1", "s-ana"));
  assert.equal(liveOf(back.s)[0].total, 1);
});

test("no matching skill: the answers stay on the card and no skill is made up", () => {
  const c = play(card({ blueprint: { objectives: [{ id: "obj-1", text: "Count to ten", skill: "Numbers" }] } }), [answer({ reply: 1, studentId: "s-ana" })]);
  const write = liveWriteFor("plan-1", { ...c, materials: { ...c.materials, slides: [{ ...c.materials.slides[0], check: { ...CHECK, exercise: { ...choose, topic: "Numbers" } } }] } }, "chk-1", "s-ana");
  const { r, s } = apply(student("s-ana"), write);
  assert.equal(r.outcome, "ignored");
  assert.equal(s.skills.length, 1);
  assert.equal(liveOf(s).length, 0);
});

test("one the tutor took out on the student page never comes back", () => {
  const c = play(card(), [answer({ reply: 1, studentId: "s-ana" })]);
  const recorded = apply(student("s-ana"), liveWriteFor("plan-1", c, "chk-1", "s-ana")).s;
  const [e] = liveOf(recorded);
  const ref = EvidenceRefIn.parse({ at: e.at, source: "live", lessonId: "", kind: "choose" });
  const removed = applyMemoryWrite(recorded, { kind: "evidence_removal", skillId: "past-simple-1", evidence: ref, reason: "Not this child." }, tutor, at(300));
  assert.equal(removed.outcome, "applied");
  const after = { ...recorded, ...removed.patch };
  assert.equal(liveOf(after).length, 0);
  assert.equal(after.skills[0].removed.length, 1);
  const more = play(c, [answer({ round: 1, reply: 1, studentId: "s-ana" })]);
  assert.equal(apply(after, liveWriteFor("plan-1", more, "chk-1", "s-ana")).r.outcome, "ignored");
});

test("a homework from the same lesson never replaces a live result", () => {
  const c = play(card({ lessonId: "lesson-9" }), [answer({ reply: 1, studentId: "s-ana" }), answer({ round: 1, reply: 1, studentId: "s-ana" })]);
  const recorded = apply(student("s-ana"), liveWriteFor("plan-1", c, "chk-1", "s-ana")).s;
  const hw = applyMemoryWrite(
    recorded,
    {
      kind: "practice_result",
      lesson: { id: "lesson-9", studentId: "s-ana" },
      skillIds: ["past-simple-1"],
      topic: "Past simple",
      practice: { at: at(500), lessonId: "lesson-9", source: "homework", right: 2, total: 4, kind: "choose", mistakes: [] },
    },
    { kind: "system", what: "homework" },
    at(500),
  );
  assert.equal(hw.outcome, "applied");
  const both = { ...recorded, ...hw.patch };
  assert.deepEqual(both.skills[0].evidence.map((e) => e.source), ["live", "homework"]);
});

test("a live result is the learner's own evidence, read like any other", () => {
  const c = play(card(), [answer({ reply: 1, studentId: "s-ana" }), answer({ round: 1, reply: 0, studentId: "s-ana" }), answer({ round: 2, reply: 1, studentId: "s-ana" })]);
  const s = apply(student("s-ana"), liveWriteFor("plan-1", c, "chk-1", "s-ana")).s;
  const [record] = learnerEvidence(s);
  assert.equal(record.source, "live");
  assert.equal(record.id, "live:card-1:chk-1");
  assert.equal(record.attribution, "individual");
  assert.equal(record.studentId, "s-ana");
  assert.equal(record.movesState, true);
  assert.equal(record.assistance, "independent");
  assert.ok(assessSkill(s.skills[0], at(600)).counted >= 1);
});

test("the tutor's summary: per check, per child and the class, struck-out answers counted apart", () => {
  const c = play(card(), [
    answer({ reply: 1, studentId: "s-ben" }),
    answer({ reply: 0 }),
    answer({ reply: 1, studentId: "s-ana", assistance: "assisted" }),
    answer({ round: 1, reply: 1, studentId: "s-ana" }),
  ]);
  const struck = voidResult(c.live, c.live[3].id, { by: "tutor:t1", now: at(50) });
  const [s] = liveSummary({ ...c, live: struck.live }, [
    { id: "s-ana", name: "Fictional Ana" },
    { id: "s-ben", name: "Fictional Ben" },
  ]);
  assert.equal(s.title, "Pick the right word");
  assert.equal(s.current, true);
  assert.equal(s.struckOut, 1);
  assert.deepEqual(
    s.learners.map((l) => [l.name, l.firstGo.right, l.firstGo.total, l.withHelp]),
    [
      ["Fictional Ana", 0, 1, 1],
      ["Fictional Ben", 1, 1, 0],
      ["The class", 0, 1, 0],
    ],
  );
  // A check changed since: its answers are still listed, as an older version.
  const changed = liveSummary({ ...c, materials: { ...c.materials, slides: [{ ...c.materials.slides[0], check: { ...CHECK, version: 3 } }] } }, []);
  assert.equal(changed[0].current, false);
});

test("a correction after the quiz changed is written with the task the child answered (F06-T05)", () => {
  // Ana answered version 2; after the lesson the tutor changed the quiz (now version 3, another topic).
  const answered = play(card({ lessonId: "lesson-9" }), [answer({ reply: 1, studentId: "s-ana" }), answer({ round: 1, reply: 1, studentId: "s-ana" })]);
  const later = { ...choose, topic: "Present perfect", skillIds: ["skill-other"] };
  const changed = {
    ...answered,
    materials: { ...answered.materials, slides: [{ ...answered.materials.slides[0], check: { ...CHECK, version: 3, exercise: later, objectiveIds: ["obj-2"] } }] },
  };
  // Then she is struck out of one answer: the write reads version 2 as kept.
  const fixed = voidResult(changed.live, changed.live[1].id, { by: "tutor:t1", now: at(60), reason: "Not her." });
  const after = { ...changed, live: fixed.live };
  const write = liveWriteFor("plan-1", after, "chk-1", "s-ana", [CHECK]);
  assert.equal(write.ref.version, 2);
  assert.equal(write.topic, "Past simple", "the topic she answered, not the new one");
  assert.deepEqual(write.ref.objectiveIds, ["obj-1"]);
  assert.ok(!write.skillRefs.includes("skill-other"));
  assert.deepEqual(write.result && { right: write.result.right, total: write.result.total }, { right: 1, total: 1 });
  // Version 2 kept nowhere: nothing is rewritten, the entry made then stays.
  assert.equal(liveWriteFor("plan-1", after, "chk-1", "s-ana"), null);
  // Unchanged quiz: as before, no earlier versions needed.
  assert.equal(liveWriteFor("plan-1", answered, "chk-1", "s-ana").ref.version, 2);
});
