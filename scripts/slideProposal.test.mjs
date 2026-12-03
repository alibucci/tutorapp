/**
 * AI rewrites as proposals (F06-T03): the AI's slide becomes what the tutor's
 * own edit would store (slideProposal.ts proposedSlide), a proposal for one
 * slide, several or one activity's says what changes and what to check
 * (slideNotes, lessonProposal), and accepting it in the editor
 * (slideEdit.ts acceptLesson) is one undoable change saved like any other -
 * refused when a slide is no longer as it was when the AI was asked. Slides
 * taken out or proposed are held aside on the server (slideSave.ts heldAfter),
 * so one that comes back keeps what only the server sets.
 *
 * Fictional lessons only; no model is called. Run with `npm test`.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { cleanSlide } from "../src/lib/lessonPlan.ts";
import { acceptLesson, change, opsFor, slideHash, startEditing, takeSaved, undo } from "../src/lib/slideEdit.ts";
import { lessonProposal, proposedSlide, rewrittenLesson, slideNotes } from "../src/lib/slideProposal.ts";
import { OpsIn, applySlideOps, heldAfter } from "../src/lib/slideSave.ts";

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
const at = { topic: "Weekend", now: NOW };
const measured = (scope, before, after) => lessonProposal(scope, before, after, { variants: after.map((s) => s.variant ?? ""), composed: false, ms: 1200, costUsd: 0.001 });

/** The slides route, as it runs: the operations applied, what was taken out held aside. */
function save(st, stored, held, now = NOW) {
  const ops = OpsIn.parse(JSON.parse(JSON.stringify({ ops: opsFor(st) }))).ops;
  const out = applySlideOps(stored, ops, { topic: "Weekend", now, hashOf: slideHash, held });
  assert.ok(!("error" in out), out.error);
  const nextHeld = heldAfter(held, out.removed.map((slide) => ({ why: "removed", at: now, slide })), out.slides);
  return { st: takeSaved(st, st.drafts, { slides: out.slides, updatedAt: now, keys: out.keys, refused: out.refused }), stored: out.slides, held: nextHeld, ops, refused: out.refused };
}

test("the AI's slide is stored the way the tutor's edit would be: picture, activity, layout choice and icon stay", () => {
  const stored = lesson();
  const before = structuredClone(stored);
  const ai = fromAi("s2", { part: "words", layout: "vocab", title: "Words from the weekend", terms: [{ word: "went" }, { word: "saw" }, { word: "played" }, { word: "ate" }] });
  const next = proposedSlide(stored, "s2", ai, at);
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
  const relaid = proposedSlide(stored, "s2", fromAi("s2", { part: "words", layout: "concept", title: "Past forms", points: ["went", "saw", "played"] }), at);
  assert.equal(relaid.layout, "concept");
  assert.equal(relaid.variant, undefined);

  const harder = proposedSlide(stored, "s3", fromAi("s3", { part: "activity", layout: "check", title: "Harder quiz", exercise: harderQuiz }), at);
  assert.equal(harder.check.id, stored[2].check.id);
  assert.equal(harder.check.version, stored[2].check.version + 1);
  assert.equal(harder.check.mode, stored[2].check.mode);
});

test("an AI slide past the editor's own limits is not proposed", () => {
  const stored = lesson();
  const tooLong = { ...fromAi("s1", { part: "warmup", title: "Many points", layout: "concept", points: ["a"] }), points: Array.from({ length: 25 }, (_, i) => `point ${i}`) };
  assert.equal(proposedSlide(stored, "s1", tooLong, at), null);
  assert.equal(proposedSlide(stored, "nope", stored[0], at), null);
});

test("each slide's notes say what changes and what to check before accepting", () => {
  const stored = lesson();
  const noQuiz = proposedSlide(stored, "s3", fromAi("s3", { part: "activity", layout: "concept", title: "Talk about it", points: ["What did you see?"] }), at);
  const b = slideNotes(stored[2], noQuiz, "", false);
  assert.equal(b.kind, "teaching");
  assert.ok(b.changed.includes("Quiz"));
  assert.ok(b.notes.some((n) => /layout changes from Quiz to Explanation/.test(n.text)));

  const leak = proposedSlide(stored, "s4", fromAi("s4", { part: "wrapup", title: "Well done", text: "Ask each child what they did on Sunday afternoon.", notes: stored[3].notes }), at);
  const c = slideNotes(stored[3], leak, "", false);
  assert.ok(c.notes.some((n) => n.severity === "problem" && /meant for you/.test(n.text)), JSON.stringify(c.notes));

  const fresh = slideNotes(undefined, made("n1", { part: "activity", title: "New one", text: "Hello" }), "", false);
  assert.equal(fresh.kind, "teaching");
  assert.deepEqual(fresh.changed, []);
});

test("a change of look only, and no change at all, are told apart from a change to what is taught", () => {
  const stored = lesson();
  const look = proposedSlide(stored, "s1", fromAi("s1", { part: "warmup", title: "Your weekend", text: "What did you do?", icon: "sun" }), at);
  const a = slideNotes(stored[0], look, "", false);
  assert.equal(a.kind, "look");
  assert.deepEqual(a.changed, ["Icon"]);
  assert.equal(look.editedAt, undefined, "a look is not the tutor's rewrite");

  const same = proposedSlide(stored, "s1", fromAi("s1", { part: "warmup", title: "Your weekend", text: "What did you do?" }), at);
  const b = slideNotes(stored[0], same, "", false);
  assert.equal(b.kind, "same");
  assert.deepEqual(b.changed, []);
});

test("a proposal for several slides lists only what changes, and counts words and quizzes over the whole lesson", () => {
  const stored = lesson();
  const s2 = proposedSlide(stored, "s2", fromAi("s2", { part: "words", layout: "vocab", title: "New words", terms: [{ word: "went" }, { word: "ate" }] }), at);
  const s3 = proposedSlide(stored, "s3", fromAi("s3", { part: "activity", layout: "concept", title: "Talk about it", points: ["What did you see?"] }), at);
  const same = proposedSlide(stored, "s1", fromAi("s1", { part: "warmup", title: "Your weekend", text: "What did you do?" }), at);
  const after = [same, s2, s3, stored[3]];
  const p = measured("slides", stored, after);
  assert.equal(p.scope, "slides");
  assert.deepEqual(p.items.map((i) => [i.slideId, i.status]), [["s2", "changed"], ["s3", "changed"]], "an unchanged slide is not listed");
  assert.deepEqual(Object.keys(p.base).sort(), ["s2", "s3"]);
  assert.equal(p.base.s2, slideHash(stored[1]));
  assert.deepEqual(p.added, []);
  assert.ok(p.notes.some((n) => n.severity === "check" && /saw, played/.test(n.text)), JSON.stringify(p.notes));
  assert.ok(p.notes.some((n) => n.severity === "problem" && /quiz is gone: "Quick quiz"/.test(n.text)), JSON.stringify(p.notes));
  assert.equal(p.ms, 1200);

  // A word that moves to another slide of the lesson is not lost.
  const moved = { ...stored[0], terms: [{ word: "saw" }, { word: "played" }] };
  const q = measured("slides", stored, [moved, s2, stored[2], stored[3]]);
  assert.ok(!q.notes.some((n) => /no longer on any slide/.test(n.text)), JSON.stringify(q.notes));
});

test("Accept puts several slides in place as one undoable step, saved with each slide as it was when asked", () => {
  const stored = lesson();
  let st = startEditing(stored, T0);
  const s1 = proposedSlide(stored, "s1", fromAi("s1", { part: "warmup", title: "Tell me about Saturday", text: "What did you do?" }), at);
  const s2 = proposedSlide(stored, "s2", fromAi("s2", { part: "words", layout: "vocab", title: "Words from the weekend", terms: [{ word: "went" }, { word: "saw" }, { word: "played" }, { word: "ate" }] }), at);
  const p = measured("slides", stored, [s1, s2, stored[2], stored[3]]);
  const r = acceptLesson(st, p);
  assert.ok(!("error" in r), r.error);
  st = r;
  assert.equal(st.past.length, 1, "one step to undo");
  assert.deepEqual(st.drafts.map((d) => d.title), ["Tell me about Saturday", "Words from the weekend", "Quick quiz", "Well done"]);

  const saved = save(st, stored, undefined);
  assert.deepEqual(saved.ops.map((o) => [o.op, o.id, o.was]), [["set", "s1", slideHash(stored[0])], ["set", "s2", slideHash(stored[1])]]);
  assert.deepEqual(saved.refused, []);
  assert.deepEqual(saved.stored[1], s2, "what is stored is what the tutor saw");
  assert.equal(saved.stored[1].image, "own-1.png");
  assert.equal(opsFor(saved.st).length, 0);

  st = undo(saved.st);
  assert.deepEqual(st.drafts.map((d) => d.title), ["Your weekend", "New words", "Quick quiz", "Well done"], "Undo takes all of it back");
});

test("Accept is refused when a slide changed while the AI was writing", () => {
  const stored = lesson();
  const s1 = proposedSlide(stored, "s1", fromAi("s1", { part: "warmup", title: "Tell me about Saturday" }), at);
  const p = measured("slide", stored, [s1, ...stored.slice(1)]);

  // The tutor typed in it meanwhile.
  const typed = change(startEditing(stored, T0), lesson().map((s, i) => (i === 0 ? { ...s, key: s.id, title: "My weekend" } : { ...s, key: s.id })));
  const a = acceptLesson(typed, p);
  assert.ok("error" in a && /You changed a slide here/.test(a.error));

  // The app changed it meanwhile (shortened, or saved in another tab).
  const shortened = [{ ...stored[0], text: "Weekend?" }, ...stored.slice(1)];
  const b = acceptLesson(startEditing(shortened, T0), p);
  assert.ok("error" in b && /changed while the AI was writing/.test(b.error));

  // Gone from the lesson.
  const c = acceptLesson(startEditing(stored.slice(1), T0), p);
  assert.ok("error" in c);
});

test("Accept keeps a slide the tutor added while the AI was writing, after the slide it followed", () => {
  const stored = lesson();
  let st = startEditing(stored, T0);
  st = change(st, [...st.drafts.slice(0, 3), { key: "mine", part: "activity", title: "My own slide" }, st.drafts[3]]);
  const s2 = proposedSlide(stored, "s2", fromAi("s2", { part: "words", layout: "vocab", title: "Words from the weekend", terms: [{ word: "went" }] }), at);
  const r = acceptLesson(st, measured("slide", stored, [stored[0], s2, stored[2], stored[3]]));
  assert.ok(!("error" in r), r.error);
  assert.deepEqual(r.drafts.map((d) => d.title), ["Your weekend", "Words from the weekend", "Quick quiz", "My own slide", "Well done"]);
});

test("an activity's new slides come in whole: activity, quiz id and order, and Undo puts the old ones back exactly", () => {
  const stored = lesson();
  const quizId = stored[2].check.id;
  // The AI's slides for activity a2, held aside on the server when proposed.
  const n1 = made("n1", { part: "words", layout: "vocab", title: "Weekend words", terms: [{ word: "went" }, { word: "saw" }, { word: "played" }] }, { activityId: "a2" });
  const n2raw = made("n2", { part: "activity", layout: "check", title: "Weekend quiz", exercise: harderQuiz }, { activityId: "a2" });
  const n2 = { ...n2raw, check: { ...n2raw.check, id: quizId, version: stored[2].check.version + 1 } };
  let held = heldAfter(undefined, [n1, n2].map((slide) => ({ why: "proposed", at: NOW, slide })), stored);

  const p = measured("activity", stored, [stored[0], n1, n2, stored[3]]);
  assert.deepEqual(p.items.map((i) => [i.slideId, i.status]), [["n1", "new"], ["n2", "new"], ["s2", "removed"], ["s3", "removed"]]);
  assert.deepEqual(p.added, ["n1", "n2"]);
  assert.ok(!p.notes.some((n) => /quiz/.test(n.text)), "the quiz stays: same id");

  let st = acceptLesson(startEditing(stored, T0), p);
  assert.ok(!("error" in st), st.error);
  let saved = save(st, stored, held);
  assert.deepEqual(saved.ops.slice(0, 2).map((o) => o.op), ["delete", "delete"], "deletes go first, so the new quiz can take the old one's id");
  assert.ok(saved.ops.slice(0, 2).every((o) => o.was));
  assert.deepEqual(saved.refused, []);
  assert.deepEqual(saved.stored.map((s) => s.id), ["s1", "n1", "n2", "s4"]);
  assert.equal(saved.stored[1].activityId, "a2");
  assert.equal(saved.stored[2].activityId, "a2");
  assert.equal(saved.stored[2].check.id, quizId, "answers already given stay with this quiz");
  assert.equal(saved.stored[2].check.version, stored[2].check.version + 1);
  held = saved.held;
  assert.deepEqual(held.filter((h) => h.why === "removed").map((h) => h.slide.id), ["s2", "s3"]);
  assert.ok(!held.some((h) => h.slide.id === "n1"), "a slide back in the lesson is no longer held");

  // Undo: the old slides come back exactly as they were, picture included.
  st = undo(saved.st);
  saved = save(st, saved.stored, held, "2026-12-04T10:05:00.000Z");
  assert.deepEqual(saved.refused, []);
  assert.deepEqual(saved.stored, stored);
});

test("delete, then Undo: the slide comes back with its picture and activity, not only what the editor holds", () => {
  const stored = lesson();
  let st = startEditing(stored, T0);
  st = change(st, st.drafts.filter((d) => d.key !== "s2"));
  let saved = save(st, stored, undefined);
  assert.deepEqual(saved.held.map((h) => [h.why, h.slide.id]), [["removed", "s2"]]);
  saved = save(undo(saved.st), saved.stored, saved.held, "2026-12-04T10:05:00.000Z");
  assert.deepEqual(saved.stored[1], stored[1]);
  assert.equal(saved.stored[1].image, "own-1.png");
  assert.equal(saved.stored[1].activityId, "a2");
  assert.deepEqual(saved.held, []);

  // Put back changed, it is the tutor's slide now: still with its picture and activity.
  st = startEditing(stored, T0);
  st = change(st, st.drafts.filter((d) => d.key !== "s2"));
  saved = save(st, stored, undefined);
  let back = undo(saved.st);
  back = change(back, back.drafts.map((d) => (d.title === "New words" ? { ...d, title: "Old words" } : d)));
  saved = save(back, saved.stored, saved.held, "2026-12-04T10:05:00.000Z");
  assert.equal(saved.stored[1].id, "s2");
  assert.equal(saved.stored[1].title, "Old words");
  assert.equal(saved.stored[1].image, "own-1.png");
  assert.equal(saved.stored[1].activityId, "a2");
});

test("a delete of a slide that changed since the tutor saw it is refused, and the slide kept", () => {
  const stored = lesson();
  const ops = OpsIn.parse({ ops: [{ op: "delete", id: "s1", was: "stale" }] }).ops;
  const out = applySlideOps(stored, ops, { topic: "Weekend", now: NOW, hashOf: slideHash });
  assert.deepEqual(out.refused, [{ id: "s1", reason: "changed" }]);
  assert.deepEqual(out.slides, stored);
  assert.deepEqual(out.removed, []);
});

test("the held list keeps the newest first, nothing in the lesson, and a limit", () => {
  const stored = lesson();
  const one = (id, at) => ({ why: "removed", at, slide: made(id, { part: "activity", title: id }) });
  const held = heldAfter([one("x", T0), one("y", T0)], [one("x", NOW), one("s1", NOW)], stored);
  assert.deepEqual(held.map((h) => [h.slide.id, h.at]), [["x", NOW], ["y", T0]]);
  const many = heldAfter(undefined, Array.from({ length: 80 }, (_, i) => one(`h${i}`, NOW)), stored);
  assert.equal(many.length, 60);
  assert.equal(many[0].slide.id, "h0");
});

/** A whole lesson written again (scope "lesson"): s4 was changed by the tutor and is kept; the AI wrote f1, f3, f5. */
function rewrite() {
  const stored = lesson();
  stored[3] = { ...stored[3], editedAt: T0 };
  const f1 = made("f1", { part: "warmup", title: "Saturday or Sunday?", text: "Which day was best?" }, { activityId: "a1" });
  const f3raw = made("f3", { part: "activity", layout: "check", title: "Weekend quiz", exercise: harderQuiz }, { activityId: "a2" });
  const f3 = { ...f3raw, check: { ...f3raw.check, id: stored[2].check.id } };
  const f5 = made("f5", { part: "activity", title: "Act it out", text: "Show us your weekend without words." }, { activityId: "a1" });
  return { stored, written: [f1, f5, f3, stored[3]] };
}

test("a whole-lesson rewrite pairs each new slide with the one it replaces: same quiz first, then same activity", () => {
  const { stored, written } = rewrite();
  const before = structuredClone(stored);
  const { slides, added } = rewrittenLesson(stored, written, at);
  assert.deepEqual(slides.map((s) => s.id), ["s1", "f5", "s3", "s4"]);
  assert.equal(slides[0].title, "Saturday or Sunday?");
  assert.equal(slides[0].activityId, "a1");
  assert.equal(slides[2].check.id, stored[2].check.id, "the quiz keeps its id: answers stay with it");
  assert.equal(slides[2].check.version, stored[2].check.version + 1);
  assert.equal(slides[3], stored[3], "the slide the tutor changed is the same slide");
  assert.deepEqual(added.map((s) => s.id), ["f5"]);
  assert.deepEqual(stored, before, "nothing stored is changed");

  const p = lessonProposal("lesson", stored, slides, { variants: slides.map(() => ""), composed: false, ms: 30000, costUsd: 0.003 });
  assert.equal(p.scope, "lesson");
  assert.deepEqual(p.items.map((i) => [i.slideId, i.status]), [["s1", "changed"], ["f5", "new"], ["s3", "changed"], ["s2", "removed"]]);
  assert.deepEqual(p.added, ["f5"]);
  assert.ok(!("s4" in p.base), "a kept slide is not part of the change");
  assert.ok(p.notes.some((n) => /no longer on any slide: went, saw, played/.test(n.text)), JSON.stringify(p.notes));
});

test("an AI slide that cannot be used in place of its partner comes in as a new slide instead", () => {
  const { stored } = rewrite();
  const bad = { ...made("f1", { part: "warmup", title: "Many", layout: "concept", points: ["a"] }, { activityId: "a1" }), points: Array.from({ length: 25 }, (_, i) => `p${i}`) };
  const { slides, added } = rewrittenLesson(stored, [bad, stored[3]], at);
  assert.deepEqual(slides.map((s) => s.id), ["f1", "s4"]);
  assert.deepEqual(added.map((s) => s.id), ["f1"]);
});

test("a whole-lesson rewrite is accepted as one step, saved with the old quiz id, and Undo puts the lesson back exactly", () => {
  const { stored, written } = rewrite();
  const { slides, added } = rewrittenLesson(stored, written, at);
  const held = heldAfter(undefined, added.map((slide) => ({ why: "proposed", at: NOW, slide })), stored);
  const p = lessonProposal("lesson", stored, slides, { variants: slides.map(() => ""), composed: false, ms: 1, costUsd: 0 });
  const st = acceptLesson(startEditing(stored, T0), p);
  assert.ok(!("error" in st), st.error);
  assert.equal(st.past.length, 1);
  let saved = save(st, stored, held);
  assert.deepEqual(saved.refused, []);
  assert.deepEqual(saved.stored.map((s) => s.id), ["s1", "f5", "s3", "s4"]);
  assert.equal(saved.stored[1].activityId, "a1", "the new slide gets its activity from the held list");
  assert.equal(saved.stored[2].check.id, stored[2].check.id);
  assert.deepEqual(saved.stored[3], stored[3]);
  assert.equal(saved.stored[0].image, undefined);
  assert.equal(saved.stored[2].image, stored[2].image);

  saved = save(undo(saved.st), saved.stored, saved.held, "2026-12-04T10:05:00.000Z");
  assert.deepEqual(saved.refused, []);
  // Back as it was: the same slides, words and quiz; the one taken out exactly as it was.
  assert.deepEqual(saved.stored.map((s) => s.id), ["s1", "s2", "s3", "s4"]);
  assert.deepEqual(saved.stored.map((s) => s.title), stored.map((s) => s.title));
  assert.deepEqual(saved.stored[1], stored[1]);
  assert.equal(saved.stored[2].check.id, stored[2].check.id);
  assert.deepEqual(saved.stored[2].check.exercise, stored[2].check.exercise);
  assert.ok(saved.stored[2].check.version > stored[2].check.version, "answers given meanwhile stay with the version they answered");
  assert.deepEqual(saved.stored[3], stored[3]);
  assert.deepEqual(saved.held.map((h) => h.slide.id), ["f5"], "the AI's slide is held again, in case of Redo");
});
