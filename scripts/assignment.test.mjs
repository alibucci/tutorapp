/**
 * Where homework stands (F11-T04, assignment.ts): a status worked out from
 * what each lesson already saves, Character homework counted as "homework",
 * "scheduled" for Smart Review only. A reopen sets the child's earlier go
 * aside instead of deleting it. A repeated debrief sends nothing twice, and a
 * failure is recovered by the next run.
 *
 * Fictional records only. The store writes under process.cwd()/data, so the
 * pipeline part runs in a temp folder. No model is called: the games are
 * already built when the pipeline runs. Run with `npm test`.
 */
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

const ROOT = mkdtempSync(path.join(tmpdir(), "aloudli-assignment-"));
process.chdir(ROOT);

const { assignmentOf, assignmentTag, reopened, EARLIER_KEPT } = await import("../src/lib/assignment.ts");
const { homeworkDone } = await import("../src/lib/homework.ts");
const store = await import("../src/lib/store.ts");
const { runAutoHomework } = await import("../src/lib/autoHomework.ts");

const AT = "2026-12-05T10:00:00.000Z";
const LATER = "2026-12-05T11:00:00.000Z";
const game = { kind: "choose", title: "Past tense", rounds: [{ prompt: "I ___ home.", options: ["went", "go", "goes"], answer: 0 }] };
const result = (right) => ({ kind: "choose", topic: "Past tense", right, total: 1, attempts: 1, firstRight: right, firstTotal: 1 });
const lesson = (homework, extra = {}) => ({ id: "l1", studentId: "s1", homework, ...extra });
const statusOf = (homework, extra) => assignmentOf(lesson(homework, extra))?.status ?? null;

test("each state reads from the fields already saved", () => {
  assert.equal(statusOf(undefined), null, "nothing built: no assignment");
  assert.equal(statusOf({ focus: "", candidates: ["a.jpg"] }), null, "pictures still to pick: nothing given yet");
  assert.equal(statusOf({ focus: "", exercises: [game] }), "ready");
  assert.equal(statusOf({ focus: "", exercises: [game], sentAt: AT }), "assigned");
  assert.equal(statusOf({ focus: "", exercises: [game, { ...game, kind: "match" }], sentAt: AT, results: [result(1)] }), "in_progress");
  const done = { focus: "", exercises: [game], sentAt: AT, results: [result(1)] };
  assert.equal(homeworkDone(done), true);
  assert.equal(statusOf(done), "completed");
  assert.equal(statusOf({ focus: "", exercises: [game], takenBackAt: AT }), "cancelled");
  assert.equal(statusOf({ focus: "", imageFile: "p.jpg", sentAt: AT, answers: { text: "A cat." } }), "completed", "a picture answered");
});

test("a failure shows until something goes out, and nothing given out shows as failed", () => {
  const failed = { autoFailed: { at: AT, error: "The model did not answer." } };
  const a = assignmentOf(lesson(undefined, failed));
  assert.equal(a.status, "failed");
  assert.equal(a.since, AT);
  assert.equal(a.error, "The model did not answer.");
  assert.equal(statusOf({ focus: "", exercises: [game] }, failed), "failed", "built, but the send failed");
  assert.equal(statusOf({ focus: "", exercises: [game], sentAt: LATER }, failed), "assigned", "sent since: the old failure is history");
  assert.equal(assignmentOf(lesson({ focus: "", exercises: [game] })).error, undefined);
});

test("Character homework is homework; scheduled is Smart Review's only", () => {
  const character = lesson({ focus: "", exercises: [game] }, { planCard: { storyId: "kindness-01" } });
  assert.equal(assignmentOf(character).source, "homework");
  const review = (state) => ({ review: { reason: "", skillIds: [], minutes: 5, by: "schedule", ...(state && { state, stateAt: AT }) } });
  assert.equal(assignmentOf(lesson({ focus: "", exercises: [game] }, review())).source, "smart_review");
  assert.equal(statusOf({ focus: "", exercises: [game] }, review()), "ready");
  assert.equal(statusOf({ focus: "", exercises: [game] }, review("deferred")), "scheduled");
  assert.equal(statusOf({ focus: "", exercises: [game] }, review("skipped")), "cancelled");
  assert.equal(statusOf({ focus: "", exercises: [game] }, review("archived")), "cancelled");
  assert.equal(statusOf({ focus: "", exercises: [game], sentAt: AT }, review("deferred")), "assigned", "what was given out stands");
  // Lesson homework is never scheduled, in any state.
  for (const h of [undefined, { focus: "" }, { focus: "", exercises: [game] }, { focus: "", exercises: [game], takenBackAt: AT }]) {
    assert.notEqual(statusOf(h), "scheduled");
  }
  assert.equal(statusOf({ focus: "", exercises: [game] }, { kind: "group" }), null, "a group's homework goes out per child");
});

test("a reopen sets the earlier go aside and keeps the voice scores", () => {
  const voice = { "repeat.0": { score: 80 } };
  const h = { focus: "Past tense", exercises: [game], sentAt: AT, answers: { text: "A cat." }, results: [result(0)], voice };
  const back = reopened(h, LATER);
  assert.equal(back.answers, undefined);
  assert.equal(back.results, undefined);
  assert.equal(back.sentAt, AT, "still given out");
  assert.deepEqual(back.voice, voice);
  assert.deepEqual(back.earlier, [{ reopenedAt: LATER, answers: h.answers, results: h.results }]);
  assert.equal(h.results.length, 1, "the record it came from is not changed");
  const a = assignmentOf(lesson(back));
  assert.equal(a.status, "assigned");
  assert.equal(a.earlier, 1);

  // A second go, then a third: oldest first, only the newest kept.
  let next = back;
  for (let i = 0; i < EARLIER_KEPT + 2; i++) next = reopened({ ...next, results: [result(i % 2)] }, `2026-12-0${6 + (i % 3)}T00:00:00.000Z`);
  assert.equal(next.earlier.length, EARLIER_KEPT);
  assert.equal(next.earlier.at(-1).results[0].right, (EARLIER_KEPT + 1) % 2);

  // Nothing done yet: nothing to set aside.
  assert.equal(reopened({ focus: "", exercises: [game], sentAt: AT }, LATER).earlier, undefined);
});

test("a repeated debrief sends nothing twice, and the next run recovers a failure", async () => {
  const student = await store.createStudent("Mira", "tutor-assignment");
  const made = await store.createLesson({
    title: "Extra practice",
    mode: "online",
    studentId: student.id,
    capture: "tutor",
    language: "en",
    kind: "practice",
    request: "Past tense",
  });
  // The games were built; the send had failed.
  await store.updateLesson(made.id, () => ({
    homework: { focus: "Past tense", exercises: [game] },
    autoFailed: { at: AT, error: "The model did not answer." },
  }));
  assert.equal(assignmentOf(await store.getLesson(made.id)).status, "failed");

  const first = await runAutoHomework(made.id);
  assert.equal(first.ok, true);
  const sent = await store.getLesson(made.id);
  assert.equal(sent.autoFailed, undefined, "recovered");
  assert.equal(assignmentOf(sent).status, "assigned");

  // The debrief comes in again (or the tutor opens the page twice at once).
  const [again, twice] = await Promise.all([runAutoHomework(made.id), runAutoHomework(made.id)]);
  assert.equal(again.ok && twice.ok, true);
  const after = await store.getLesson(made.id);
  assert.equal(after.homework.sentAt, sent.homework.sentAt, "sent once");
  assert.deepEqual(after.homework.exercises, [game], "no second set of games");

  // Taken back by the tutor: a later run leaves it with the tutor.
  await store.updateLesson(made.id, (c) => ({ homework: { ...c.homework, sentAt: undefined, takenBackAt: LATER } }));
  await runAutoHomework(made.id);
  const kept = await store.getLesson(made.id);
  assert.equal(kept.homework.sentAt, undefined);
  assert.equal(assignmentOf(kept).status, "cancelled");
});

test("the panel's tag: each status in the tutor's words, and a run in progress wins over an old failure", () => {
  const idle = { building: false, goesItself: false, story: false };
  const tagOf = (l, now = idle) => assignmentTag(assignmentOf(l), now);
  const sent = { exercises: [game], sentAt: AT };
  assert.deepEqual(tagOf(lesson(sent)), { label: "Sent · waiting", tone: "info" });
  assert.equal(tagOf(lesson({ ...sent, exercises: [game, { ...game, kind: "match" }], results: [result(1)] })).label, "Started");
  assert.equal(tagOf(lesson({ ...sent, results: [result(1)] })).label, "Handed in");
  assert.equal(tagOf(lesson({ exercises: [game], takenBackAt: AT })).label, "Taken back");
  assert.equal(tagOf(lesson({ exercises: [game] }, { review: { state: "skipped", stateAt: AT } })).label, "Set aside");
  assert.equal(tagOf(lesson({ exercises: [game] }, { review: { state: "deferred", stateAt: AT } })).label, "Later");
  // Ready: who sends it decides the words.
  assert.equal(tagOf(lesson({ exercises: [game] }), { ...idle, story: true }).label, "Ready for your review");
  assert.equal(tagOf(lesson({ exercises: [game] }), { ...idle, goesItself: true }).label, "On its way");
  assert.equal(tagOf(lesson({ exercises: [game] })).label, "Not sent");
  // Failed: the reason travels with it; a retry running shows as preparing.
  const failed = lesson({ exercises: [game] }, { autoFailed: { at: AT, error: "Christianity access for this student is off right now." } });
  assert.deepEqual(tagOf(failed), { label: "Needs you", tone: "warn", error: "Christianity access for this student is off right now." });
  assert.equal(tagOf(failed, { ...idle, building: true }).label, "Preparing…");
  assert.equal(tagOf(lesson(undefined), { ...idle, building: true }).label, "Preparing…");
  // Something given out is never shown as being prepared.
  assert.equal(tagOf(lesson(sent), { ...idle, building: true }).label, "Sent · waiting");
  assert.equal(tagOf(lesson(undefined)).label, "Not sent");
});
