/**
 * The child's journey through a Smart Review, and what a closed door says
 * (F15-T05, second slice). The first slice (scripts/studentJourney.test.mjs)
 * followed the post-lesson homework; this follows practice between lessons:
 * a review chosen and sent, a review set aside, what the child's page calls
 * it, and the links that must stop working. Fictional learners only, and no
 * module here reads the store - every record is spelled out.
 *
 * Run with `npm test`.
 */
import assert from "node:assert/strict";
import { test } from "node:test";

const { assignmentOf, skillsInOpenReviews } = await import("../src/lib/assignment.ts");
const { childProgress } = await import("../src/lib/childProgress.ts");
const { homeworkDone } = await import("../src/lib/homework.ts");
const { homeworkViewer, unavailableReason } = await import("../src/lib/accessRules.ts");
const { ACTIVITY_LABEL, activityKind, currentQuest, openQuests, studentWeek } = await import("../src/lib/week.ts");

const T0 = Date.UTC(2026, 11, 1, 10);
const day = (n) => new Date(T0 + n * 86_400_000).toISOString();

const game = (over = {}) => ({
  kind: "choose",
  title: "Yesterday",
  topic: "Past simple",
  rounds: [{ sentence: "I ___ home.", options: ["go", "went", "gone"], answer: 1, why: "Yesterday is over." }],
  ...over,
});
const result = (over = {}) => ({ kind: "choose", index: 0, topic: "Past simple", right: 1, total: 1, finishedAt: day(2), firstRight: 1, firstTotal: 1, attempts: 1, ...over });
const child = (id, over = {}) => ({
  id,
  tutorId: "tutor-a",
  name: `TEST ${id}`,
  createdAt: day(0),
  studentKey: `${id}-child-key`,
  parentKey: `${id}-parent-key`,
  skills: [],
  ...over,
});
const reviewLesson = (id, studentId, over = {}) => ({
  id,
  title: `Smart Review · ${id}`,
  kind: "practice",
  studentId,
  mode: "online",
  language: "en",
  capture: "tutor",
  createdAt: day(1),
  startedAt: day(1),
  endedAt: day(1),
  interruptions: [],
  transcript: [],
  review: { reason: "Past simple still needs work", skillIds: ["ps", "wo"], minutes: 10, by: "tutor" },
  homework: { focus: "", sentAt: day(1), exercises: [game()], results: [] },
  ...over,
});

test("a review reaches the child as practice between lessons, and is what to do now", () => {
  const l = reviewLesson("r1", "sam");
  assert.equal(activityKind(l), "review");
  assert.equal(ACTIVITY_LABEL.review, "Practice between lessons");
  assert.equal(assignmentOf(l)?.source, "smart_review");
  assert.equal(assignmentOf(l)?.status, "assigned");
  assert.equal(currentQuest([l])?.id, "r1", "an untouched review is the next thing to do");
  assert.equal(childProgress(l.homework).state, "new");
  assert.equal(studentWeek(child("sam"), [l], T0 + 2 * 86_400_000).current?.id, "r1");
});

test("playing part of a review saves that part, and the review stays open until all of it is done", () => {
  const l = reviewLesson("r1", "sam", {
    homework: { focus: "", sentAt: day(1), exercises: [game(), game({ kind: "build", rounds: [{ answer: ["I", "saw", "it"], why: "Who, then what." }] })], results: [result()] },
  });
  assert.deepEqual(childProgress(l.homework), { state: "started", finished: 1, total: 2 });
  assert.equal(assignmentOf(l)?.status, "in_progress");
  assert.equal(currentQuest([l])?.id, "r1", "still the thing to finish");
  const done = reviewLesson("r1", "sam", {
    homework: { ...l.homework, results: [result(), result({ kind: "build", index: 1 })] },
  });
  assert.equal(homeworkDone(done.homework), true);
  assert.equal(assignmentOf(done)?.status, "completed");
  assert.equal(childProgress(done.homework).state, "done");
  assert.equal(currentQuest([done]), null, "a finished review is nothing to do");
  // The skills it practised are free again for the next review.
  assert.deepEqual([...skillsInOpenReviews([done])], []);
});

test("a review set aside is cancelled, never jumps in front of the child, and frees its skills", () => {
  const skipped = reviewLesson("r1", "sam", {
    review: { reason: "", skillIds: ["ps", "wo"], minutes: 10, by: "tutor", state: "skipped", stateAt: day(3) },
  });
  assert.equal(assignmentOf(skipped)?.status, "cancelled");
  assert.deepEqual([...skillsInOpenReviews([skipped])], [], "skipped: its skills can be reviewed again");
  assert.equal(currentQuest([skipped]), null);
  // Still listed, but behind anything the child can actually do.
  assert.deepEqual(openQuests([skipped]).map((l) => l.id), ["r1"]);
  const open = reviewLesson("r2", "sam");
  assert.equal(currentQuest([skipped, open])?.id, "r2");
});

test("a review that is only scheduled is not pushed, and holds its skills", () => {
  const later = reviewLesson("r1", "sam", {
    review: { reason: "", skillIds: ["ps"], minutes: 10, by: "schedule", state: "deferred", stateAt: day(3) },
    homework: { focus: "", exercises: [] },
  });
  assert.equal(assignmentOf(later)?.status, "scheduled");
  assert.deepEqual([...skillsInOpenReviews([later])], ["ps"], "nothing else queues that skill meanwhile");
  assert.equal(currentQuest([later]), null);
});

test("a finished review's parent link reads it, an old key or another family's opens nothing", () => {
  const sam = child("sam");
  const done = reviewLesson("r1", "sam", { homework: { focus: "", sentAt: day(1), exercises: [game()], results: [result()] } });
  const ask = (opts) => homeworkViewer({ lesson: done, student: sam, staff: null, familyId: null, key: null, ...opts });
  assert.equal(ask({ key: sam.parentKey }), "parent");
  assert.equal(ask({ key: sam.studentKey }), "child");
  // A key from before the links were made again, or a stranger's: nothing at all.
  assert.equal(ask({ key: "sam-child-key-old" }), null);
  assert.equal(unavailableReason({ lesson: done, student: sam, familyId: "other", key: "other-parent-key" }), null);
  // A signed-in family of another child cannot open it either.
  assert.equal(ask({ familyId: "other" }), null);
});

test("a review put away says so to the child it belongs to, and nothing to anyone else", () => {
  const sam = child("sam");
  const put = reviewLesson("r1", "sam", {
    review: { reason: "", skillIds: ["ps"], minutes: 10, by: "tutor", state: "archived", stateAt: day(3) },
    homework: { focus: "", sentAt: undefined, takenBackAt: undefined, exercises: [] },
  });
  assert.equal(unavailableReason({ lesson: put, student: sam, familyId: sam.id, key: null }), "put_away");
  assert.equal(unavailableReason({ lesson: put, student: sam, familyId: null, key: "wrong-key" }), null);
});

test("last week's finished homework stays readable when a new one arrives", () => {
  const sam = child("sam");
  const old = { ...reviewLesson("r1", "sam"), homework: { focus: "", sentAt: day(1), exercises: [game()], results: [result()] } };
  const fresh = reviewLesson("r2", "sam", { createdAt: day(4), homework: { focus: "", sentAt: day(4), exercises: [game()], results: [] } });
  assert.equal(currentQuest([old, fresh])?.id, "r2");
  assert.equal(homeworkViewer({ lesson: old, student: sam, staff: null, familyId: sam.id, key: null }), "child");
  assert.equal(homeworkViewer({ lesson: old, student: sam, staff: null, familyId: null, key: sam.parentKey }), "parent");
});

test("a review the child had already handed in stays done when it is set aside afterwards", () => {
  const done = reviewLesson("r1", "sam", {
    review: { reason: "", skillIds: ["ps"], minutes: 10, by: "tutor", state: "archived", stateAt: day(3) },
    homework: { focus: "", sentAt: day(1), exercises: [game()], results: [result()] },
  });
  assert.equal(assignmentOf(done)?.status, "completed", "their work stands; the tutor's tidying does not undo it");
  assert.equal(homeworkDone(done.homework), true);
});
