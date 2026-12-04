/**
 * Kept versions of a lesson's slides (F06-T04, slideRevisions.ts): the same
 * lesson is kept once, ten unpinned versions at most, the version a lesson
 * was taught from is kept for good, manual edits keep one version per pause,
 * the pictures a kept version shows are not deleted, and permanent deletion
 * takes the versions (or the deleted lesson's id) with it.
 *
 * Fictional lessons only. The store writes under process.cwd()/data, so this
 * runs in a temp folder. Run with `npm test`.
 */
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

const ROOT = mkdtempSync(path.join(tmpdir(), "aloudli-revisions-"));
process.chdir(ROOT);

const rev = await import("../src/lib/slideRevisions.ts");
const store = await import("../src/lib/store.ts");
const { dropUnused } = await import("../src/lib/planImages.ts");

const NOW = "2026-12-05T10:00:00.000Z";
const later = (min) => new Date(Date.parse(NOW) + min * 60_000).toISOString();

/** A fictional lesson's materials; `n` changes the first slide's words. */
function lesson(n = 0, extra = {}) {
  return {
    slides: [
      { id: "s1", part: "warmup", title: "Your weekend", text: `What did you do? (${n})`, image: "plan1-a.png" },
      { id: "s2", part: "activity", title: "Past tense", points: ["went", "saw", "ate"] },
    ],
    sheets: [],
    videos: [],
    builtAt: NOW,
    ...extra,
  };
}

test("the same lesson is kept once; a changed one goes first", () => {
  let list = [];
  list = rev.withRevision(list, lesson(1), "built", { now: NOW }).revisions;
  const again = rev.withRevision(list, lesson(1), "before-edits", { now: later(1) });
  assert.equal(again.changed, false);
  assert.equal(again.revisions.length, 1);
  list = rev.withRevision(list, lesson(2), "before-ai", { now: later(2) }).revisions;
  assert.deepEqual(
    list.map((r) => r.why),
    ["before-ai", "built"],
  );
  assert.equal(list[0].slides[0].text, "What did you do? (2)");
});

test("what is held aside and the children's answers are not part of a version", () => {
  const plain = rev.materialsHash(lesson(1));
  const withHeld = lesson(1, { held: [{ why: "removed", at: NOW, slide: { id: "x", part: "activity", title: "Gone" } }] });
  assert.equal(rev.materialsHash(withHeld), plain);
  const kept = rev.withRevision([], withHeld, "built", { now: NOW }).revisions[0];
  assert.equal("held" in kept, false);
  assert.deepEqual(Object.keys(kept).sort(), ["at", "builtAt", "hash", "id", "sheets", "slides", "videos", "why"]);
});

test("at most ten unpinned versions; the oldest go and are reported", () => {
  let list = [];
  let dropped = [];
  for (let n = 0; n < 12; n++) {
    const next = rev.withRevision(list, lesson(n), "before-edits", { now: later(n * 20), id: `r${n}` });
    list = next.revisions;
    dropped = dropped.concat(next.dropped);
  }
  assert.equal(list.length, rev.REVISIONS_KEPT);
  assert.equal(list[0].id, "r11");
  assert.deepEqual(
    dropped.map((r) => r.id),
    ["r0", "r1"],
  );
});

test("the version a lesson was taught from is pinned, named and never pushed out", () => {
  let list = rev.withRevision([], lesson(0), "built", { now: NOW, id: "built" }).revisions;
  // Taught as built: the built version is pinned, not copied.
  list = rev.withRevision(list, lesson(0), "taught", { now: later(5), lessonId: "lesson-1" }).revisions;
  assert.equal(list.length, 1);
  assert.equal(list[0].taughtAt, later(5));
  assert.deepEqual(list[0].lessonIds, ["lesson-1"]);
  // Taught again from the same slides: one more lesson named, nothing new.
  list = rev.withRevision(list, lesson(0), "taught", { now: later(6), lessonId: "lesson-2" }).revisions;
  assert.deepEqual(list[0].lessonIds, ["lesson-1", "lesson-2"]);
  const same = rev.withRevision(list, lesson(0), "taught", { now: later(7), lessonId: "lesson-2" });
  assert.equal(same.changed, false);
  // Twelve edits later the taught version is still there, outside the ten.
  for (let n = 1; n <= 12; n++) list = rev.withRevision(list, lesson(n), "before-edits", { now: later(10 + n * 20) }).revisions;
  assert.equal(list.length, rev.REVISIONS_KEPT + 1);
  assert.equal(list.at(-1).id, "built");
  assert.ok(rev.isPinned(list.at(-1)));
});

test("a lesson deleted for good leaves the version, which stays pinned", () => {
  let list = rev.withRevision([], lesson(0), "taught", { now: NOW, lessonId: "lesson-1" }).revisions;
  assert.equal(rev.withoutLessons(list, new Set(["other"])), null);
  list = rev.withoutLessons(list, new Set(["lesson-1"]));
  assert.equal(list[0].lessonIds, undefined);
  assert.ok(rev.isPinned(list[0]));
});

test("an edit after a pause keeps the lesson it starts from; editing on does not", () => {
  assert.equal(rev.editStartsAfterPause(undefined, NOW), true);
  assert.equal(rev.editStartsAfterPause(NOW, later(3)), false);
  assert.equal(rev.editStartsAfterPause(NOW, later(10)), true);
});

test("a batch that brings in a slide the AI proposed accepts a proposal", () => {
  const held = [
    { why: "proposed", at: NOW, slide: { id: "ai-1", part: "activity", title: "New" } },
    { why: "removed", at: NOW, slide: { id: "old-1", part: "activity", title: "Old" } },
  ];
  const add = (id) => ({ op: "add", key: id, after: null, id, slide: { part: "activity", title: "x" } });
  assert.equal(rev.acceptsProposal([add("ai-1")], held), true);
  assert.equal(rev.acceptsProposal([add("old-1")], held), false);
  assert.equal(rev.acceptsProposal([{ op: "delete", id: "s1" }], held), false);
});

test("keepVersion writes one file per lesson; keepBeforeEdits keeps one version per pause", async () => {
  const ref = { tutorId: "tutor-rev", planId: "plan-a", cardId: "card-a" };
  await rev.keepVersion(ref, lesson(0), "built");
  await rev.keepBeforeEdits(ref, lesson(1));
  await rev.keepBeforeEdits(ref, lesson(2)); // straight after: editing on
  const kept = await store.getCardRevisions("plan-a", "card-a");
  assert.ok(existsSync(path.join(ROOT, "data", "plan-revisions", "plan-a", "card-a.json")));
  assert.deepEqual(
    kept.revisions.map((r) => r.why),
    ["before-edits", "built"],
  );
  assert.ok(kept.lastEditAt);
  // No slides: nothing kept, nothing written.
  await rev.keepVersion({ ...ref, cardId: "card-empty" }, { slides: [], sheets: [], videos: [], builtAt: NOW }, "built");
  assert.equal(await store.getCardRevisions("plan-a", "card-empty"), null);
  // Ids that are not ids are never paths.
  assert.equal(await store.getCardRevisions("../plan-a", "card-a"), null);
});

test("a picture a kept version shows is not deleted with the old slides", async () => {
  const plan = await store.createPlan({ tutorId: "tutor-pics", studentId: "student-x", durationMinutes: 45 });
  const dir = path.join(ROOT, "data", "plan-images");
  mkdirSync(dir, { recursive: true });
  for (const name of ["plan1-a.png", "plan1-b.png"]) writeFileSync(path.join(dir, name), "x");
  await rev.keepVersion({ tutorId: "tutor-pics", planId: plan.id, cardId: "card-p" }, lesson(0), "before-build");
  await dropUnused("tutor-pics", {
    slides: [
      { id: "s1", part: "warmup", title: "a", image: "plan1-a.png" },
      { id: "s9", part: "warmup", title: "b", image: "plan1-b.png" },
    ],
    sheets: [],
    videos: [],
    builtAt: NOW,
  });
  assert.ok(existsSync(path.join(dir, "plan1-a.png")), "shown by a kept version");
  assert.ok(!existsSync(path.join(dir, "plan1-b.png")), "shown by nothing");
});

test("deleting a plan for good takes its kept versions; deleted lessons leave the others", async () => {
  const ref = { tutorId: "tutor-del", planId: "plan-del", cardId: "card-1" };
  await rev.keepVersion(ref, lesson(0), "taught", { lessonId: "lesson-gone" });
  await rev.keepVersion({ ...ref, planId: "plan-keep" }, lesson(0), "taught", { lessonId: "lesson-gone" });
  assert.equal(await store.removePlanRevisions("plan-del"), 1);
  assert.ok(!existsSync(path.join(ROOT, "data", "plan-revisions", "plan-del")));
  assert.equal(await rev.forgetLessons(["plan-keep"], new Set(["lesson-gone"])), 1);
  const left = await store.getCardRevisions("plan-keep", "card-1");
  assert.equal(left.revisions[0].lessonIds, undefined);
  assert.ok(left.revisions[0].taughtAt);
});

test("the Versions panel gets when, why, the slide ids and titles, and which one is the lesson now", () => {
  const list = rev.withRevision(rev.withRevision([], lesson(0), "built", { now: NOW, id: "v0" }).revisions, lesson(1), "before-edits", {
    now: later(30),
    id: "v1",
  }).revisions;
  const shown = rev.summaries(list, lesson(1));
  assert.deepEqual(
    shown.map((v) => [v.id, v.why, v.current]),
    [
      ["v1", "before-edits", true],
      ["v0", "built", false],
    ],
  );
  assert.deepEqual(shown[0].slideIds, ["s1", "s2"]);
  assert.deepEqual(shown[0].titles, ["Your weekend", "Past tense"]);
  assert.equal("slides" in shown[0] && Array.isArray(shown[0].slides), false, "no slide content in the list");
});

test("putting a version back brings its slides back exactly, quizzes and pictures included, and holds aside the rest", () => {
  const quiz = { id: "q1", version: 2, mode: "check", exercise: { kind: "choose", rounds: [] } };
  const old = lesson(0, { blueprintVersion: 3 });
  old.slides[1] = { ...old.slides[1], check: quiz };
  const v = rev.withRevision([], old, "built", { now: NOW, id: "v0" }).revisions[0];
  const now = lesson(5, { blueprintVersion: 4, wish: "shorter", held: [] });
  now.slides = [now.slides[0], { id: "s3", part: "activity", title: "Added later" }];
  const back = rev.restoredMaterials(now, v, later(60));
  assert.deepEqual(back.slides, old.slides);
  assert.equal(back.slides[1].check.id, "q1");
  assert.equal(back.slides[1].check.version, 2);
  assert.equal(back.slides[0].image, "plan1-a.png");
  assert.equal(back.blueprintVersion, 3);
  assert.equal(back.wish, "shorter", "the tutor's last wish is the lesson's, not the version's");
  assert.deepEqual(
    back.held.map((h) => [h.why, h.slide.id]),
    [["removed", "s3"]],
  );
  // A version without a blueprint number leaves none behind.
  const plain = rev.withRevision([], lesson(0), "built", { now: NOW }).revisions[0];
  assert.equal("blueprintVersion" in rev.withVersion(now, plain), false);
});
