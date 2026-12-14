/**
 * Ranking suggestions (F14-T03, decision D44): a deterministic order from
 * urgency then evidence strength, ties stable, no score shown, stale and
 * dismissed ones never resurfacing, an uncertainty on every item, and deep
 * links that point at pages the app already has. Fictional learners only.
 * Run with `npm test`.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { RANKING_RULE, rankSuggestions } from "../src/lib/suggestionRanking.ts";
import { fromSignals, raiseSuggestions, reviewSuggestion, suggestionsForTutor } from "../src/lib/suggestions.ts";
import { suggestedNext, tabHref } from "../src/lib/studentPage.ts";

const T0 = "2026-11-01T10:00:00.000Z";
const day = (n) => new Date(Date.parse(T0) + n * 86_400_000).toISOString();

/** One evidence record on a fictional learner. */
const ev = (over = {}) => ({ at: T0, lessonId: "l1", quote: "I play football every Saturday", ...over });

/** A stored suggestion, with only what ranking and the card read. */
const sug = (id, over = {}) => ({
  id,
  kind: "interest",
  key: `interest:${id}`,
  proposed: "football",
  reason: "They brought it up in the lesson",
  basis: "learner",
  source: "lesson_summary",
  evidence: [ev()],
  state: "pending",
  createdAt: T0,
  updatedAt: T0,
  ...over,
});

/** A suggested next step, as studentPage.ts returns it. */
const step = (kind, over = {}) => ({
  kind,
  text: "Debrief: Lesson l2",
  why: "The newest lesson is waiting for this.",
  href: `/lesson/l2/${kind === "review" ? "review?view=homework" : "debrief"}`,
  ...over,
});

/** A lesson for a fictional learner "s1", with only what studentPage.ts reads. */
const lesson = (id, over = {}) => ({ id, studentId: "s1", title: `Lesson ${id}`, kind: "lesson", mode: "online", createdAt: T0, debrief: [], ...over });

/** rankSuggestions with the empty queues, overridden per test. */
const rank = (input = {}) =>
  rankSuggestions({ studentId: "s1", queue: { pending: [], dismissed: [] }, steps: [], ...input });

// --- order -------------------------------------------------------------------

test("nothing raised is an empty state, not a made-up suggestion", () => {
  assert.deepEqual(rank(), { items: [], stale: 0, dismissed: 0, more: 0 });
  assert.doesNotMatch(RANKING_RULE, /[%\d]/);
});

test("something waiting on you now beats a stronger profile decision", () => {
  const waiting = step("lesson", { text: "Debrief: Lesson l2", href: "/lesson/l2/debrief", lessonId: "l2", at: T0 });
  const level = sug("lvl", {
    kind: "level",
    key: "level",
    proposed: "intermediate",
    reason: "Five skills shown unaided: worth checking whether Elementary still fits.",
    basis: "rules",
    source: "evidence_rules",
    levelWas: "elementary",
    evidence: [ev({ skillId: "sk-1", lessonId: undefined }), ev({ skillId: "sk-2", lessonId: undefined }), ev({ skillId: "sk-3", lessonId: undefined })],
  });
  const r = rank({ queue: { pending: [level], dismissed: [] }, steps: [waiting] });
  assert.deepEqual(
    r.items.map((i) => i.kind),
    ["lesson", "level"],
  );
  // Urgency won even though the level rests on much more evidence.
  assert.ok(r.items[0].strength < r.items[1].strength);
});

test("within the same urgency, the stronger evidence comes first", () => {
  const learnerSaid = sug("learner", { basis: "learner", reason: "They brought it up in the lesson" });
  const tutorSaid = sug("tutor", { proposed: "more speaking", basis: "tutor", reason: "You said it in the debrief" });
  const r = rank({ queue: { pending: [learnerSaid, tutorSaid], dismissed: [] } });
  assert.deepEqual(
    r.items.map((i) => i.suggestion.id),
    ["tutor", "learner"],
  );
});

test("ties keep the order the app raised them in, and the same records give the same list", () => {
  const p1 = step("practice", { text: "Go over past simple", href: tabHref("s1", "progress", { skill: "sk-1" }), skillId: "sk-1" });
  const p2 = step("practice", { text: "Go over animals", href: tabHref("s1", "progress", { skill: "sk-2" }), skillId: "sk-2" });
  const first = rank({ steps: [p1, p2] });
  const again = rank({ steps: [p1, p2] });
  assert.deepEqual(
    first.items.map((i) => i.text),
    ["Go over past simple", "Go over animals"],
  );
  assert.deepEqual(
    again.items.map((i) => i.id),
    first.items.map((i) => i.id),
  );
  assert.deepEqual(
    rank({ steps: [p2, p1] }).items.map((i) => i.text),
    ["Go over animals", "Go over past simple"],
  );
});

test("the card's limit keeps the top of the list and counts the rest", () => {
  const r = rank({ queue: { pending: [sug("a"), sug("b", { basis: "tutor" }), sug("c")], dismissed: [] }, limit: 1 });
  assert.deepEqual(
    r.items.map((i) => i.suggestion.id),
    ["b"],
  );
  assert.equal(r.more, 2);
});

// --- stale and dismissed -----------------------------------------------------

test("a stale pending suggestion is counted, never listed", () => {
  const live = sug("live");
  const stale = sug("stale", {
    kind: "level",
    key: "level",
    proposed: "intermediate",
    levelWas: "elementary",
    basis: "rules",
    source: "evidence_rules",
    stale: "The level on the profile was changed after this was suggested.",
  });
  const r = rank({ queue: { pending: [stale, live], dismissed: [] } });
  assert.deepEqual(
    r.items.map((i) => i.suggestion.id),
    ["live"],
  );
  assert.equal(r.stale, 1);
});

test("a dismissed suggestion is counted, never repeated here", () => {
  const dismissed = reviewSuggestion({ suggestions: [sug("a")] }, "a", "dismiss", "t1", day(1), "Not true");
  const queue = suggestionsForTutor({ profile: {}, suggestions: dismissed.suggestions });
  const r = rank({ queue });
  assert.equal(r.items.length, 0);
  assert.equal(r.dismissed, 1);
});

test("a dismissal keeps the tutor's reason, and stays without one when none was given", () => {
  const withNote = reviewSuggestion({ suggestions: [sug("a")] }, "a", "dismiss", "t1", day(2), "  Not true  ");
  assert.equal(withNote.suggestions[0].resolved.note, "Not true");
  assert.equal(withNote.suggestions[0].resolved.by, "t1");
  const plain = reviewSuggestion({ suggestions: [sug("b")] }, "b", "dismiss", "t1", day(2));
  assert.deepEqual(plain.suggestions[0].resolved, { at: day(2), by: "t1" });
});

test("the same evidence does not raise a dismissed suggestion again", () => {
  const base = { id: "s1", profile: { age: 9, level: "elementary", interests: "drawing" }, suggestions: [] };
  const heard = { id: "l1", kind: "lesson", createdAt: T0, endedAt: T0 };
  const signals = () => [{ kind: "interest", value: "Football", said_by: "learner", evidence: "I play football every Saturday" }];
  const raised = raiseSuggestions(base, fromSignals(heard, signals()), T0, () => "sug-1");
  assert.equal(raised.length, 1);
  let s = { ...base, suggestions: raised };
  s = { ...s, suggestions: reviewSuggestion(s, "sug-1", "dismiss", "t1", day(1), "One-off").suggestions };
  assert.equal(raiseSuggestions(s, fromSignals(heard, signals()), day(2), () => "sug-2"), null);
  assert.equal(suggestionsForTutor(s).pending.length, 0);
});

// --- links, sources and uncertainty -----------------------------------------

test("deep links point at the pages the app already has", () => {
  const steps = suggestedNext({
    studentId: "s1",
    archived: false,
    lessons: [lesson("l1", { endedAt: T0, debrief: [{ at: T0, text: "worked on past simple" }] })],
    waiting: [{ id: "r1", title: "Smart Review: past simple" }],
    picks: [],
  });
  const level = sug("lvl", {
    kind: "level",
    key: "level",
    proposed: "intermediate",
    basis: "rules",
    source: "evidence_rules",
    levelWas: "elementary",
    evidence: [ev({ skillId: "sk-1", lessonId: undefined })],
  });
  const r = rank({ queue: { pending: [level], dismissed: [] }, steps });
  const byKind = Object.fromEntries(r.items.map((i) => [i.kind, i]));
  assert.equal(byKind.lesson.href, "/lesson/l1/review");
  assert.equal(byKind.review.href, "/lesson/r1/review?view=homework");
  assert.equal(byKind.level.href, "/student/s1?tab=settings#suggestions");
  for (const item of r.items) assert.match(item.href, /^\/(student|lesson|plans|copilot)\b/);
});

test("a practice pick links to the topic's evidence on the Progress tab", () => {
  const steps = suggestedNext({
    studentId: "s1",
    archived: false,
    lessons: [lesson("l1", { homework: { sentAt: T0, exercises: [{}] } })],
    waiting: [],
    picks: [{ skillId: "sk-1", topic: "past simple", why: "due for review" }],
  });
  assert.equal(steps[0].kind, "practice");
  const item = rank({ steps }).items[0];
  assert.equal(item.href, tabHref("s1", "progress", { skill: "sk-1" }));
  assert.equal(item.step.skillId, "sk-1");
  assert.match(item.href, /^\/student\/s1\?tab=progress&skill=sk-1#skill-sk-1$/);
});

test("every item keeps its own words and records, says its source and uncertainty, and shows no score", () => {
  const stored = sug("a");
  const r = rank({ queue: { pending: [stored], dismissed: [] }, steps: [step("lesson", { lessonId: "l2", at: T0 })] });
  const profile = r.items.find((i) => i.suggestion);
  assert.equal(profile.kind, "interest");
  assert.equal(profile.text, "football");
  assert.equal(profile.why, stored.reason);
  assert.deepEqual(profile.evidence, stored.evidence);
  for (const item of r.items) {
    assert.ok(item.source.length > 0);
    assert.ok(item.uncertainty.length > 10, "an uncertainty is said, not implied");
    assert.ok(item.timing.length > 0);
    assert.equal("score" in item, false);
    const shown = [item.text, item.why, item.source, item.uncertainty, item.timing].join(" ");
    assert.doesNotMatch(shown, /%|\bscore\b|\bstrength\b|\bconfidence\b/i);
  }
});

test("the copilot entry is offered only when its pilot is open", () => {
  assert.equal(rank({ queue: { pending: [sug("a")], dismissed: [] } }).items[0].copilotHref, undefined);
  const open = rank({ queue: { pending: [sug("a")], dismissed: [] }, copilotOpen: true });
  assert.equal(open.items[0].copilotHref, "/copilot?student=s1");
  assert.match(open.items[0].copilotHref, /^\/copilot\?student=/);
});
