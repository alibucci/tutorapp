/**
 * Consent and content-authorization at homework delivery, for the
 * content-track-aware homework added alongside trackExercises
 * (autoHomework.ts). A Bible story reaches a child only once a tutor has
 * opened it and sent it, and only once its card is approved (Viktor, 24 Nov:
 * "a story is not sent unseen") - a rule the scheduled programme
 * (lesson.module.storyId) already held. These tests prove it also holds for
 * a live lesson taught from a Christianity-track plan card
 * (lesson.planCard.storyId), which trackExercises now builds homework from.
 * Character Development has no such gate: it is secular by default, with no
 * founder rule requiring a manual send, so it is proven NOT to be held back.
 * No model call, no real content - synthetic fixtures only.
 */
import assert from "node:assert/strict";
import { test } from "node:test";

const { sendsItself, AUTO_SINCE } = await import("../src/lib/homework.ts");
const { markSent, buildApplies, autoApplies } = await import("../src/lib/autoHomework.ts");
const { GENESIS } = await import("../src/content/christianity/genesis.ts");
const { CHARACTER_CARDS } = await import("../src/content/character/cards.ts");

const APPROVED_STORY = GENESIS.find((c) => c.approved);
const CHARACTER = CHARACTER_CARDS[0];
const AFTER_AUTO_SINCE = new Date(Date.parse(AUTO_SINCE) + 1000).toISOString();
const BEFORE_AUTO_SINCE = new Date(Date.parse(AUTO_SINCE) - 1000).toISOString();
const STUDENT = {}; // styleFor/sentStyle only read optional fields, all absent here.
// Parent's consent, ticked on: student.modules.christianity.enabled.
const CONSENTED = { modules: { christianity: { enabled: true, position: 0, passed: [], parentAskedAt: AFTER_AUTO_SINCE } } };
const REVOKED = { modules: { christianity: { enabled: false, position: 0, passed: [], parentAskedAt: AFTER_AUTO_SINCE } } };

function lesson(overrides) {
  return { createdAt: AFTER_AUTO_SINCE, debrief: [], ...overrides };
}

test("a live lesson taught from a Christianity-track plan card does not send itself - a story is not sent unseen", () => {
  const l = lesson({ planCard: { planId: "p1", cardId: "c1", storyId: APPROVED_STORY.id } });
  assert.equal(sendsItself(l), false);
});

test("the scheduled programme's own story lesson still does not send itself (regression)", () => {
  const l = lesson({ module: { id: "m1", storyId: APPROVED_STORY.id } });
  assert.equal(sendsItself(l), false);
});

test("a live lesson taught from a Character-track plan card still sends itself - no founder rule holds Character back", () => {
  const l = lesson({ planCard: { planId: "p1", cardId: "c1", characterId: CHARACTER.id } });
  assert.equal(sendsItself(l), true);
});

test("an ordinary lesson with no plan card still sends itself (regression)", () => {
  assert.equal(sendsItself(lesson({})), true);
});

test("markSent refuses a live-lesson story whose card is not confirmed approved", () => {
  const current = lesson({
    planCard: { planId: "p1", cardId: "c1", storyId: "no-such-story-synthetic-id" },
    homework: { focus: "", exercises: [{ kind: "order", title: "t", topic: "t", rounds: [{ events: ["a"], why: "a" }] }] },
  });
  const result = markSent(current, CONSENTED, true);
  assert.ok("error" in result, "an unconfirmed story card must block sending, not just hide a warning");
  assert.equal(result.status, 409);
});

test("markSent sends a live-lesson story whose card is approved and whose consent is on", () => {
  const current = lesson({
    planCard: { planId: "p1", cardId: "c1", storyId: APPROVED_STORY.id },
    homework: { focus: "", exercises: [{ kind: "questions", title: "t", topic: "t", rounds: [{ question: "q", options: ["a"], answer: 0, why: "a" }] }] },
  });
  const result = markSent(current, CONSENTED, true);
  assert.ok("homework" in result);
  assert.ok(result.homework.sentAt);
});

test("markSent still refuses the scheduled programme's unapproved story (regression)", () => {
  const current = lesson({
    module: { id: "m1", storyId: "no-such-story-synthetic-id" },
    homework: { focus: "", exercises: [{ kind: "order", title: "t", topic: "t", rounds: [{ events: ["a"], why: "a" }] }] },
  });
  const result = markSent(current, CONSENTED, true);
  assert.ok("error" in result);
});

test("markSent never gates a Character-track lesson on story approval - Character has no card-approval concept", () => {
  const current = lesson({
    planCard: { planId: "p1", cardId: "c1", characterId: CHARACTER.id },
    homework: { focus: "", exercises: [{ kind: "order", title: "t", topic: "t", rounds: [{ events: ["a"], why: "a" }] }] },
  });
  const result = markSent(current, STUDENT, true);
  assert.ok("homework" in result, "a Character lesson must not be blocked by the story-approval check");
});

// --------------------------------------------------------------------------
// Build vs. send: a story builds itself after the debrief, same as anything
// else, but only the tutor's own Send - or a re-check that still finds
// sendsItself true - ever marks it sent. HomeworkPanel's mount effect relies
// on this split to auto-build Christianity homework while still holding it
// for the tutor's approval.
// --------------------------------------------------------------------------

test("a live-lesson Bible story builds itself after the debrief, same as anything else", () => {
  const current = lesson({ planCard: { planId: "p1", cardId: "c1", storyId: APPROVED_STORY.id }, debrief: ["we talked about it"] });
  assert.equal(buildApplies(current, { archivedAt: undefined }), true, "a story must still be the server's to build");
  assert.equal(autoApplies(current, { archivedAt: undefined }), false, "but never the server's to send");
});

test("an ordinary lesson still builds AND sends itself (regression)", () => {
  const current = lesson({ debrief: ["we talked about it"] });
  assert.equal(buildApplies(current, { archivedAt: undefined }), true);
  assert.equal(autoApplies(current, { archivedAt: undefined }), true);
});

test("a lesson from before homework automation never builds itself either (regression)", () => {
  const current = lesson({ createdAt: BEFORE_AUTO_SINCE, debrief: ["we talked about it"] });
  assert.equal(buildApplies(current, { archivedAt: undefined }), false);
});

test("a group lesson never builds itself - each child's own split lesson does (regression)", () => {
  const current = lesson({ kind: "group", debrief: ["we talked about it"] });
  assert.equal(buildApplies(current, { archivedAt: undefined }), false);
});

test("an archived student's lesson never builds itself", () => {
  const current = lesson({ debrief: ["we talked about it"] });
  assert.equal(buildApplies(current, { archivedAt: new Date().toISOString() }), false);
});

// --------------------------------------------------------------------------
// Consent revoked after the lesson was prepared (D36): the parent's
// Christianity consent is rechecked at the moment of send, not only when the
// lesson was taught. A story already built must not go out once it is off.
// --------------------------------------------------------------------------

test("markSent refuses a story once Christianity consent for this student has been revoked, even with an approved card", () => {
  const current = lesson({
    planCard: { planId: "p1", cardId: "c1", storyId: APPROVED_STORY.id },
    homework: { focus: "", exercises: [{ kind: "order", title: "t", topic: "t", rounds: [{ events: ["a"], why: "a" }] }] },
  });
  const result = markSent(current, REVOKED, true);
  assert.ok("error" in result, "revoked consent must block sending, prepared or not");
  assert.equal(result.status, 409);
});

test("markSent still sends the same story once consent is confirmed on", () => {
  const current = lesson({
    planCard: { planId: "p1", cardId: "c1", storyId: APPROVED_STORY.id },
    homework: { focus: "", exercises: [{ kind: "order", title: "t", topic: "t", rounds: [{ events: ["a"], why: "a" }] }] },
  });
  const result = markSent(current, CONSENTED, true);
  assert.ok("homework" in result);
  assert.ok(result.homework.sentAt);
});

test("a revoked Christianity consent never blocks a Character-track lesson - the two modules are independent", () => {
  const current = lesson({
    planCard: { planId: "p1", cardId: "c1", characterId: CHARACTER.id },
    homework: { focus: "", exercises: [{ kind: "order", title: "t", topic: "t", rounds: [{ events: ["a"], why: "a" }] }] },
  });
  const result = markSent(current, REVOKED, true);
  assert.ok("homework" in result, "Character has its own authorization rules, not Christianity's consent flag");
});

// --------------------------------------------------------------------------
// Character access withdrawn after the lesson (D36, same principle as
// Christianity consent above): the caller resolves characterOpenTo and
// passes it in, since markSent itself stays synchronous.
// --------------------------------------------------------------------------

test("markSent refuses a Character-track lesson once this tutor's Character access is off", () => {
  const current = lesson({
    planCard: { planId: "p1", cardId: "c1", characterId: CHARACTER.id },
    homework: { focus: "", exercises: [{ kind: "order", title: "t", topic: "t", rounds: [{ events: ["a"], why: "a" }] }] },
  });
  const result = markSent(current, STUDENT, false);
  assert.ok("error" in result, "withdrawn Character access must block sending, prepared or not");
  assert.equal(result.status, 409);
});

test("markSent still sends the same Character lesson once access is confirmed open", () => {
  const current = lesson({
    planCard: { planId: "p1", cardId: "c1", characterId: CHARACTER.id },
    homework: { focus: "", exercises: [{ kind: "order", title: "t", topic: "t", rounds: [{ events: ["a"], why: "a" }] }] },
  });
  const result = markSent(current, STUDENT, true);
  assert.ok("homework" in result);
  assert.ok(result.homework.sentAt);
});

test("characterOpen is never read for a Bible-story or ordinary lesson - only a characterId lesson can be blocked by it", () => {
  const story = lesson({
    planCard: { planId: "p1", cardId: "c1", storyId: APPROVED_STORY.id },
    homework: { focus: "", exercises: [{ kind: "order", title: "t", topic: "t", rounds: [{ events: ["a"], why: "a" }] }] },
  });
  assert.ok("homework" in markSent(story, CONSENTED, false), "characterOpen=false must not block a story lesson");

  const ordinary = lesson({
    homework: { focus: "", exercises: [{ kind: "order", title: "t", topic: "t", rounds: [{ events: ["a"], why: "a" }] }] },
  });
  assert.ok("homework" in markSent(ordinary, STUDENT, false), "characterOpen=false must not block an ordinary lesson");
});
