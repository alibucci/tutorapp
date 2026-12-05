/**
 * Cosmetic or substantive (F06-T05, teachingContent.ts): a new picture,
 * layout, icon, order or tutor's note leaves what the learners are taught as
 * it was, so the language and level check still holds; a change to the
 * words, a task or its answers makes that check out of date.
 *
 * Fictional lesson only. Run with `npm test`.
 */
import assert from "node:assert/strict";
import { test } from "node:test";

const { teachingVersion, languageReviewCurrent } = await import("../src/lib/teachingContent.ts");

const NOW = "2026-12-05T10:00:00.000Z";
const quiz = { id: "q1", version: 1, mode: "check", exercise: { kind: "choose", title: "Past tense", rounds: [{ prompt: "I ___ home.", options: ["went", "go"], answer: 0 }] } };
const slides = () => [
  { id: "s1", part: "warmup", title: "Your weekend", text: "What did you do?", image: "plan1-a.png", variant: "split", emoji: "🏖️", notes: "Ask each child." },
  { id: "s2", part: "activity", title: "Practice", points: ["went", "saw"], check: quiz, activityId: "a1" },
];
const lesson = (s = slides(), sheets = []) => ({ slides: s, sheets, videos: [], builtAt: NOW });
const v = (m) => teachingVersion(m);
const edit = (i, patch) => {
  const s = slides();
  s[i] = { ...s[i], ...patch };
  return lesson(s);
};

test("a cosmetic change leaves what is taught as it was", () => {
  const base = v(lesson());
  assert.equal(v(edit(0, { image: "plan1-b.png" })), base, "another picture");
  assert.equal(v(edit(0, { image: undefined })), base, "picture taken off");
  assert.equal(v(edit(0, { variant: "full", icon: "sun", emoji: "⚽" })), base, "layout, icon, emoji");
  assert.equal(v(edit(0, { notes: "Ask the quiet one first." })), base, "the tutor's own note");
  assert.equal(v(lesson(slides().reverse())), base, "another order");
  assert.equal(v(edit(1, { check: { ...quiz, id: "q9", version: 4 } })), base, "the quiz's number is not its task");
  assert.equal(v(edit(0, { id: "other", editedAt: NOW })), base);
});

test("a substantive change changes it", () => {
  const base = v(lesson());
  assert.notEqual(v(edit(0, { text: "What did you do on Sunday?" })), base, "a grammar fix in the words");
  assert.notEqual(v(edit(1, { points: ["went", "saw", "ate"] })), base, "a word added");
  assert.notEqual(v(edit(1, { terms: [{ word: "beach" }] })), base, "a vocabulary component added");
  const task = { ...quiz.exercise, rounds: [{ prompt: "I ___ home.", options: ["went", "go"], answer: 1 }] };
  assert.notEqual(v(edit(1, { check: { ...quiz, exercise: task } })), base, "the answer changed");
  assert.notEqual(v(edit(1, { check: { ...quiz, mode: "practice" } })), base, "practice instead of a check");
  assert.notEqual(v(lesson(slides().slice(0, 1))), base, "an activity's slide removed");
  assert.notEqual(v(lesson(slides(), [{ id: "w1", kind: "worksheet", title: "Gaps", items: ["I ___ home."] }])), base, "a sheet added");
});

test("the language check stays current through a cosmetic change and goes out of date with the words", () => {
  const card = { materials: lesson(), blueprint: { version: 3 } };
  const review = { at: NOW, blueprintVersion: 3, builtAt: NOW, read: v(card.materials), ok: true, items: [] };
  assert.equal(languageReviewCurrent(review, card), true);
  assert.equal(languageReviewCurrent(review, { ...card, materials: edit(0, { image: "plan1-b.png" }) }), true);
  assert.equal(languageReviewCurrent(review, { ...card, materials: { ...lesson(), builtAt: "2026-12-06T00:00:00.000Z" } }), true, "rebuilt the same");
  assert.equal(languageReviewCurrent(review, { ...card, materials: edit(0, { text: "What did you do on Sunday?" }) }), false);
  assert.equal(languageReviewCurrent(review, { ...card, blueprint: { version: 4 } }), false, "the outline changed");
  assert.equal(languageReviewCurrent(review, { ...card, materials: undefined }), false);
});

test("a check made before it recorded what it read goes by the build, as before", () => {
  const card = { materials: lesson(), blueprint: { version: 3 } };
  const old = { at: NOW, blueprintVersion: 3, builtAt: NOW, ok: true, items: [] };
  assert.equal(languageReviewCurrent(old, card), true);
  assert.equal(languageReviewCurrent(old, { ...card, materials: { ...lesson(), builtAt: "2026-12-06T00:00:00.000Z" } }), false);
});
