/**
 * Smart Review reliability (F12-T05): a build that fails or returns nothing
 * leaves the review harmless; a child who has started is never rebuilt over;
 * and one family's review never reads another family's lessons. Fictional data
 * only; the model is a stub - nothing is sent.
 *
 * Run with `npm test`.
 */
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

process.chdir(mkdtempSync(path.join(tmpdir(), "aloudli-review-rel-")));
process.env.DEEPSEEK_API_KEY = "test-only";

const sent = [];
let reply = () => ({});
globalThis.fetch = async (_url, init) => {
  const body = JSON.parse(String(init?.body ?? "{}"));
  sent.push(body);
  return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(reply(body)) } }], usage: {} }), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  });
};

const NOW = Date.now();
const ago = (h) => new Date(NOW - h * 3600_000).toISOString();
const skill = (id, topic) => ({
  id,
  topic,
  status: "improving",
  note: "",
  firstSeen: ago(40),
  lastSeen: ago(2),
  lessonIds: [],
  evidence: [{ at: ago(20), source: "lesson", lessonId: "x", status: "improving" }],
});

const store = await import("../src/lib/store.ts");
const { makeSmartReview, buildReviewGames } = await import("../src/lib/review.ts");

async function learner(name, tutorId, topic) {
  const s = await store.createStudent(name, tutorId);
  await store.updateStudent(s.id, { skills: [skill(`sk-${name}`, topic)] });
  return store.getStudent(s.id);
}

async function reviewFor(student, minutes = 10) {
  return store.createLesson({
    title: "Smart Review · test",
    kind: "practice",
    request: "Smart Review: test",
    review: { reason: "test", skillIds: student.skills.map((s) => s.id), minutes, by: "tutor" },
    studentId: student.id,
    mode: "online",
    capture: "tutor",
    language: "en",
    startedAt: ago(0),
    endedAt: ago(0),
  });
}

test("a model that answers with nothing usable leaves the review without games, and does not throw", async () => {
  const s = await learner("Nova", "tut-a", "Past simple");
  const l = await reviewFor(s);
  reply = () => ({ choose: [], build: [], catchWords: [] });
  assert.equal(await buildReviewGames(l.id, s, 10), false);
  const after = await store.getLesson(l.id);
  assert.equal((after.homework?.exercises ?? []).length, 0);
});

test("a review the child has already played is never rebuilt over", async () => {
  const s = await learner("Milo", "tut-a", "Plurals");
  const l = await reviewFor(s);
  await store.updateLesson(l.id, {
    homework: { focus: "x", exercises: [], results: [{ kind: "choose", right: 1, total: 2 }] },
  });
  const calls = sent.length;
  assert.equal(await buildReviewGames(l.id, s, 10), false);
  assert.equal(sent.length, calls, "no model call is made for a review already played");
  const after = await store.getLesson(l.id);
  assert.equal(after.homework.results.length, 1);
});

test("a review for one family never reads another family's lessons or skills", async () => {
  const mine = await learner("Ada", "tut-a", "Colours");
  const other = await learner("Bo", "tut-b", "Secret topic Zebra");
  await store.createLesson({
    title: "Zebra lesson",
    kind: "lesson",
    request: "Secret topic Zebra",
    studentId: other.id,
    mode: "online",
    capture: "tutor",
    language: "en",
    startedAt: ago(5),
    endedAt: ago(5),
    summary: {
      covered: ["Secret topic Zebra"],
      struggles: [],
      improvements: [],
      teachingSignals: [],
      whatMatters: "Zebra",
      nextLesson: [],
      generatedAt: ago(5),
      model: "stub",
    },
  });
  reply = () => ({});
  const made = await makeSmartReview(mine, { minutes: 10, by: "tutor" });
  assert.ok(!("error" in made), "the review is made from the child's own skills");
  assert.equal(made.lesson.studentId, mine.id);
  assert.doesNotMatch(made.lesson.request, /Zebra/);
  assert.doesNotMatch(JSON.stringify(sent.at(-1) ?? {}), /Zebra/);
  assert.match(made.lesson.review.reason, /Colours/);
  assert.doesNotMatch(made.lesson.review.reason, /Zebra/);
  const theirs = await store.listLessons(other.id);
  assert.ok(theirs.every((l) => l.studentId === other.id), "the other family's lessons are untouched");
  assert.ok(!theirs.some((l) => l.review), "no review was added to the other family");
});
