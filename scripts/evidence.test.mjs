/**
 * The taxonomy, the evidence contract and the five descriptive states
 * (F02-T02, F02-T03). Fictional learners only. Run with
 * `node --import ./scripts/ts-resolve.mjs --test scripts/evidence.test.mjs`.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { RULES_VERSION, assessSkill, classifiedMistakes, learningState, readEvidence } from "../src/lib/evidence.ts";
import { EVERY_GAME, findSkill, memoryState, recordGame, recordLesson, recordPractice, withIds } from "../src/lib/memory.ts";
import { conceptOf, conceptOfSkill, domainOf } from "../src/lib/taxonomy.ts";

const T0 = "2026-11-01T10:00:00.000Z";
const day = (n) => new Date(new Date(T0).getTime() + n * 86_400_000).toISOString();
const skill = (over = {}) => ({
  topic: "Past simple",
  status: "improving",
  note: "went, saw, had",
  firstSeen: T0,
  lastSeen: T0,
  lessonIds: [],
  ...over,
});
const game = (right, total, over = {}) => ({ at: day(1), lessonId: "h1", source: "homework", right, total, mistakes: [], kind: "choose", ...over });
const lesson = (s, status, at, id = "l1") => recordLesson({ ...s, lessonIds: [...new Set([...s.lessonIds, id])] }, id, status, at);

// ---------------------------------------------------------------------------
// Taxonomy
// ---------------------------------------------------------------------------

test("equivalent terms are one concept; related ones stay apart", () => {
  assert.equal(conceptOf("simple past").id, "grammar.past-simple");
  assert.equal(conceptOf("Past Simple tense").id, "grammar.past-simple");
  assert.equal(conceptOf("Irregular past tense verbs").id, "grammar.past-simple.irregular");
  assert.equal(conceptOf("irregular verbs").parent, "grammar.past-simple");
  assert.notEqual(conceptOf("irregular verbs").id, conceptOf("past simple").id);
  assert.equal(conceptOf("Telling the time"), undefined, "unknown stays unknown");
});

test("a skill is found by its concept, worded another way", () => {
  const skills = withIds([skill(), skill({ topic: "Irregular past verbs", firstSeen: day(1) })]);
  assert.equal(findSkill(skills, "simple past").topic, "Past simple");
  assert.equal(findSkill(skills, "irregular verbs").topic, "Irregular past verbs");
});

test("domains: concept first, then area; legacy areas are not guessed", () => {
  assert.equal(domainOf(skill({ area: "other" })), "grammar");
  assert.equal(domainOf({ topic: "Naming fruit", area: "vocabulary" }), "vocabulary");
  assert.equal(domainOf({ topic: "Story questions", area: "comprehension" }), null);
  assert.equal(domainOf({ topic: "Day 1: Light", area: "curriculum" }), null);
  assert.equal(conceptOfSkill({ topic: "Old name", aliases: ["simple past"] }).id, "grammar.past-simple");
});

// ---------------------------------------------------------------------------
// Evidence contract
// ---------------------------------------------------------------------------

test("a game records its kind, level, skipped rounds and unknown help", () => {
  const s = recordPractice(skill(), game(3, 4, { kind: "build", skipped: 2 }));
  const e = s.evidence.at(-1);
  assert.equal(e.kind, "build");
  assert.equal(e.assessment, "recall");
  assert.equal(e.assistance, "unknown");
  assert.equal(e.skipped, 2);
  assert.equal(e.total, 4, "the stored result is what was marked");
});

test("a lesson is the tutor's observation, and taught", () => {
  const e = recordLesson(skill(), "l1", "improving", T0).evidence.at(-1);
  assert.equal(e.assessment, "observation");
  assert.equal(e.progression, "taught");
});

test("the same game twice is one activity; with EVERY_GAME on, two games in one homework are two", () => {
  const goed = { mistakes: [{ asked: "I ___ home", answered: "goed", correct: "went" }] };
  let s = recordPractice(skill(), game(1, 4, goed), true);
  s = recordPractice(s, game(1, 4, goed), true);
  assert.equal(s.evidence.length, 1);
  assert.equal(s.mistakes.length, 1);
  s = recordPractice(s, game(4, 4, { kind: "speak" }), true);
  assert.equal(s.evidence.length, 2);
  assert.equal(s.mistakes.length, 1, "the other game's mistakes are kept");
  // Read once each, whatever is stored.
  const doubled = { ...s, evidence: [...s.evidence, ...s.evidence] };
  assert.equal(readEvidence(doubled).length, 2);
});

test("while the pilot runs (EVERY_GAME off), a homework's last game replaces its earlier ones", () => {
  assert.equal(EVERY_GAME, false);
  let s = recordPractice(skill(), game(1, 4, { mistakes: [{ asked: "I ___ home", answered: "goed", correct: "went" }] }));
  s = recordPractice(s, game(4, 4, { kind: "speak" }));
  assert.equal(s.evidence.length, 1);
  assert.equal(s.evidence[0].kind, "speak");
  assert.equal(s.mistakes.length, 0, "as before the change: the earlier game's mistakes go with it");
});

test("one game on two skills is one attempt on each, and says so", () => {
  const skills = withIds([skill(), skill({ topic: "Irregular past verbs", firstSeen: day(1) })]);
  const out = recordGame(skills, skills.map((s) => s.id), "x", game(4, 4));
  assert.equal(out[0].evidence.length, 1);
  assert.equal(out[1].evidence.length, 1);
  assert.deepEqual(out[0].evidence[0].sharedWith, [skills[1].id]);
  assert.deepEqual(out[1].evidence[0].sharedWith, [skills[0].id]);
});

// ---------------------------------------------------------------------------
// States
// ---------------------------------------------------------------------------

test("nothing recorded is insufficient evidence", () => {
  const a = assessSkill(skill(), day(1));
  assert.equal(a.state, "insufficient_evidence");
  assert.equal(a.rulesVersion, RULES_VERSION);
});

test("the same evidence gives the same state, in any order", () => {
  let s = lesson(skill(), "struggling", T0);
  s = recordPractice(s, game(4, 4, { at: day(2), lessonId: "h1" }));
  s = recordPractice(s, game(5, 5, { at: day(4), lessonId: "h2", kind: "build" }));
  const a = assessSkill(s, day(5));
  const b = assessSkill({ ...s, evidence: [...s.evidence].reverse() }, day(5));
  assert.deepEqual(a, b);
  assert.equal(a.state, "developing", "two good games after the tutor saw difficulty");
  assert.equal(s.evidence.filter((e) => e.source === "lesson").at(-1).status, "struggling", "history is kept");
});

test("skipped rounds are not wrong, and an unplayed game says nothing", () => {
  // Five rounds, four skipped, the one marked was right: too little to say.
  const s = recordPractice(skill(), game(1, 1, { skipped: 4 }));
  assert.equal(learningState(s, day(2)), "introduced");
  // Two skipped-heavy games, every marked round right: never a weakness.
  const t = recordPractice(s, game(2, 2, { lessonId: "h2", skipped: 6, at: day(2) }));
  assert.notEqual(learningState(t, day(3)), "needs_practice");
});

test("games alone: one says nothing, two poor ones need practice", () => {
  const one = recordPractice(skill(), game(0, 4));
  assert.equal(learningState(one, day(2)), "introduced");
  const two = recordPractice(one, game(1, 4, { lessonId: "h2", at: day(3) }));
  assert.equal(learningState(two, day(4)), "needs_practice");
});

test("recognition-only success is not demonstrated strength", () => {
  let s = skill();
  for (let i = 0; i < 5; i++) s = recordPractice(s, game(5, 5, { lessonId: `h${i}`, at: day(i + 1), kind: "choose" }));
  const a = assessSkill(s, day(10));
  assert.equal(a.state, "developing");
  assert.deepEqual(a.shown, ["recognition"]);
});

test("the tutor seeing it done unaided is demonstrated strength", () => {
  const a = assessSkill(lesson(skill(), "solid", T0), day(1));
  assert.equal(a.state, "demonstrated_strength");
  assert.deepEqual(a.shown, ["application"]);
});

test("assisted is not independent", () => {
  const s = lesson(skill(), "solid", T0);
  s.evidence[0].assistance = "assisted";
  assert.equal(learningState(s, day(1)), "developing");
  // An open task done with help, at home or in class, is partial, not strength.
  const t = recordPractice(skill(), game(4, 4, { kind: "speak" }));
  t.evidence[0].assistance = "assisted";
  const u = recordPractice(t, game(4, 4, { kind: "speak", lessonId: "h2", at: day(2) }));
  u.evidence[1].assistance = "assisted";
  assert.notEqual(learningState(u, day(3)), "demonstrated_strength");
});

test("unknown help is not independent: an open task at home is not strength", () => {
  let s = recordPractice(skill(), game(4, 4, { kind: "speak" }));
  s = recordPractice(s, game(4, 4, { kind: "speak", lessonId: "h2", at: day(2) }));
  assert.equal(learningState(s, day(3)), "developing");
});

test("two poor games after the tutor's solid make it developing, not a weakness", () => {
  let s = lesson(skill(), "solid", T0);
  s = recordPractice(s, game(1, 4, { at: day(2) }));
  assert.equal(learningState(s, day(3)), "demonstrated_strength", "one game is not proof");
  s = recordPractice(s, game(0, 4, { lessonId: "h2", at: day(3) }));
  assert.equal(learningState(s, day(4)), "developing");
});

test("retention needs the skill shown again after an interval", () => {
  let s = lesson(skill(), "solid", T0);
  s = recordPractice(s, game(4, 4, { kind: "build", at: day(2) }));
  assert.equal(assessSkill(s, day(3)).retained, false, "two days later is not retention");
  s = recordPractice(s, game(4, 4, { kind: "build", lessonId: "h2", at: day(20) }));
  assert.equal(assessSkill(s, day(21)).retained, true);
  // Picking from options later does not show it was kept.
  let t = lesson(skill(), "solid", T0);
  t = recordPractice(t, game(4, 4, { kind: "choose", at: day(20) }));
  assert.equal(assessSkill(t, day(21)).retained, false);
});

test("old evidence is uncertainty, not regression", () => {
  const s = lesson(skill(), "solid", T0);
  const later = assessSkill(s, day(200));
  assert.equal(later.state, "demonstrated_strength");
  assert.equal(later.uncertain, true);
  assert.equal(assessSkill(s, day(5)).uncertain, false);
});

test("legacy skills without new fields still get a sensible state", () => {
  // Before evidence was kept: lessons and the tutor's status only.
  assert.equal(learningState(skill({ lessonIds: ["l1"], status: "struggling" }), day(1)), "needs_practice");
  assert.equal(learningState(skill({ lessonIds: ["l1"], status: "improving" }), day(1)), "developing");
  assert.equal(learningState(skill({ lessonIds: ["l1"], status: "solid" }), day(1)), "demonstrated_strength");
  // Older evidence entries with no kind, level or help recorded.
  const old = skill({
    lessonIds: ["l1"],
    status: "improving",
    evidence: [
      { at: T0, source: "lesson", lessonId: "l1", status: "improving" },
      { at: day(2), source: "homework", lessonId: "h1", right: 5, total: 5 },
      { at: day(3), source: "homework", lessonId: "h2", right: 5, total: 5 },
    ],
  });
  const a = assessSkill(old, day(4));
  assert.equal(a.state, "developing", "an old game with no kind proves no more than recognition");
  assert.deepEqual(a.shown, ["recognition"]);
  // The existing memory state is untouched.
  assert.equal(memoryState(old, day(4)), "improving");
});

test("newer evidence resolves an active weakness; the mistakes stay", () => {
  let s = lesson(skill(), "struggling", T0);
  s = recordPractice(s, game(1, 4, { mistakes: [{ asked: "I ___ home", answered: "goed", correct: "went" }], at: day(1) }));
  assert.equal(learningState(s, day(2)), "needs_practice");
  s = recordPractice(s, game(4, 4, { lessonId: "h2", kind: "build", at: day(5) }));
  s = recordPractice(s, game(5, 5, { lessonId: "h3", kind: "build", at: day(9) }));
  assert.equal(learningState(s, day(10)), "developing");
  assert.equal(s.mistakes.length, 1);
});

// ---------------------------------------------------------------------------
// Mistakes
// ---------------------------------------------------------------------------

test("mistakes: repeated is a knowledge gap, no answer is technical, the rest unclear", () => {
  let s = recordPractice(skill(), game(1, 3, { mistakes: [{ asked: "Yesterday I ___ home", answered: "goed", correct: "went" }, { asked: "She ___ a cat", answered: "(nothing)", correct: "saw" }] }));
  s = recordPractice(s, game(1, 2, { lessonId: "h2", kind: "build", mistakes: [{ asked: "We went to school", answered: "We goed to school", correct: "went" }] }));
  s = recordPractice(s, game(0, 2, { lessonId: "h3", kind: "repeat", mistakes: [{ asked: "I had a dog", answered: "I hat a dog" }] }));
  const types = classifiedMistakes(s).map((m) => m.type);
  assert.deepEqual(types, ["knowledge_gap", "technical", "knowledge_gap", "unclear"]);
  // The tutor's word wins.
  s.mistakes[3].type = "slip";
  assert.equal(classifiedMistakes(s)[3].type, "slip");
});

test("a round whose answer never arrived counts neither way", () => {
  // 1 of 3 right, but one wrong was a technical failure: read as 1 of 2.
  const s = recordPractice(skill(), game(1, 3, { mistakes: [{ asked: "a", answered: "(nothing)" }, { asked: "b", answered: "x", correct: "y" }] }));
  const [r] = readEvidence(s);
  assert.equal(r.outcome, "partial");
  assert.equal(s.evidence[0].total, 3, "the stored result is unchanged");
});
