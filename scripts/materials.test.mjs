/**
 * A learner's materials (UI/UX V2, Student Materials): what each record
 * becomes in the list, its state, where it opens, and the filters. Fictional
 * data only. Run with `npm test`.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { filterMaterials, materialsOf, noteState, weekRange } from "../src/lib/materials.ts";

const game = { kind: "choose", title: "Past tense", topic: "Past simple: went", rounds: [{ prompt: "I ___ home.", options: ["went", "go"], answer: 0 }] };
const lesson = (id, over = {}) => ({
  id,
  title: `Lesson ${id}`,
  studentId: "stu-1",
  mode: "online",
  language: "en-US",
  createdAt: "2026-12-01T10:00:00.000Z",
  interruptions: [],
  transcript: [],
  debrief: [],
  debriefTranscript: [],
  ...over,
});
const summary = (covered) => ({
  covered,
  struggles: [],
  improvements: [],
  teachingSignals: [],
  whatMatters: "Stories in the past",
  nextLesson: [],
  generatedAt: "2026-12-01T11:00:00.000Z",
  model: "fixture",
});
const report = (id, over = {}) => ({
  id,
  studentId: "stu-1",
  weekStart: "2026-12-07",
  weekEnd: "2026-12-13",
  lessonIds: ["a"],
  body: { trajectory: "Telling stories alone now", strengths: [], wins: [], working: [], atHome: [] },
  generatedAt: "2026-12-13T09:00:00.000Z",
  model: "fixture",
  editedByTutor: false,
  ...over,
});

test("a reviewed lesson brings its lesson, its homework and its summary", () => {
  const items = materialsOf({
    lessons: [
      lesson("a", {
        endedAt: "2026-12-01T10:45:00.000Z",
        summary: summary(["Past simple: went"]),
        homework: { focus: "Your weekend", exercises: [game], sentAt: "2026-12-01T12:00:00.000Z", imageFile: "pic.png" },
      }),
    ],
    reports: [],
    studentKey: "key-1",
  });
  assert.deepEqual(items.map((i) => i.category).sort(), ["homework", "lesson", "summary"]);
  const hw = items.find((i) => i.category === "homework");
  assert.equal(hw.state.text, "Sent");
  assert.equal(hw.preview, "/s/key-1/quest/a");
  assert.equal(hw.thumb, "/api/lessons/a/homework/image?f=pic.png");
  assert.match(hw.kind, /1 game · a picture/);
  assert.equal(items.find((i) => i.category === "summary").href, "/lesson/a/review");
});

test("states come from the record: a draft waits for the tutor, a finished one is done", () => {
  const draft = materialsOf({ lessons: [lesson("d", { summary: summary([]), homework: { exercises: [game] } })], reports: [], studentKey: "k" });
  assert.deepEqual(draft.find((i) => i.category === "homework").state, { text: "Draft - check and send", tone: "warn" });
  const done = materialsOf({
    lessons: [lesson("e", { homework: { exercises: [game], sentAt: "2026-12-02T00:00:00.000Z", results: [{ index: 0, kind: "choose", right: 1, total: 1, at: "2026-12-02T01:00:00.000Z" }] } })],
    reports: [],
    studentKey: "k",
  });
  assert.equal(done.find((i) => i.category === "homework").state.text, "Done");
});

test("extra homework is homework, a Smart Review is its own kind, and neither is a lesson", () => {
  const items = materialsOf({
    lessons: [
      lesson("p", { kind: "practice", homework: { exercises: [game], sentAt: "2026-12-03T00:00:00.000Z" } }),
      lesson("r", { review: { reason: "due", skillIds: [], minutes: 10, by: "tutor" }, homework: { exercises: [game] } }),
    ],
    reports: [],
    studentKey: "k",
  });
  assert.deepEqual(items.map((i) => i.category).sort(), ["homework", "review"]);
  assert.match(items.find((i) => i.category === "homework").kind, /^extra homework/);
});

test("a weekly note keeps its own week and opens in its panel", () => {
  const [item] = materialsOf({ lessons: [], reports: [report("w1")], studentKey: "k" });
  assert.equal(item.title, "Weekly note, 7 – 13 Dec");
  assert.equal(item.href, "#report-w1");
  assert.deepEqual(item.state, { text: "Waiting for you", tone: "warn" });
  assert.equal(noteState({ approvedAt: "x" }).text, "Approved");
  assert.equal(noteState({ rejectedAt: "x", approvedAt: "x" }).text, "Turned down");
  assert.equal(weekRange("2026-11-30", "2026-12-06"), "30 Nov – 6 Dec");
});

test("nothing private goes into the list: no transcript, debrief or private note text", () => {
  const items = materialsOf({
    lessons: [lesson("s", { privateNote: "SECRET-NOTE", debrief: [{ q: "x", a: "SECRET-DEBRIEF" }], summary: summary(["Animals"]) })],
    reports: [],
    studentKey: "k",
  });
  const text = JSON.stringify(items);
  assert.doesNotMatch(text, /SECRET/);
});

test("filters: a kind, words in the title or topics, what needs the tutor, and the order", () => {
  const items = materialsOf({
    lessons: [
      lesson("a", { title: "Zoo day", createdAt: "2026-12-01T10:00:00.000Z", summary: summary(["Animals"]), homework: { exercises: [game] } }),
      lesson("b", { title: "Kite story", createdAt: "2026-12-05T10:00:00.000Z" }),
    ],
    reports: [report("w1", { approvedAt: "2026-12-13T10:00:00.000Z" })],
    studentKey: "k",
  });
  assert.equal(items[0].date >= items.at(-1).date, true, "newest first");
  assert.deepEqual(filterMaterials(items, { category: "lesson" }).map((i) => i.title), ["Kite story", "Zoo day"]);
  assert.deepEqual(filterMaterials(items, { query: "animals" }).map((i) => i.key).sort(), ["homework:a", "lesson:a", "summary:a"]);
  assert.ok(filterMaterials(items, { query: "past simple" }).every((i) => i.key.endsWith(":a")), "topics of the games are searched");
  assert.ok(filterMaterials(items, { needsYou: true }).every((i) => i.state.tone === "warn"));
  assert.equal(filterMaterials(items, { sort: "oldest" })[0].key.endsWith(":a"), true);
  assert.equal(filterMaterials(items, { sort: "name", category: "lesson" })[0].title, "Kite story");
  assert.equal(filterMaterials(items, { query: "nothing like this" }).length, 0);
});
