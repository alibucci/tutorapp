/**
 * What a lesson was actually taught from (F10-T02, taughtFrom.ts): the
 * version of the slides and the plan's points it started from, the version
 * it ended on when the tutor changed it during the lesson, answers that stay
 * with the quiz version they were given on, and an after-lesson reading that
 * goes by the plan as it was taught, never by the card as edited since. A
 * point the lesson did not reach is never counted as taught.
 *
 * Fictional lesson, children and answers only. The store writes under
 * process.cwd()/data, so this runs in a temp folder. No model is called.
 * Run with `npm test`.
 */
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

process.chdir(mkdtempSync(path.join(tmpdir(), "aloudli-taught-")));

const store = await import("../src/lib/store.ts");
const plans = await import("../src/lib/plans.ts");
const { cleanSlide } = await import("../src/lib/lessonPlan.ts");
const { applySlideOps, heldAfter } = await import("../src/lib/slideSave.ts");
const { slideHash } = await import("../src/lib/slideEdit.ts");
const { materialsHash } = await import("../src/lib/slideRevisions.ts");
const { recordAnswer, liveWriteFor } = await import("../src/lib/live.ts");
const { lessonContext, planPointRefs, plannedFor } = await import("../src/lib/lessonContext.ts");
const { versionOf, taughtFromCard, withEnd, changedDuringLesson } = await import("../src/lib/taughtFrom.ts");

const BUILT = "2026-12-05T09:00:00.000Z";
const TOPIC = "Planning a weekend";
const ANA = "stu-ana";
const CARD = "card-weekend";
const blueprint = {
  version: 1,
  minutes: 30,
  madeAt: BUILT,
  approach: "Talk first, then a quick quiz.",
  objectives: [
    { id: "o-1", text: "Say what they did at the weekend", skill: "past simple" },
    { id: "o-2", text: "Ask a friend about their weekend", skill: "questions" },
  ],
  skills: [],
  prerequisites: [],
  activities: [],
};
const quiz = (answer = 0) => ({
  kind: "choose",
  title: "Weekend quiz",
  rounds: [{ sentence: "Yesterday I ___ to the park.", options: ["went", "go", "goes"], answer, why: "Yesterday is over: went." }],
});
function built() {
  const made = (id, raw) => ({ id, ...cleanSlide(raw, { topic: TOPIC, activity: { objectives: ["o-1"], practice: "recall" } }) });
  return {
    slides: [
      made("s1", { part: "warmup", title: "Your weekend", text: "What did you do?", icon: "calendar" }),
      made("s2", { part: "check", layout: "check", title: "Quick quiz", exercise: quiz() }),
    ],
    sheets: [],
    videos: [],
    builtAt: BUILT,
    blueprintVersion: 1,
  };
}

let planId;
let quizId;
const card = async () => (await store.getPlan(planId)).cards.find((c) => c.id === CARD);
const kept = async () => (await store.getCardRevisions(planId, CARD))?.revisions ?? [];
const lessonOf = (id) => store.getLesson(id);

/** A slide changed in the workspace, the way the slides route saves it. */
async function set(id, patch) {
  await plans.updateCard(planId, CARD, (now) => {
    const at = new Date().toISOString();
    const s = now.materials.slides.find((x) => x.id === id);
    const { id: _i, editedAt: _e, activityId: _a, picture: _p, art: _r, check, ...rest } = s;
    const slide = { ...rest, ...(check && { check: { exercise: check.exercise } }), ...patch };
    const applied = applySlideOps(now.materials.slides, [{ op: "set", id, was: slideHash(s), slide }], {
      topic: now.topic,
      now: at,
      hashOf: slideHash,
      held: now.materials.held,
    });
    assert.ok(!("error" in applied), applied.error);
    const held = heldAfter(now.materials.held, applied.removed.map((x) => ({ why: "removed", at, slide: x })), applied.slides);
    return { materials: { ...now.materials, slides: applied.slides, held } };
  });
}

async function answer(version, reply, n) {
  let out;
  await plans.updateCard(planId, CARD, (now) => {
    out = recordAnswer(now, { id: `ans-${n}`, checkId: quizId, checkVersion: version, round: 0, studentId: ANA, assistance: "independent", reply }, { learners: [ANA], now: new Date().toISOString() });
    return out.ok && !out.duplicate ? { live: out.live } : null;
  });
  return out;
}

async function startLesson() {
  const lesson = await store.createLesson({ title: TOPIC, mode: "online", studentId: ANA, capture: "tutor", language: "en", planCard: { planId, cardId: CARD } });
  await plans.linkLesson({ planId, cardId: CARD }, lesson.id);
  await store.updateLesson(lesson.id, () => ({ startedAt: new Date().toISOString() }));
  return lesson.id;
}
async function endLesson(id) {
  await store.updateLesson(id, () => ({ endedAt: new Date().toISOString() }));
  await plans.recordTaughtEnd(id);
  return lessonOf(id);
}

test("set up: a built lesson on a plan", async () => {
  const plan = await store.createPlan({ tutorId: "tutor-f10", studentId: ANA, durationMinutes: 30 });
  planId = plan.id;
  const materials = built();
  quizId = materials.slides[1].check.id;
  await store.updatePlan(planId, (p) => ({
    cards: [...p.cards, { id: CARD, topic: TOPIC, goal: "Talk about the weekend", words: ["went", "park"], audience: { ages: [10] }, updatedAt: BUILT, blueprint, materials }],
  }));
});

let first;
test("the lesson names the version and the plan it started from", async () => {
  first = await startLesson();
  const c = await card();
  const { taughtFrom } = await lessonOf(first);
  assert.equal(taughtFrom.start.hash, materialsHash(c.materials));
  assert.equal(taughtFrom.start.slides, 2);
  assert.equal(taughtFrom.blueprintVersion, 1);
  assert.deepEqual(taughtFrom.points, planPointRefs(c));
  assert.deepEqual(taughtFrom.words, ["went", "park"]);
  assert.equal(taughtFrom.end, undefined);
  // The slides themselves are the kept version, pinned for this lesson.
  const v = (await kept()).find((r) => r.hash === taughtFrom.start.hash);
  assert.ok(v?.taughtAt, "kept for good");
  assert.deepEqual(v.lessonIds, [first]);
});

test("a lesson ended with the slides as they were has no second version", async () => {
  const l = await endLesson(first);
  assert.equal(l.taughtFrom.end, undefined);
  assert.equal((await kept()).filter((r) => r.taughtAt).length, 1);
});

let second;
test("a look changed during the lesson: a second version, what is taught the same", async () => {
  second = await startLesson();
  await set("s1", { icon: "users" });
  const l = await endLesson(second);
  assert.ok(l.taughtFrom.end, "the version it ended on");
  assert.notEqual(l.taughtFrom.end.hash, l.taughtFrom.start.hash);
  assert.equal(changedDuringLesson(l.taughtFrom), false, "only the look changed");
  const ended = (await kept()).find((r) => r.hash === l.taughtFrom.end.hash);
  assert.ok(ended?.taughtAt && ended.lessonIds.includes(second));
  // Ending again changes nothing.
  const again = await endLesson(second);
  assert.deepEqual(again.taughtFrom, l.taughtFrom);
});

let third;
test("the quiz changed during the lesson: the answer stays with the version it was given on", async () => {
  third = await startLesson();
  assert.equal((await answer(1, 0, 1)).result.right, true);
  await set("s2", { check: { exercise: quiz(1) } });
  const c = await card();
  assert.equal(c.materials.slides[1].check.version, 2);
  const l = await endLesson(third);
  assert.equal(changedDuringLesson(l.taughtFrom), true, "the task itself changed");
  // The lesson's two versions are both kept for good, each naming it.
  const versions = (await kept()).filter((r) => r.lessonIds?.includes(third));
  assert.deepEqual(new Set(versions.map((r) => r.hash)), new Set([l.taughtFrom.start.hash, l.taughtFrom.end.hash]));
  // The answer reads back against version 1, found in the version the lesson started on.
  const earlier = versions.flatMap((r) => r.slides).flatMap((s) => (s.check ? [s.check] : []));
  const write = liveWriteFor(planId, c, quizId, ANA, earlier);
  assert.equal(write.ref.version, 1);
  assert.equal(write.result.right, write.result.total);
});

test("after the lesson, the card edited: the lesson is read against the plan it was taught from", async () => {
  const before = await lessonOf(third);
  // The after-lesson check: one objective reached, one not, a word with no evidence.
  const [o1, o2] = before.taughtFrom.points;
  await store.updateLesson(third, () => ({
    planCheck: { done: [o1.text], partial: [], missed: [o2.text], unclear: [before.taughtFrom.points.at(-1).text], at: new Date().toISOString() },
  }));
  // Then the tutor reworks the card for next time.
  await plans.updateCard(planId, CARD, () => ({ goal: "Plan next weekend", words: ["will", "cinema"] }));

  const ctx = await lessonContext(await lessonOf(third));
  assert.deepEqual(ctx.covered, [o1.text]);
  assert.deepEqual(ctx.notReached, [o2.text], "not reached is never taught");
  assert.ok(!ctx.covered.includes(o2.text));
  assert.deepEqual(ctx.words, ["went", "park"], "the words of the lesson as taught, not next week's");
  assert.equal(ctx.goal, "Talk about the weekend");
  for (const p of [...ctx.covered, ...ctx.partly, ...ctx.notReached, ...ctx.unsure]) {
    assert.ok(!/will|cinema/.test(p), "nothing from the edit since");
  }
});

test("a lesson from before keeps reading the card as it is", async () => {
  const c = await card();
  const planned = plannedFor({}, c, () => planPointRefs(c));
  assert.deepEqual(planned.words, ["will", "cinema"]);
  assert.deepEqual(planned.points, planPointRefs(c));
});

test("a card with no slides: the lesson says it was taught without the app's slides", async () => {
  await plans.updateCard(planId, CARD, (now) => ({ materials: { ...now.materials, slides: [] } }));
  const id = await startLesson();
  const l = await endLesson(id);
  assert.ok(l.taughtFrom.points.length, "the plan is still known");
  assert.equal(l.taughtFrom.start, undefined, "no version: nothing to say what was shown");
  assert.equal(l.taughtFrom.end, undefined);
});

test("withEnd: changed, changed again, then put back as it was", () => {
  const a = built();
  const from = taughtFromCard({ words: [], goal: "", materials: a }, [], BUILT);
  assert.equal(withEnd(from, a, BUILT), null);
  const b = { ...a, slides: [{ ...a.slides[0], text: "What did you see?" }, a.slides[1]] };
  const one = withEnd(from, b, BUILT);
  assert.equal(one.end.hash, versionOf(b, BUILT).hash);
  assert.equal(changedDuringLesson(one), true);
  assert.equal(withEnd(one, b, BUILT), null, "already says so");
  const back = withEnd(one, a, BUILT);
  assert.equal(back.end, undefined, "ended on the version it started from");
  assert.equal(withEnd(from, undefined, BUILT), null);
});
