/**
 * The F06 pieces together (F06-T05): one lesson taken through what a tutor
 * does to it - a new look, a grammar fix, a word added, a quiz changed while
 * children have answered it, a correction after the lesson, a version put
 * back, Undo, an activity's slide taken out, and a copy to another plan -
 * written the way the routes write it (the slide workspace's operations,
 * putting a kept version back, the live answers), each step checked against
 * what the others promise.
 *
 * Fictional lesson, children and answers only. The store writes under
 * process.cwd()/data, so this runs in a temp folder. Run with `npm test`.
 */
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

process.chdir(mkdtempSync(path.join(tmpdir(), "aloudli-f06-")));

const store = await import("../src/lib/store.ts");
const plans = await import("../src/lib/plans.ts");
const { cleanSlide } = await import("../src/lib/lessonPlan.ts");
const { applySlideOps, heldAfter } = await import("../src/lib/slideSave.ts");
const { slideHash } = await import("../src/lib/slideEdit.ts");
const { keepVersion, restoredMaterials } = await import("../src/lib/slideRevisions.ts");
const { recordAnswer, liveSummary, liveWriteFor } = await import("../src/lib/live.ts");
const { teachingVersion, languageReviewCurrent } = await import("../src/lib/teachingContent.ts");
const { copiedMaterials } = await import("../src/lib/lessonCopy.ts");
const { checkLesson } = await import("../src/lib/lessonCheck.ts");

const BUILT = "2026-12-05T09:00:00.000Z";
const TOPIC = "Planning a weekend";
const ANA = "stu-ana";
const BEN = "stu-ben";
const LEARNERS = [
  { id: ANA, name: "Ana" },
  { id: BEN, name: "Ben" },
];

const act = (id, type, minutes, over = {}) => ({ id, type, title: id, minutes, objectives: ["o-1"], instructions: "Do it.", materials: [], ...over });
const blueprint = {
  version: 1,
  minutes: 30,
  madeAt: "2026-12-05T08:00:00.000Z",
  approach: "Talk first, then a quick quiz.",
  objectives: [{ id: "o-1", text: "Say what they did at the weekend", skill: "past simple" }],
  skills: [],
  prerequisites: [],
  activities: [act("a-1", "explanation", 15, { check: "One sentence each." }), act("a-2", "independent_practice", 15, { check: "The quiz." })],
};

const quiz = (answer = 0) => ({
  kind: "choose",
  title: "Weekend quiz",
  rounds: [
    { sentence: "Yesterday I ___ to the park.", options: ["went", "go", "goes"], answer, why: "Yesterday is over: went." },
    { sentence: "Last night we ___ a film.", options: ["see", "saw", "sees"], answer: 1, why: "Last night is over: saw." },
  ],
});

/** A lesson as a build leaves it: three slides, the quiz on the third. */
function built() {
  const made = (id, raw, activityId) => ({ id, ...cleanSlide(raw, { topic: TOPIC, activity: { objectives: ["o-1"], practice: "recall" } }), activityId });
  return {
    slides: [
      made("s1", { part: "warmup", title: "Your weekend", text: "What did you did?", icon: "calendar" }, "a-1"),
      made("s2", { part: "activity", layout: "vocab", title: "Words", terms: [{ word: "park", meaning: "a green place in town" }] }, "a-1"),
      made("s3", { part: "check", layout: "check", title: "Quick quiz", exercise: quiz() }, "a-2"),
    ],
    sheets: [],
    videos: [],
    builtAt: BUILT,
    blueprintVersion: 1,
  };
}

/** The slide as the editor sends it back: everything but what the server sets. */
const editorView = (s, patch = {}) => {
  const { id: _id, editedAt: _e, activityId: _a, picture: _p, art: _r, check, ...rest } = s;
  return { ...rest, ...(check && { check: { exercise: check.exercise } }), ...patch };
};

let planId;
const CARD = "card-weekend";
const ref = () => ({ tutorId: "tutor-f06", planId, cardId: CARD });
const card = async () => (await store.getPlan(planId)).cards.find((c) => c.id === CARD);
const slide = async (id) => (await card()).materials.slides.find((s) => s.id === id);

/** What the slide workspace's save does (slides route): the operations, then what was taken out held aside. */
async function save(ops) {
  let before;
  const done = await plans.updateCard(planId, CARD, (now) => {
    const at = new Date().toISOString();
    const applied = applySlideOps(now.materials.slides, ops, { topic: now.topic, now: at, hashOf: slideHash, held: now.materials.held });
    assert.ok(!("error" in applied), applied.error);
    assert.deepEqual(applied.refused, []);
    before = now.materials;
    const held = heldAfter(now.materials.held, applied.removed.map((s) => ({ why: "removed", at, slide: s })), applied.slides);
    return { materials: { ...now.materials, slides: applied.slides, held } };
  });
  await keepVersion(ref(), before, "before-edits");
  return done.card;
}
const set = async (id, patch) => {
  const s = await slide(id);
  return save([{ op: "set", id, was: slideHash(s), slide: editorView(s, patch) }]);
};

/** A child's answer during the lesson (live route): kept on the card, or refused. */
async function answer(studentId, checkVersion, reply, n) {
  let out;
  await plans.updateCard(planId, CARD, (now) => {
    out = recordAnswer(now, { id: `ans-${n}`, checkId: quizId, checkVersion, round: 0, studentId, assistance: "independent", reply }, { learners: [ANA, BEN], now: new Date().toISOString() });
    return out.ok && !out.duplicate ? { live: out.live } : null;
  });
  return out;
}

/** The quizzes the live route reads a correction against: kept versions and slides taken out. */
async function earlier() {
  const c = await card();
  const kept = await store.getCardRevisions(planId, CARD);
  return [...(kept?.revisions ?? []).flatMap((r) => r.slides), ...(c.materials.held ?? []).filter((h) => h.why === "removed").map((h) => h.slide)].flatMap((s) =>
    s.check ? [s.check] : [],
  );
}

let quizId;
let review;

test("set up: a built lesson and its language check", async () => {
  const plan = await store.createPlan({ tutorId: "tutor-f06", studentId: ANA, durationMinutes: 30 });
  planId = plan.id;
  const materials = built();
  quizId = materials.slides[2].check.id;
  assert.equal(materials.slides[2].check.version, 1);
  await store.updatePlan(planId, (p) => ({
    cards: [...p.cards, { id: CARD, topic: TOPIC, goal: "Talk about the weekend", words: ["went"], audience: { ages: [10] }, updatedAt: BUILT, blueprint, materials }],
  }));
  await keepVersion(ref(), materials, "built");
  review = { at: BUILT, blueprintVersion: 1, builtAt: BUILT, read: teachingVersion(materials), ok: true, items: [] };
  assert.equal(languageReviewCurrent(review, await card()), true);
});

test("a new icon is cosmetic: the slide stays the build's and the language check still holds", async () => {
  const c = await set("s1", { icon: "users" });
  const s1 = c.materials.slides[0];
  assert.equal(s1.icon, "users");
  assert.equal(s1.editedAt, undefined, "a look is not the tutor's change");
  assert.equal(teachingVersion(c.materials), review.read);
  assert.equal(languageReviewCurrent(review, c), true);
});

test("a grammar fix in the words is substantive: the tutor's slide, the language check out of date", async () => {
  const c = await set("s1", { text: "What did you do?" });
  const s1 = c.materials.slides[0];
  assert.equal(s1.text, "What did you do?");
  assert.ok(s1.editedAt, "the tutor's slide now: a rebuild keeps it");
  assert.notEqual(teachingVersion(c.materials), review.read);
  assert.equal(languageReviewCurrent(review, c), false);
  // Checked again: current until the next change to the words.
  review = { ...review, read: teachingVersion(c.materials) };
  assert.equal(languageReviewCurrent(review, c), true);
});

test("a vocabulary slide added after the words is the tutor's and changes what is taught", async () => {
  const c = await save([{ op: "add", key: "k-new", after: "s2", slide: { part: "activity", layout: "vocab", title: "More words", terms: [{ word: "cinema", meaning: "where films are shown" }] } }]);
  assert.deepEqual(
    c.materials.slides.map((s) => s.title),
    ["Your weekend", "Words", "More words", "Quick quiz"],
  );
  assert.ok(c.materials.slides[2].editedAt);
  assert.equal(c.materials.slides[2].terms[0].word, "cinema");
  assert.equal(languageReviewCurrent(review, c), false);
});

test("two children answer, the lesson is taught from this version, then the quiz changes", async () => {
  assert.equal((await answer(ANA, 1, 0, 1)).result.right, true);
  assert.equal((await answer(BEN, 1, 1, 2)).result.right, false);
  await keepVersion(ref(), (await card()).materials, "taught", { lessonId: "lesson-f06" });

  // The tutor changes the active quiz's answer: a new version of the task.
  const s3 = await slide("s3");
  const c = await set("s3", { check: { exercise: quiz(1) } });
  const now = c.materials.slides.find((s) => s.id === "s3").check;
  assert.equal(now.id, quizId, "the same quiz");
  assert.equal(now.version, 2, "another task, another number");
  assert.equal(s3.check.version, 1);

  // The answers stay with version 1 and say so; an answer to version 1 is refused.
  const summary = liveSummary(c, LEARNERS);
  assert.equal(summary.length, 1);
  assert.equal(summary[0].version, 1);
  assert.equal(summary[0].current, false);
  assert.equal(summary[0].title, "An activity changed or removed since");
  assert.deepEqual(
    summary[0].learners.map((l) => [l.name, l.firstGo.right]),
    [
      ["Ana", 1],
      ["Ben", 0],
    ],
  );
  const late = await answer(BEN, 1, 0, 3);
  assert.equal(late.ok, false);
  assert.equal(late.status, 409);
  // Version 2 takes answers of its own.
  assert.equal((await answer(BEN, 2, 1, 4)).result.right, true);
});

test("a correction after the lesson is written with the task each child answered", async () => {
  const c = await card();
  const kept = await earlier();
  // Ben's latest is version 2: the quiz as it is now.
  const ben = liveWriteFor(planId, c, quizId, BEN, kept);
  assert.equal(ben.ref.version, 2);
  // Ana answered only version 1: written from the kept version, not the new task.
  const ana = liveWriteFor(planId, c, quizId, ANA, kept);
  assert.equal(ana.ref.version, 1);
  assert.equal(ana.exerciseKind, "choose");
  assert.equal(ana.result.right, 1);
  // Without the kept versions it is not guessed.
  assert.equal(liveWriteFor(planId, c, quizId, ANA), null);
});

test("putting the taught version back keeps the quiz's number, and the next change gets a new one", async () => {
  const kept = await store.getCardRevisions(planId, CARD);
  const taught = kept.revisions.find((r) => r.taughtAt);
  assert.ok(taught, "the taught version is kept for good");
  const done = await plans.updateCard(planId, CARD, (now) => ({ materials: restoredMaterials(now.materials, taught, new Date().toISOString()) }), {
    knownChecks: taught.slides.flatMap((s) => (s.check ? [s.check] : [])),
  });
  const back = done.card.materials.slides.find((s) => s.id === "s3").check;
  assert.equal(back.version, 1, "answers given to version 1 point at it again");
  const v1 = liveSummary(done.card, LEARNERS).find((x) => x.version === 1);
  assert.equal(v1.current, true);
  assert.equal(v1.title, "Weekend quiz");

  // Edited again from version 1: 2 already means another task, so 3.
  const c = await set("s3", { check: { exercise: quiz(2) } });
  assert.equal(c.materials.slides.find((s) => s.id === "s3").check.version, 3);
  assert.equal(c.checkHigh[quizId], 3);
});

test("Undo of a deleted quiz slide brings it back with its own number", async () => {
  const s3 = await slide("s3");
  const gone = await save([{ op: "delete", id: "s3", was: slideHash(s3) }]);
  assert.equal(
    gone.materials.slides.some((s) => s.id === "s3"),
    false,
  );
  assert.equal(gone.materials.held[0].slide.id, "s3");
  const last = gone.materials.slides.at(-1).id;
  const back = await save([{ op: "add", key: "k-undo", after: last, id: "s3", slide: editorView(s3) }]);
  const again = back.materials.slides.find((s) => s.id === "s3");
  assert.equal(again.check.id, quizId);
  assert.equal(again.check.version, 3);
  assert.deepEqual(again, s3, "put back exactly as it was");
});

test("taking out the quiz activity's only slide is caught by the lesson check", async () => {
  const before = checkLesson(await card(), { minutes: 30 }).filter((i) => i.code === "activity-no-slide");
  assert.deepEqual(before, []);
  const s3 = await slide("s3");
  const c = await save([{ op: "delete", id: "s3", was: slideHash(s3) }]);
  const missing = checkLesson(c, { minutes: 30 }).filter((i) => i.code === "activity-no-slide");
  assert.equal(missing.length, 1);
  assert.match(missing[0].text, /"a-2" has no slide/);
  // Its answers stay, shown as for an activity removed since.
  assert.ok(liveSummary(c, LEARNERS).every((x) => !x.current));
});

test("a copy to another plan has new ids: the original's answers never read as the copy's", async () => {
  // Put the quiz back first, so the copy has one.
  const c0 = await card();
  const held = c0.materials.held.find((h) => h.slide.id === "s3").slide;
  const c = await save([{ op: "add", key: "k-back", after: c0.materials.slides.at(-1).id, id: "s3", slide: editorView(held) }]);
  const copy = copiedMaterials(c.materials, { otherPlan: true });
  const ids = new Set(c.materials.slides.map((s) => s.id));
  assert.ok(copy.slides.every((s) => !ids.has(s.id)));
  const q = copy.slides.find((s) => s.check).check;
  assert.notEqual(q.id, quizId);
  assert.equal(q.version, 1);
  assert.equal(copy.held, undefined);
  // Same teaching, so a language check of the original's words holds for the copy's.
  assert.equal(teachingVersion(copy), teachingVersion(c.materials));
  // The original's answers are not the copy's.
  assert.deepEqual(liveSummary({ materials: copy, live: [] }, LEARNERS), []);
  const stray = recordAnswer({ materials: copy, live: [] }, { id: "ans-x", checkId: quizId, checkVersion: 3, round: 0, studentId: ANA, assistance: "independent", reply: 0 }, { learners: [ANA], now: BUILT });
  assert.equal(stray.ok, false);
});
