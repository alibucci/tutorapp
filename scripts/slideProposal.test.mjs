/**
 * AI rewrites as proposals (F06-T03): the AI's slide becomes what the tutor's
 * own edit would store (slideProposal.ts proposedSlide), what changes and what
 * to check is said (proposalNotes), and accepting it in the editor
 * (slideEdit.ts acceptProposal) is one undoable change saved like any other -
 * refused when the slide is no longer as it was when the AI was asked.
 *
 * Fictional lessons only; no model is called. Run with `npm test`.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { cleanSlide } from "../src/lib/lessonPlan.ts";
import { acceptProposal, change, opsFor, slideHash, startEditing, takeSaved, undo } from "../src/lib/slideEdit.ts";
import { proposalNotes, proposedSlide } from "../src/lib/slideProposal.ts";
import { OpsIn, applySlideOps } from "../src/lib/slideSave.ts";

const T0 = "2026-12-04T09:00:00.000Z";
const NOW = "2026-12-04T10:00:00.000Z";
const quiz = {
  kind: "choose",
  title: "Weekend quiz",
  rounds: [
    { sentence: "Yesterday I ___ to the park.", options: ["went", "go", "goes"], answer: 0, why: "Yesterday is over: went." },
    { sentence: "Last night we ___ a film.", options: ["see", "saw", "sees"], answer: 1, why: "Last night is over: saw." },
  ],
};
const harderQuiz = {
  ...quiz,
  rounds: [...quiz.rounds, { sentence: "On Sunday they ___ football.", options: ["play", "played", "plays"], answer: 1, why: "Sunday is over: played." }],
};
const made = (id, raw, extra = {}) => ({ id, ...cleanSlide(raw, { topic: "Weekend", activity: { objectives: ["o-1"], practice: "recall" } }), ...extra });

function lesson() {
  return [
    made("s1", { part: "warmup", title: "Your weekend", text: "What did you do?", icon: "calendar" }, { activityId: "a1" }),
    made(
      "s2",
      { part: "words", layout: "vocab", title: "New words", terms: [{ word: "went" }, { word: "saw" }, { word: "played" }], variant: "grid", icon: "book-open" },
      { activityId: "a2", image: "own-1.png", picture: "children in a park" },
    ),
    made("s3", { part: "activity", layout: "check", title: "Quick quiz", exercise: quiz }, { activityId: "a2" }),
    made("s4", { part: "wrapup", title: "Well done", notes: "Ask each child what they did on Sunday afternoon." }),
  ];
}

/** What the AI sends back for a slide: a slide with the stored id, no picture of its own, no icon unless it chose one. */
const fromAi = (id, raw) => made(id, raw);

test("the AI's slide is stored the way the tutor's edit would be: picture, activity, layout choice and icon stay", () => {
  const stored = lesson();
  const before = structuredClone(stored);
  const ai = fromAi("s2", { part: "words", layout: "vocab", title: "Words from the weekend", terms: [{ word: "went" }, { word: "saw" }, { word: "played" }, { word: "ate" }] });
  const next = proposedSlide(stored, "s2", ai, { topic: "Weekend", now: NOW });
  assert.ok(next);
  assert.equal(next.id, "s2");
  assert.equal(next.title, "Words from the weekend");
  assert.equal(next.activityId, "a2");
  assert.equal(next.image, "own-1.png");
  assert.equal(next.picture, "children in a park");
  assert.equal(next.variant, stored[1].variant, "same layout: the tutor's composition stays");
  assert.equal(next.icon, "book-open", "the AI chose no icon: the drawn one stays");
  assert.equal(next.editedAt, NOW, "accepted, it is the tutor's: a rebuild keeps it");
  assert.deepEqual(stored, before, "nothing stored is changed by a proposal");
});

test("another layout drops the old composition; a quiz keeps its id and goes one version up", () => {
  const stored = lesson();
  const relaid = proposedSlide(stored, "s2", fromAi("s2", { part: "words", layout: "concept", title: "Past forms", points: ["went", "saw", "played"] }), { topic: "Weekend", now: NOW });
  assert.equal(relaid.layout, "concept");
  assert.equal(relaid.variant, undefined);

  const harder = proposedSlide(stored, "s3", fromAi("s3", { part: "activity", layout: "check", title: "Harder quiz", exercise: harderQuiz }), { topic: "Weekend", now: NOW });
  assert.equal(harder.check.id, stored[2].check.id);
  assert.equal(harder.check.version, stored[2].check.version + 1);
  assert.equal(harder.check.mode, stored[2].check.mode);
});

test("an AI slide past the editor's own limits is not proposed", () => {
  const stored = lesson();
  const tooLong = { ...fromAi("s1", { part: "warmup", title: "Many points", layout: "concept", points: ["a"] }), points: Array.from({ length: 25 }, (_, i) => `point ${i}`) };
  assert.equal(proposedSlide(stored, "s1", tooLong, { topic: "Weekend", now: NOW }), null);
  assert.equal(proposedSlide(stored, "nope", stored[0], { topic: "Weekend", now: NOW }), null);
});

test("the notes say what changes and what to check before accepting", () => {
  const stored = lesson();
  const lost = proposedSlide(stored, "s2", fromAi("s2", { part: "words", layout: "vocab", title: "New words", terms: [{ word: "went" }, { word: "ate" }] }), { topic: "Weekend", now: NOW });
  const a = proposalNotes(stored[1], lost, "grid", true);
  assert.equal(a.kind, "teaching");
  assert.ok(a.changed.includes("Words"));
  assert.ok(a.notes.some((n) => n.severity === "check" && /saw, played/.test(n.text)), JSON.stringify(a.notes));

  const noQuiz = proposedSlide(stored, "s3", fromAi("s3", { part: "activity", layout: "concept", title: "Talk about it", points: ["What did you see?"] }), { topic: "Weekend", now: NOW });
  const b = proposalNotes(stored[2], noQuiz, "", false);
  assert.ok(b.notes.some((n) => n.severity === "problem" && /quiz is gone/.test(n.text)));
  assert.ok(b.notes.some((n) => /layout changes from Quiz to Explanation/.test(n.text)));

  const leak = proposedSlide(stored, "s4", fromAi("s4", { part: "wrapup", title: "Well done", text: "Ask each child what they did on Sunday afternoon.", notes: stored[3].notes }), { topic: "Weekend", now: NOW });
  const c = proposalNotes(stored[3], leak, "", false);
  assert.ok(c.notes.some((n) => n.severity === "problem" && /meant for you/.test(n.text)), JSON.stringify(c.notes));
});

test("a change of look only, and no change at all, are told apart from a change to what is taught", () => {
  const stored = lesson();
  const look = proposedSlide(stored, "s1", fromAi("s1", { part: "warmup", title: "Your weekend", text: "What did you do?", icon: "sun" }), { topic: "Weekend", now: NOW });
  const a = proposalNotes(stored[0], look, "", false);
  assert.equal(a.kind, "look");
  assert.deepEqual(a.changed, ["Icon"]);
  assert.equal(look.editedAt, undefined, "a look is not the tutor's rewrite");

  const same = proposedSlide(stored, "s1", fromAi("s1", { part: "warmup", title: "Your weekend", text: "What did you do?" }), { topic: "Weekend", now: NOW });
  const b = proposalNotes(stored[0], same, "", false);
  assert.equal(b.kind, "same");
  assert.deepEqual(b.changed, []);
});

test("Accept puts the proposal in place as one undoable step, saved with the slide as it was when asked", () => {
  const stored = lesson();
  let st = startEditing(stored, T0);
  const ai = fromAi("s2", { part: "words", layout: "vocab", title: "Words from the weekend", terms: [{ word: "went" }, { word: "saw" }, { word: "played" }, { word: "ate" }] });
  const proposal = proposedSlide(stored, "s2", ai, { topic: "Weekend", now: NOW });
  const r = acceptProposal(st, "s2", proposal, slideHash(stored[1]));
  assert.ok(!("error" in r), r.error);
  st = r;
  assert.equal(st.past.length, 1);
  assert.equal(st.drafts[1].title, "Words from the weekend");

  const ops = opsFor(st);
  assert.equal(ops.length, 1);
  assert.equal(ops[0].op, "set");
  assert.equal(ops[0].was, slideHash(stored[1]));
  const out = applySlideOps(stored, OpsIn.parse(JSON.parse(JSON.stringify({ ops }))).ops, { topic: "Weekend", now: NOW, hashOf: slideHash });
  assert.ok(!("error" in out));
  assert.deepEqual(out.refused, []);
  assert.deepEqual(out.slides[1], proposal, "what is stored is what the tutor saw");
  st = takeSaved(st, st.drafts, { slides: out.slides, updatedAt: NOW, keys: out.keys, refused: out.refused });
  assert.equal(opsFor(st).length, 0);

  st = undo(st);
  assert.equal(st.drafts[1].title, "New words", "Undo takes the AI's version back");
});

test("Accept is refused when the slide changed while the AI was writing", () => {
  const stored = lesson();
  const proposal = proposedSlide(stored, "s1", fromAi("s1", { part: "warmup", title: "Tell me about Saturday" }), { topic: "Weekend", now: NOW });
  const was = slideHash(stored[0]);

  // The tutor typed in it meanwhile.
  const typed = change(startEditing(stored, T0), lesson().map((s, i) => (i === 0 ? { ...s, key: s.id, title: "My weekend" } : { ...s, key: s.id })));
  const a = acceptProposal(typed, "s1", proposal, was);
  assert.ok("error" in a && /You changed this slide/.test(a.error));

  // The app changed it meanwhile (shortened, or saved in another tab).
  const shortened = [{ ...stored[0], text: "Weekend?" }, ...stored.slice(1)];
  const b = acceptProposal(startEditing(shortened, T0), "s1", proposal, was);
  assert.ok("error" in b && /changed while the AI was writing/.test(b.error));

  // Gone from the lesson.
  const c = acceptProposal(startEditing(stored.slice(1), T0), "s1", proposal, was);
  assert.ok("error" in c);
});
