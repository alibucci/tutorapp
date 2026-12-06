/** Where a child is inside one homework (F15-T02). Run with `npm test`. */
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { test } from "node:test";

registerHooks({
  resolve(specifier, context, next) {
    try {
      return next(specifier, context);
    } catch (e) {
      if (specifier.startsWith(".") && !specifier.endsWith(".ts")) return next(`${specifier}.ts`, context);
      throw e;
    }
  },
});

const { childProgress, resumeNote } = await import("../src/lib/childProgress.ts");

const sent = "2026-12-01T10:00:00.000Z";
const game = (kind) => ({ kind });
const result = (kind) => ({ kind, topic: "t", right: 1, total: 2, finishedAt: sent });

test("nothing played is new, and says nothing extra", () => {
  const p = childProgress({ focus: "", sentAt: sent, exercises: [game("a"), game("b")] });
  assert.deepEqual(p, { state: "new", finished: 0, total: 2 });
  assert.equal(resumeNote(p), null);
});

test("partway through is started, with how much is done", () => {
  const p = childProgress({ focus: "", sentAt: sent, exercises: [game("a"), game("b"), game("c")], results: [result("a")] });
  assert.deepEqual(p, { state: "started", finished: 1, total: 3 });
  assert.match(resumeNote(p), /^1 of 3 done/);
});

test("a wrong score still counts as played - it is not undone", () => {
  const p = childProgress({ focus: "", sentAt: sent, exercises: [game("a"), game("b")], results: [{ ...result("a"), right: 0 }] });
  assert.equal(p.finished, 1);
});

test("a picture counts once answered", () => {
  const h = { focus: "", sentAt: sent, imageFile: "x.png", exercises: [game("a")], results: [result("a")] };
  assert.deepEqual(childProgress(h), { state: "started", finished: 1, total: 2 });
  const done = childProgress({ ...h, answers: { describe: "d", next: "n", adjectives: ["a", "b", "c"], submittedAt: sent } });
  assert.deepEqual(done, { state: "done", finished: 2, total: 2 });
  assert.equal(resumeNote(done), null);
});

test("an unsent or empty homework is never done", () => {
  assert.equal(childProgress(undefined).state, "new");
  assert.equal(childProgress({ focus: "", exercises: [game("a")], results: [result("a")] }).state, "started");
  assert.equal(resumeNote(childProgress(undefined)), null);
});
