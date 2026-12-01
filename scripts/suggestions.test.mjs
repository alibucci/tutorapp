/**
 * Suggestions (F01-T08): raising, deduplication, dismissal and re-raising on
 * new evidence, acceptance through the policy, and that a pending suggestion
 * never reaches anything written for or about the learner. Fictional
 * learners only. Run with `npm test`.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { assessSkill } from "../src/lib/evidence.ts";
import { withoutLessons } from "../src/lib/deletion.ts";
import { forFamily } from "../src/lib/familyView.ts";
import { describeGroupContext, groupPlannerContext } from "../src/lib/groupContext.ts";
import { describeLearner, describeLearners, learnerFacts, plannerLearner } from "../src/lib/learnerContext.ts";
import * as rules from "../src/lib/memory.ts";
import { applyMemoryWrite, authorize, tutorActor } from "../src/lib/memoryPolicy.ts";
import { childMemory, describeMemory } from "../src/lib/planMemory.ts";
import { describePreferences } from "../src/lib/profile.ts";
import {
  fromSignals,
  levelCandidate,
  materiallyNew,
  raiseSuggestions,
  reviewSuggestion,
  suggestionKey,
  suggestionsForTutor,
  suggestionsWithout,
} from "../src/lib/suggestions.ts";

const T0 = "2026-11-01T10:00:00.000Z";
const day = (n) => new Date(Date.parse(T0) + n * 86_400_000).toISOString();

let ids = 0;
const newId = () => `sug-${++ids}`;

const student = (over = {}) => ({
  id: "s1",
  tutorId: "t1",
  name: "Mira Testova",
  createdAt: T0,
  studentKey: "k",
  parentKey: "p",
  skills: [],
  profile: { age: 9, level: "elementary", interests: "drawing" },
  ...over,
});
const lesson = (id, at, over = {}) => ({ id, createdAt: at, endedAt: at, ...over });
const football = (said_by = "learner", evidence = "I play football every Saturday") => ({ kind: "interest", value: "Football", said_by, evidence });

/** Raise from one lesson and return the student with the new list. */
const raise = (s, l, signals, now) => {
  const list = raiseSuggestions(s, fromSignals(l, signals), now, newId);
  return list ? { ...s, suggestions: list } : s;
};
const tutor = tutorActor({ id: "t1", role: "tutor" });
const accepted = tutorActor({ id: "t1", role: "tutor" }, "accepted");
const accept = (s, suggestionId, actor = accepted, value, now = day(9)) => {
  const r = applyMemoryWrite(s, { kind: "suggestion", suggestionId, ...(value !== undefined && { value }) }, actor, now);
  return { ...r, student: r.patch ? { ...s, ...r.patch } : s };
};

// ---------------------------------------------------------------------------
// Lifecycle and deduplication
// ---------------------------------------------------------------------------

test("an interest the learner brought up becomes one pending suggestion, with its evidence", () => {
  const s = raise(student(), lesson("l1", day(1)), [football()], day(1));
  assert.equal(s.suggestions.length, 1);
  const [sg] = s.suggestions;
  assert.equal(sg.state, "pending");
  assert.equal(sg.kind, "interest");
  assert.equal(sg.proposed, "Football");
  assert.equal(sg.basis, "learner");
  assert.equal(sg.source, "lesson_summary");
  assert.deepEqual(sg.evidence, [{ at: day(1), lessonId: "l1", quote: "I play football every Saturday" }]);
  assert.equal(sg.key, suggestionKey("interest", "football!"));
  // The profile is untouched until the tutor decides.
  assert.equal(s.profile.interests, "drawing");
});

test("no evidence, no suggestion; a shared group lesson and extra homework give none", () => {
  assert.deepEqual(fromSignals(lesson("l1", day(1)), [{ ...football(), evidence: "  " }]), []);
  assert.deepEqual(fromSignals(lesson("g1", day(1), { kind: "group" }), [football()]), []);
  assert.deepEqual(fromSignals(lesson("p1", day(1), { kind: "practice" }), [football()]), []);
  assert.deepEqual(fromSignals(lesson("l1", day(1)), undefined), []);
});

test("the same suggestion again joins the pending one; one already on the profile is not raised", () => {
  let s = raise(student(), lesson("l1", day(1)), [football()], day(1));
  s = raise(s, lesson("l2", day(3)), [football("tutor", "she talked about her football match")], day(3));
  assert.equal(s.suggestions.length, 1);
  assert.deepEqual(s.suggestions[0].evidence.map((e) => e.lessonId), ["l1", "l2"]);
  // The same lesson summarised again adds nothing.
  assert.equal(raiseSuggestions(s, fromSignals(lesson("l2", day(3)), [football()]), day(4), newId), null);
  // Drawing is on the profile already.
  assert.equal(raiseSuggestions(s, fromSignals(lesson("l3", day(5)), [{ ...football(), value: "Drawing" }]), day(5), newId), null);
});

test("an archived learner gets no suggestions", () => {
  assert.equal(raiseSuggestions(student({ archivedAt: day(0) }), fromSignals(lesson("l1", day(1)), [football()]), day(1), newId), null);
});

// ---------------------------------------------------------------------------
// Dismissal, suppression, re-raising
// ---------------------------------------------------------------------------

test("dismissed: not raised again without new evidence; raised again by a newer lesson", () => {
  let s = raise(student(), lesson("l1", day(1)), [football()], day(1));
  const id = s.suggestions[0].id;
  const r = reviewSuggestion(s, id, "dismiss", "t1", day(2));
  s = { ...s, suggestions: r.suggestions };
  assert.equal(s.suggestions[0].state, "dismissed");
  assert.deepEqual(s.suggestions[0].resolved, { at: day(2), by: "t1" });

  // The same lesson summarised again, or an older lesson summarised late: still dismissed.
  assert.equal(raiseSuggestions(s, fromSignals(lesson("l1", day(1)), [football()]), day(3), newId), null);
  assert.equal(raiseSuggestions(s, fromSignals(lesson("l0", day(0)), [football()]), day(3), newId), null);

  // A lesson after the dismissal that says it again: back, the same card, marked.
  s = raise(s, lesson("l4", day(4)), [football()], day(4));
  assert.equal(s.suggestions.length, 1);
  assert.equal(s.suggestions[0].id, id);
  assert.equal(s.suggestions[0].state, "pending");
  assert.equal(s.suggestions[0].reraisedAt, day(4));
  assert.deepEqual(s.suggestions[0].evidence.map((e) => e.lessonId), ["l1", "l4"]);
});

test("material new evidence is defined: unseen and after the decision", () => {
  const old = { kind: "interest", evidence: [{ at: day(1), lessonId: "l1" }], updatedAt: day(2), resolved: { at: day(2), by: "t1" } };
  const cand = (at, lessonId) => ({ kind: "interest", evidence: [{ at, lessonId }] });
  assert.equal(materiallyNew(old, cand(day(3), "l1")), false);
  assert.equal(materiallyNew(old, cand(day(1), "l9")), false);
  assert.equal(materiallyNew(old, cand(day(3), "l9")), true);
});

test("the tutor can revisit a dismissed suggestion; only the right states move", () => {
  let s = raise(student(), lesson("l1", day(1)), [football()], day(1));
  const id = s.suggestions[0].id;
  assert.equal(reviewSuggestion(s, id, "reopen", "t1").status, 409);
  s = { ...s, suggestions: reviewSuggestion(s, id, "dismiss", "t1", day(2)).suggestions };
  assert.equal(reviewSuggestion(s, id, "dismiss", "t1").status, 409);
  assert.equal(suggestionsForTutor(s).dismissed.length, 1);
  s = { ...s, suggestions: reviewSuggestion(s, id, "reopen", "t1", day(3)).suggestions };
  assert.equal(s.suggestions[0].state, "pending");
  assert.equal(suggestionsForTutor(s).pending.length, 1);
  assert.equal(reviewSuggestion(s, "nope", "dismiss", "t1").status, 404);
});

// ---------------------------------------------------------------------------
// Acceptance through the policy
// ---------------------------------------------------------------------------

test("only a tutor accepting may turn a suggestion into a change", () => {
  assert.equal(authorize("suggestion", accepted).ok, true);
  assert.equal(authorize("suggestion", accepted).source, "accepted_suggestion");
  for (const actor of [
    tutor,
    { kind: "tutor", id: "t1", role: "tutor", via: "inference" },
    { kind: "system", what: "summary" },
    { kind: "model", what: "summary" },
  ]) {
    assert.equal(authorize("suggestion", actor).ok, false, JSON.stringify(actor));
  }
  const s = raise(student(), lesson("l1", day(1)), [football()], day(1));
  const r = accept(s, s.suggestions[0].id, { kind: "model", what: "summary" });
  assert.equal(r.outcome, "refused");
  assert.equal(r.student.profile.interests, "drawing");
});

test("accept: the profile changes, the suggestion is settled, the log says so", () => {
  const s = raise(student(), lesson("l1", day(1)), [football()], day(1));
  const r = accept(s, s.suggestions[0].id);
  assert.equal(r.outcome, "applied");
  assert.equal(r.student.profile.interests, "drawing, Football");
  assert.deepEqual(r.student.profile.changed, { at: day(9), by: "t1" });
  assert.equal(r.student.suggestions[0].state, "accepted");
  assert.deepEqual(r.student.suggestions[0].resolved, { at: day(9), by: "t1", value: "Football" });
  assert.equal(r.change.source, "accepted_suggestion");
  assert.equal(r.change.write, "suggestion");
  assert.equal(r.change.lessonId, "l1");
  // Free text is named in the log, not copied.
  assert.deepEqual(r.change.after, { text: ["interests"] });
  assert.ok(!JSON.stringify(r.change).includes("Football"));
  // A double click: ignored, not applied twice.
  const again = accept(r.student, s.suggestions[0].id);
  assert.equal(again.outcome, "ignored");
  // Raised again later from the same word: on the profile now, so nothing.
  assert.equal(raiseSuggestions(r.student, fromSignals(lesson("l7", day(12)), [football()]), day(12), newId), null);
});

test("edit, then accept: the tutor's version goes on the profile", () => {
  const s = raise(student(), lesson("l1", day(1)), [football()], day(1));
  const r = accept(s, s.suggestions[0].id, accepted, "basketball");
  assert.equal(r.student.profile.interests, "drawing, basketball");
  assert.equal(r.student.suggestions[0].resolved.value, "basketball");
  assert.match(r.change.summary, /\(edited\)/);
});

test("dismissed: accepting it is refused and nothing changes", () => {
  let s = raise(student(), lesson("l1", day(1)), [football()], day(1));
  s = { ...s, suggestions: reviewSuggestion(s, s.suggestions[0].id, "dismiss", "t1", day(2)).suggestions };
  const r = accept(s, s.suggestions[0].id);
  assert.equal(r.outcome, "refused");
  assert.equal(r.student.profile.interests, "drawing");
});

test("focus and preference land in the programme's own boxes", () => {
  const s = raise(
    student(),
    lesson("l1", day(1)),
    [
      { kind: "focus", value: "more speaking practice", said_by: "tutor", evidence: "from now on more speaking" },
      { kind: "preference", value: "pictures before words", said_by: "learner", evidence: "can I see a picture first" },
    ],
    day(1),
  );
  const [focus, pref] = s.suggestions;
  const a = accept(s, focus.id).student;
  const b = accept(a, pref.id).student;
  assert.equal(b.profile.learning.objectives, "more speaking practice");
  assert.equal(b.profile.learning.preferences, "pictures before words");
  assert.equal(focus.basis, "tutor");
});

// ---------------------------------------------------------------------------
// The level rule, and stale suggestions
// ---------------------------------------------------------------------------

const solidSkill = (topic, i) =>
  rules.recordLesson(
    { id: `sk-${i}`, topic, status: "solid", note: "", firstSeen: day(1), lastSeen: day(1), lessonIds: [`l${i}`] },
    `l${i}`,
    "solid",
    day(1),
  );

test("level: many skills shown unaided suggest a look one level up; stale once the level changes", () => {
  const skills = ["Colours", "Numbers", "Animals", "Can for ability", "This is my"].map(solidSkill);
  assert.ok(skills.every((s) => assessSkill(s, day(5)).state === "demonstrated_strength"));
  const s0 = student({ skills });
  const c = levelCandidate(s0, day(5));
  assert.equal(c.kind, "level");
  assert.equal(c.proposed, "intermediate");
  assert.equal(c.levelWas, "elementary");
  assert.equal(c.basis, "rules");
  assert.equal(c.evidence.length, 5);
  // No level on the profile: no guess.
  assert.equal(levelCandidate(student({ skills, profile: {} }), day(5)), null);
  // Too few: nothing.
  assert.equal(levelCandidate(student({ skills: skills.slice(0, 3) }), day(5)), null);

  const s = { ...s0, suggestions: raiseSuggestions(s0, [c], day(5), newId) };
  // The tutor changed the level by hand meanwhile: stale, refused.
  const moved = { ...s, profile: { ...s.profile, level: "upper" } };
  assert.match(suggestionsForTutor(moved).pending[0].stale, /changed/);
  assert.equal(accept(moved, s.suggestions[0].id).outcome, "refused");
  // As it is: accepted, the level is logged as a value.
  const r = accept(s, s.suggestions[0].id);
  assert.equal(r.student.profile.level, "intermediate");
  assert.deepEqual(r.change.before, { level: "elementary" });
  assert.deepEqual(r.change.after, { level: "intermediate" });
  // An edited level must be a level.
  const s2 = { ...s0, suggestions: raiseSuggestions(s0, [c], day(5), newId) };
  assert.equal(accept(s2, s2.suggestions[0].id, accepted, "genius").outcome, "refused");
});

// ---------------------------------------------------------------------------
// Never a fact
// ---------------------------------------------------------------------------

const MARK = "zebrafencing";

test("a pending suggestion appears in nothing written for or about the learner", () => {
  let s = raise(
    student({
      skills: [solidSkill("Colours", 1)],
      profile: { age: 9, level: "elementary", interests: "drawing", learning: { objectives: "speaking" } },
    }),
    lesson("l1", day(1)),
    [
      { kind: "interest", value: MARK, said_by: "learner", evidence: `I love ${MARK}` },
      { kind: "focus", value: `${MARK} focus`, said_by: "tutor", evidence: `${MARK} from now on` },
      { kind: "preference", value: `${MARK} style`, said_by: "learner", evidence: `${MARK} please` },
    ],
    day(1),
  );
  assert.equal(s.suggestions.length, 3);
  const learner = plannerLearner(learnerFacts(s.profile), childMemory(s.skills, { now: day(5), hide: [s.name] }, rules));
  const outputs = [
    describeLearner(s.name, s.profile),
    JSON.stringify(learnerFacts(s.profile)),
    describeLearners([learner]),
    describePreferences(s.profile),
    describeMemory([learner.memory]),
    describeGroupContext(groupPlannerContext({ objectives: "talk together" }, [learner, learner])),
    JSON.stringify(forFamily(s)),
  ];
  for (const out of outputs) assert.ok(!out.includes(MARK), out);
  assert.equal(forFamily(s).suggestions, undefined);
  // Dismissed ones neither.
  s = { ...s, suggestions: reviewSuggestion(s, s.suggestions[0].id, "dismiss", "t1", day(2)).suggestions };
  assert.ok(!describeLearner(s.name, s.profile).includes(MARK));
});

// ---------------------------------------------------------------------------
// Deletion
// ---------------------------------------------------------------------------

test("a deleted lesson takes its quotes out; a pending suggestion with nothing left goes", () => {
  let s = raise(student(), lesson("l1", day(1)), [football()], day(1));
  s = raise(s, lesson("l2", day(2)), [{ kind: "preference", value: "songs", said_by: "learner", evidence: "can we sing" }], day(2));
  s = raise(s, lesson("l3", day(3)), [football("tutor", "football again")], day(3));
  const out = suggestionsWithout(s.suggestions, new Set(["l2", "l3"]));
  assert.equal(out.length, 1);
  assert.deepEqual(out[0].evidence.map((e) => e.lessonId), ["l1"]);
  const patch = withoutLessons(s, new Set(["l1", "l3"]));
  assert.ok(!JSON.stringify(patch.suggestions).includes("Saturday"));
});
