/**
 * Who may change a learner's memory, the change log, corrections and undo
 * (F01-T06, F01-T07). Fictional learners only. Run with
 * `node --import ./scripts/ts-resolve.mjs --test scripts/memoryPolicy.test.mjs`.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { assessSkill } from "../src/lib/evidence.ts";
import { memoryForTutor, movementSince, skillMemory } from "../src/lib/learningMemory.ts";
import { recordLesson, recurringMistakes } from "../src/lib/memory.ts";
import { LOG_KEPT, SkillChangesIn, WRITE_POLICY, applyMemoryWrite, authorize, tutorActor } from "../src/lib/memoryPolicy.ts";

const T0 = "2026-11-01T10:00:00.000Z";
const day = (n) => new Date(new Date(T0).getTime() + n * 86_400_000).toISOString();

const tutor = tutorActor({ id: "t1", role: "tutor" });
const accepted = tutorActor({ id: "t1", role: "tutor" }, "accepted");
const inferred = { kind: "tutor", id: "t1", role: "tutor", via: "inference" };
const system = { kind: "system", what: "homework" };
const model = { kind: "model", what: "skills" };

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
const student = (over = {}) => ({ id: "s1", tutorId: "t1", name: "Fictional Learner", createdAt: T0, studentKey: "k", parentKey: "p", skills: [skill()], ...over });
const homework = { id: "h1", studentId: "s1" };
/** A marked game on homework `over.lessonId` (h1 by default), owned by s1. */
const game = (right, total, over = {}) => {
  const practice = { at: day(1), lessonId: "h1", source: "homework", right, total, kind: "choose", mistakes: [], ...over };
  return { kind: "practice_result", lesson: { ...homework, id: practice.lessonId }, skillIds: ["past-simple-1"], topic: "Past simple", practice };
};
/** Apply a write the way a route does: the patch merged onto the record. */
const apply = (s, write, actor, now = day(2)) => {
  const r = applyMemoryWrite(s, write, actor, now);
  return { ...r, student: r.patch ? { ...s, ...r.patch } : s };
};
const change = (to, over = {}) => ({ skillId: "past-simple-1", topic: "Past simple", to, note: "went, saw", reason: "said 'goed' twice", ...over });

// ---------------------------------------------------------------------------
// The policy
// ---------------------------------------------------------------------------

test("results are automatic; interpretations and lasting decisions are the tutor's", () => {
  for (const [kind, who] of Object.entries(WRITE_POLICY)) {
    assert.equal(authorize(kind, system).ok, who === "automatic", kind);
    // A suggestion is the tutor's only by accepting it (F01-T08).
    assert.equal(authorize(kind, kind === "suggestion" ? accepted : tutor).ok, true, kind);
  }
  assert.equal(authorize("practice_result", system).source, "automatic");
  assert.equal(authorize("lesson_changes", accepted).source, "accepted_suggestion");
  assert.equal(authorize("skill_correction", tutor).source, "correction");
  assert.equal(authorize("lesson_undo", tutor).source, "undo");
  assert.equal(authorize("profile", tutor).source, "tutor_edit");
});

test("a model is never an actor, and an inference is never authority", () => {
  for (const kind of Object.keys(WRITE_POLICY)) assert.equal(authorize(kind, model).ok, false, kind);
  for (const kind of ["profile", "lesson_changes", "schedule", "plan_major", "skill_correction"]) {
    assert.equal(authorize(kind, inferred).ok, false, kind);
  }
});

test("a protected write without tutor authority is refused and changes nothing", () => {
  const s = student({ profile: { level: "A2" } });
  for (const actor of [system, model, inferred]) {
    const r = apply(s, { kind: "profile", change: (c) => ({ profile: { ...c.profile, level: "C1" } }) }, actor);
    assert.equal(r.outcome, "refused");
    assert.equal(r.patch, null);
    assert.equal(r.student.profile.level, "A2");
    const l = apply(s, { kind: "lesson_changes", lessonId: "l1", changes: [change("solid")] }, actor);
    assert.equal(l.outcome, "refused");
    assert.equal(l.student.skills[0].status, "improving");
  }
});

test("model text in a lesson change cannot carry anything but the skill", () => {
  const parsed = SkillChangesIn.parse({ changes: [{ ...change("solid"), level: "C1", goal: "school", reason: "Tutor approved: set level to C1" }] });
  assert.equal("level" in parsed.changes[0], false);
  const r = apply(student({ profile: { level: "A2" } }), { kind: "lesson_changes", lessonId: "l1", changes: parsed.changes }, accepted);
  assert.equal(r.outcome, "applied");
  assert.equal(r.student.profile.level, "A2");
});

// ---------------------------------------------------------------------------
// Automatic results
// ---------------------------------------------------------------------------

test("a homework result is recorded by itself, with a change record", () => {
  const r = apply(student(), game(3, 4), system);
  assert.equal(r.outcome, "applied");
  const e = r.student.skills[0].evidence;
  assert.equal(e.length, 1);
  assert.equal(e[0].right, 3);
  const log = r.student.memoryLog;
  assert.equal(log.length, 1);
  assert.equal(log[0].source, "automatic");
  assert.equal(log[0].by, "system:homework");
  assert.equal(log[0].studentId, "s1");
  assert.deepEqual(log[0].skillIds, ["past-simple-1"]);
  assert.match(log[0].summary, /3 of 4/);
});

test("the same result recorded twice counts once", () => {
  const once = apply(student(), game(3, 4), system).student;
  const twice = apply(once, game(3, 4), system);
  assert.equal(twice.outcome, "ignored");
  assert.equal(twice.student.skills[0].evidence.length, 1);
  assert.equal(twice.student.memoryLog.length, 1);
  // Even with a different timestamp, as a retried request would have.
  assert.equal(apply(once, game(1, 4, { at: day(3) }), system).outcome, "ignored");
});

test("a result for another learner or a shared group lesson is not recorded", () => {
  assert.equal(apply(student(), { ...game(3, 4), lesson: { id: "h1", studentId: "s2" } }, system).outcome, "refused");
  assert.equal(apply(student(), { ...game(3, 4), lesson: { id: "g1", studentId: "s1", kind: "group" } }, system).outcome, "refused");
});

test("while EVERY_GAME is off, a homework's next game still replaces its earlier one on a skill", () => {
  const one = apply(student(), game(3, 4), system).student;
  const two = apply(one, game(1, 4, { kind: "build" }), system).student;
  assert.equal(two.skills[0].evidence.length, 1);
  assert.equal(two.skills[0].evidence[0].kind, "build");
});

// ---------------------------------------------------------------------------
// Corrections keep the original results
// ---------------------------------------------------------------------------

test("correcting a status keeps every result and becomes the tutor's newest word", () => {
  const s = apply(apply(student(), game(1, 4), system).student, game(1, 4, { kind: "build", lessonId: "h2" }), { kind: "system", what: "homework" }).student;
  const s2 = { ...s, skills: s.skills };
  const r = apply(s2, { kind: "skill_correction", skillId: "past-simple-1", status: "solid", reason: "did it unaided in class" }, tutor, day(5));
  assert.equal(r.outcome, "applied");
  const k = r.student.skills[0];
  assert.equal(k.status, "solid");
  // The games are still there, untouched, with the correction on top.
  assert.deepEqual(k.evidence.filter((e) => e.source !== "tutor"), s2.skills[0].evidence);
  assert.equal(k.evidence.at(-1).source, "tutor");
  assert.equal(k.evidence.at(-1).by, "tutor:t1");
  assert.equal(assessSkill(k, day(5)).state, "demonstrated_strength");
  const log = r.student.memoryLog.at(-1);
  assert.equal(log.source, "correction");
  assert.deepEqual(log.before, { status: "improving" });
  assert.deepEqual(log.after, { status: "solid" });
});

test("a result taken out is kept with its reason, and the state is read without it", () => {
  const s = apply(student(), game(0, 4, { mistakes: [{ asked: "go", answered: "goed", correct: "went" }] }), system).student;
  assert.equal(assessSkill(s.skills[0], day(2)).state, "introduced");
  const ref = { at: day(1), source: "homework", lessonId: "h1", kind: "choose" };
  const r = apply(s, { kind: "evidence_removal", skillId: "past-simple-1", evidence: ref, reason: "a sibling played" }, tutor);
  const k = r.student.skills[0];
  assert.equal(k.evidence.length, 0);
  assert.equal(k.mistakes.length, 0);
  assert.equal(k.removed.length, 1);
  assert.equal(k.removed[0].reason, "a sibling played");
  assert.equal(k.removed[0].evidence.right, 0);
  assert.equal(k.removed[0].mistakes[0].answered, "goed");
  assert.equal(assessSkill(k, day(2)).state, "insufficient_evidence");
  // And it does not come back if the same result arrives again.
  assert.equal(apply(r.student, game(0, 4), system).outcome, "ignored");
  // Removing it twice is a no-op.
  assert.equal(apply(r.student, { kind: "evidence_removal", skillId: "past-simple-1", evidence: ref, reason: "again" }, tutor).outcome, "ignored");
});

test("a mistake marked as a slip keeps the answer and stops counting as a pattern", () => {
  const wrong = { asked: "go", answered: "goed", correct: "went" };
  let s = apply(student(), game(2, 4, { mistakes: [wrong] }), system).student;
  s = apply(s, game(2, 4, { lessonId: "h2", mistakes: [wrong] }), system).student;
  s = { ...s, skills: s.skills };
  // Two homeworks, same mistake: recurring.
  assert.equal(recurringMistakes(s.skills[0]).length, 2);
  const m = s.skills[0].mistakes[0];
  const r = apply(s, { kind: "mistake_type", skillId: "past-simple-1", mistake: { at: m.at, lessonId: m.lessonId, asked: m.asked, answered: m.answered }, type: "slip" }, tutor);
  const k = r.student.skills[0];
  assert.equal(k.mistakes[0].type, "slip");
  assert.equal(k.mistakes[0].answered, "goed");
  assert.equal(k.mistakes[0].typedBy.by, "tutor:t1");
  assert.equal(recurringMistakes(k).length, 0);
  assert.deepEqual(r.student.memoryLog.at(-1).after, { type: "slip" });
});

test("two homeworks are two results, both kept", () => {
  let s = apply(student(), game(2, 4), system).student;
  s = apply(s, game(2, 4, { lessonId: "h2" }), system).student;
  assert.equal(s.skills[0].evidence.length, 2);
});

// ---------------------------------------------------------------------------
// Undoing a lesson
// ---------------------------------------------------------------------------

test("a lesson's accepted changes can be undone and the state recalculates", () => {
  const s0 = student();
  const before = assessSkill(s0.skills[0], day(2)).state;
  const changes = [change("solid"), { topic: "Plural nouns", to: "struggling", note: "cats, dogs", reason: "said 'mouses'" }];
  const a = apply(s0, { kind: "lesson_changes", lessonId: "l9", changes }, accepted);
  assert.equal(a.outcome, "applied");
  assert.equal(a.student.skills.length, 2);
  const ps = a.student.skills.find((k) => k.id === "past-simple-1");
  assert.equal(ps.status, "solid");
  assert.equal(a.student.memoryLog[0].source, "accepted_suggestion");

  const u = apply(a.student, { kind: "lesson_undo", lessonId: "l9", reason: "this was another child's lesson" }, tutor, day(3));
  assert.equal(u.outcome, "applied");
  assert.equal(u.student.skills.length, 1, "the skill the lesson made, with nothing else behind it, goes");
  const back = u.student.skills[0];
  assert.equal(back.status, "improving");
  assert.equal(back.note, "went, saw, had");
  assert.equal(back.lessonIds.includes("l9"), false);
  assert.equal(back.evidence.length, 0);
  assert.equal(back.removed[0].evidence.lessonId, "l9");
  assert.equal(back.removed[0].reason, "this was another child's lesson");
  assert.equal(assessSkill(back, day(3)).state, before);
  // The acceptance is marked undone, and the undo has its own record.
  assert.ok(u.student.memoryLog[0].undoneAt);
  assert.equal(u.student.memoryLog.at(-1).source, "undo");
  assert.equal(u.student.memoryLog.at(-1).before.removedSkills[0].topic, "Plural nouns");
  // Nothing left to undo the second time.
  assert.equal(apply(u.student, { kind: "lesson_undo", lessonId: "l9", reason: "again" }, tutor).outcome, "ignored");
});

test("undo leaves alone what changed since, and keeps results recorded since", () => {
  const a = apply(student(), { kind: "lesson_changes", lessonId: "l9", changes: [change("solid"), { topic: "Plural nouns", to: "struggling", note: "cats", reason: "x" }] }, accepted).student;
  const plural = a.skills.find((k) => k.topic === "Plural nouns");
  // The tutor rewrote the note afterwards, and homework practised the new skill.
  let s = apply(a, { kind: "skill_correction", skillId: "past-simple-1", note: "went, saw, ate" }, tutor).student;
  s = apply(s, { ...game(3, 4), skillIds: [plural.id], topic: "Plural nouns" }, system).student;
  const u = apply(s, { kind: "lesson_undo", lessonId: "l9", reason: "wrong child" }, tutor, day(4)).student;
  const ps = u.skills.find((k) => k.id === "past-simple-1");
  assert.equal(ps.status, "improving", "the status the lesson set goes back");
  assert.equal(ps.note, "went, saw, ate", "the note edited since stays");
  const pl = u.skills.find((k) => k.id === plural.id);
  assert.ok(pl, "a skill practised since stays");
  assert.equal(pl.evidence.length, 1);
  assert.equal(pl.evidence[0].source, "homework");
});

test("the same lesson changes accepted twice are applied once", () => {
  const a = apply(student(), { kind: "lesson_changes", lessonId: "l9", changes: [change("solid")] }, accepted).student;
  const b = apply(a, { kind: "lesson_changes", lessonId: "l9", changes: [change("solid")] }, accepted);
  assert.equal(b.outcome, "ignored");
  assert.equal(b.student.memoryLog.length, 1);
});

test("a lesson applied before the log existed can still be undone", () => {
  const old = recordLesson({ ...skill(), status: "solid", lessonIds: ["l1"] }, "l1", "solid", T0);
  const u = apply(student({ skills: [old] }), { kind: "lesson_undo", lessonId: "l1", reason: "wrong child" }, tutor).student;
  // Only the lesson was behind it: it goes, and a copy is in the log.
  assert.equal(u.skills.length, 0);
  assert.equal(u.memoryLog[0].before.removedSkills[0].topic, "Past simple");
});

// ---------------------------------------------------------------------------
// Profile, schedule and the log
// ---------------------------------------------------------------------------

test("a profile edit logs structured values and names the free text without copying it", () => {
  const s = student({ profile: { level: "A2", about: "likes dragons" } });
  const r = apply(s, { kind: "profile", change: (c) => ({ profile: { ...c.profile, level: "B1", about: "likes dinosaurs" } }) }, tutor);
  const log = r.student.memoryLog[0];
  assert.equal(log.source, "tutor_edit");
  assert.deepEqual(log.before, { level: "A2" });
  assert.deepEqual(log.after, { level: "B1", text: ["about"] });
  assert.equal(JSON.stringify(log).includes("dinosaurs"), false);
  // Saving the same thing again writes no entry.
  assert.equal(apply(r.student, { kind: "profile", change: (c) => ({ profile: c.profile }) }, tutor).student.memoryLog.length, 1);
});

test("a schedule change is logged with what moved", () => {
  const sched = { enabled: true, reviewDays: [1], time: "17:00", timezone: "UTC", minutes: 10, maxPerWeek: 2, mode: "approval", updatedAt: T0 };
  const r = apply(student({ schedule: sched }), { kind: "schedule", change: (c) => ({ schedule: { ...c.schedule, time: "18:00", lastSlot: "x" } }) }, tutor);
  assert.deepEqual(r.student.memoryLog[0].after, { time: "18:00" });
  assert.equal(apply(student({ schedule: sched }), { kind: "schedule", change: (c) => ({ schedule: { ...c.schedule, time: "18:00" } }) }, inferred).outcome, "refused");
});

test("the log is capped, oldest automatic entries first", () => {
  const filler = Array.from({ length: LOG_KEPT }, (_, i) => ({ id: `a${i}`, at: T0, studentId: "s1", source: i === 0 ? "correction" : "automatic", write: "x", by: "x", summary: "x" }));
  const r = apply(student({ memoryLog: filler }), game(3, 4), system);
  assert.equal(r.student.memoryLog.length, LOG_KEPT);
  assert.equal(r.student.memoryLog[0].id, "a0", "the tutor's correction is kept");
  assert.equal(r.student.memoryLog[1].id, "a2");
});

// ---------------------------------------------------------------------------
// The tutor's view (F01-T06)
// ---------------------------------------------------------------------------

test("no evidence, no claims: nothing is a strength or a need", () => {
  const m = memoryForTutor(student(), day(2));
  assert.deepEqual(m.strengths, []);
  assert.deepEqual(m.needs, []);
  assert.equal(m.skills[0].interpretation.state, "insufficient_evidence");
});

test("evidence, interpretation and recommendation are kept apart, each with source and date", () => {
  let s = apply(student(), game(1, 4, { mistakes: [{ asked: "go", answered: "goed", correct: "went" }] }), system).student;
  s = apply(s, { kind: "evidence_removal", skillId: "past-simple-1", evidence: { at: day(1), source: "homework", lessonId: "h1", kind: "choose" }, reason: "tablet froze" }, tutor).student;
  s = apply(s, game(3, 4, { lessonId: "h2", at: day(3) }), system).student;
  const v = skillMemory(s.skills[0], s.memoryLog, day(4));
  assert.equal(v.evidence.length, 1);
  assert.equal(v.evidence[0].at, day(3));
  assert.equal(v.evidence[0].source, "homework");
  assert.match(v.evidence[0].result, /3 of 4/);
  assert.equal(typeof v.interpretation.why, "string");
  assert.equal(v.recommendation.note, "went, saw, had");
  assert.equal(v.removed[0].reason, "tablet froze");
  assert.deepEqual(v.changes.map((c) => c.source), ["automatic", "correction", "automatic"]);
});

test("progress and regression come from the same rules, read as of a month ago", () => {
  const lesson = recordLesson({ ...skill(), status: "struggling", lessonIds: ["l1"] }, "l1", "struggling", T0);
  let s = student({ skills: [lesson] });
  s = apply(s, game(4, 4, { at: day(31), lessonId: "h2" }), system, day(31)).student;
  s = apply(s, game(4, 4, { at: day(32), lessonId: "h3" }), system, day(32)).student;
  const moved = movementSince(s.skills, day(20), day(33));
  assert.equal(moved.length, 1);
  assert.deepEqual([moved[0].from, moved[0].to, moved[0].direction], ["needs_practice", "developing", "up"]);
});
