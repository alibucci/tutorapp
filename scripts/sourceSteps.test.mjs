/**
 * Book and video steps on a long-term plan (D33) and the reading or watching
 * task a homework can carry (D34), F09-T06: stable ids whatever the order,
 * partial coverage, a lesson to plan each for, and a book or video kept as
 * details always said apart from a file the app can quote. Every book, video
 * and child here is made up. No model is called.
 *
 * The store writes under process.cwd()/data, so this runs in a temp folder.
 */
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

const ROOT = mkdtempSync(path.join(tmpdir(), "aloudli-steps-"));
process.chdir(ROOT);
process.env.LEARNING_TUTORS = "*";
process.env.LESSON_PLANS_TUTORS = "*";

const steps = await import("../src/lib/sourceSteps.ts");
const resources = await import("../src/lib/resources.ts");
const store = await import("../src/lib/store.ts");

const TUTOR = "tutor-steps";
const mine = { kind: "tutor", id: TUTOR };

test("new steps get ids; a step keeps its id and date however the list is reordered", () => {
  const first = steps.cleanSteps([
    { resourceId: "r1", part: "Chapter 1" },
    { resourceId: "r1", part: "Chapter 2", note: "Read with a parent." },
  ]);
  assert.equal(first.length, 2);
  assert.ok(first.every((s) => /^st_/.test(s.id)));
  assert.notEqual(first[0].id, first[1].id);
  const swapped = steps.cleanSteps([{ ...first[1] }, { ...first[0], coverage: "partial" }], first);
  assert.deepEqual(swapped.map((s) => s.id), [first[1].id, first[0].id]);
  assert.equal(swapped[0].createdAt, first[1].createdAt);
  assert.equal(swapped[1].coverage, "partial");
  assert.equal(swapped[0].note, "Read with a parent.");
});

test("an id the plan never had, or one used twice, is not kept: it can't be made up or copied", () => {
  const first = steps.cleanSteps([{ resourceId: "r1", part: "Chapter 1" }]);
  const made = steps.cleanSteps([{ id: "st_madeup-123456", resourceId: "r1", part: "Chapter 9" }], first);
  assert.notEqual(made[0].id, "st_madeup-123456");
  const twice = steps.cleanSteps([{ ...first[0] }, { ...first[0], part: "Chapter 1 again" }], first);
  assert.equal(twice[0].id, first[0].id);
  assert.notEqual(twice[1].id, first[0].id);
});

test("steps are checked: a part is needed, a lesson must be the plan's, coverage is one of two", () => {
  assert.equal(steps.cleanSteps([{ resourceId: "r1", part: "" }]), null);
  assert.equal(steps.cleanSteps([{ resourceId: "r1" }]), null);
  assert.equal(steps.cleanSteps([{ resourceId: "bad id", part: "p. 3" }]), null);
  assert.equal(steps.cleanSteps([{ resourceId: "r1", part: "p. 3", cardId: "card-x" }], [], ["card-a"]), null);
  assert.equal(steps.cleanSteps([{ resourceId: "r1", part: "p. 3", coverage: "half" }]), null);
  assert.equal(steps.cleanSteps("nope"), null);
  const ok = steps.cleanSteps([{ resourceId: "r1", part: "  p. 3\u0007 ", cardId: "card-a", coverage: "covered" }], [], ["card-a"]);
  assert.equal(ok[0].part, "p. 3");
  assert.equal(ok[0].cardId, "card-a");
  const many = Array.from({ length: steps.SOURCE_STEPS_MAX + 1 }, () => ({ resourceId: "r1", part: "p. 1" }));
  assert.equal(steps.cleanSteps(many), null);
  assert.deepEqual(steps.progressOf(ok), { covered: 1, partial: 0, total: 1 });
});

test("a book or video is details only; an uploaded file with text is quotable; never mixed up", () => {
  assert.equal(steps.basisOf({ sourceKind: "book", text: "none" }), "details");
  assert.equal(steps.basisOf({ sourceKind: "video", text: "none" }), "details");
  assert.equal(steps.basisOf({ text: "ok" }), "excerpt");
  assert.equal(steps.basisOf({ text: "partial" }), "excerpt");
  assert.equal(steps.basisOf({ text: "none" }), "details");
  assert.equal(steps.kindOf({ sourceKind: "video" }), "video");
  assert.equal(steps.kindOf({}), "file");
});

test("a reading task carries the tutor's words and a video's own link, never anything else", () => {
  const video = { id: "v1", revision: 1, title: "Sharing Song", sourceKind: "video", text: "none", video: { url: "https://example.com/v/1" } };
  const r = steps.readingFrom(video, { part: "00:30-02:10", note: "Sing along." }, "2026-12-07T00:00:00.000Z");
  assert.deepEqual(r, {
    resourceId: "v1",
    revision: 1,
    title: "Sharing Song",
    kind: "video",
    basis: "details",
    part: "00:30-02:10",
    note: "Sing along.",
    url: "https://example.com/v/1",
    setAt: "2026-12-07T00:00:00.000Z",
  });
  assert.equal(steps.readingLine(r), 'Watch "Sharing Song", 00:30-02:10');
  const bad = steps.readingFrom({ ...video, video: { url: "javascript:alert(1)" } }, { part: "1" });
  assert.equal(bad.url, undefined);
  const book = steps.readingFrom({ id: "b1", revision: 2, title: "The Kind Fox", sourceKind: "book", text: "none" }, { part: "Chapter 2", stepId: "st_abcdef" });
  assert.equal(book.basis, "details");
  assert.equal(book.stepId, "st_abcdef");
  assert.equal(book.url, undefined);
  assert.equal(steps.readingLine(book), 'Read "The Kind Fox", Chapter 2');
  assert.deepEqual(steps.cleanReadingInput({ part: " Chapter 3 ", note: "" }), { part: "Chapter 3" });
  assert.equal(steps.cleanReadingInput({ part: 3 }), null);
});

test("a plan's steps show what each source is, and an archived or out-of-scope one as unavailable", async () => {
  const book = await resources.addMetadataResource({
    tutorId: TUTOR,
    sourceKind: "book",
    meta: { title: "The Kind Fox", kind: "other" },
    book: { author: "Ann Example" },
    scope: mine,
    rightsConfirmed: true,
  });
  const video = await resources.addMetadataResource({
    tutorId: TUTOR,
    sourceKind: "video",
    meta: { title: "Sharing Song", kind: "other" },
    video: { url: "https://example.com/v/2" },
    scope: { kind: "student", id: "someone-else" },
    rightsConfirmed: true,
  });
  const plan = await store.createPlan({ tutorId: TUTOR, studentId: "stu-1", durationMinutes: 45 });
  const list = steps.cleanSteps([
    { resourceId: book.resource.id, part: "Chapter 1" },
    { resourceId: video.resource.id, part: "00:00-01:00" },
  ]);
  const saved = await store.updatePlan(plan.id, { sourceSteps: list });
  let views = await steps.stepViewsFor(saved);
  assert.deepEqual(views.map((v) => [v.n, v.title, v.kind, v.basis]), [
    [1, "The Kind Fox", "book", "details"],
    // Scoped to another child: not this plan's, so not shown by name.
    [2, "Unavailable resource", "file", null],
  ]);
  await resources.changeResource(TUTOR, book.resource.id, { archived: true });
  views = await steps.stepViewsFor(saved);
  assert.equal(views[0].basis, null);
  assert.equal(views[0].id, list[0].id);
});
