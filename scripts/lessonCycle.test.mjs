/**
 * The lesson's five steps (UI/UX V2): each step's state comes from the lesson
 * record, never from the page being viewed, and only reachable steps link.
 * Fictional lessons only. Run with `npm test`.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { groupLessonCycle, lessonCycle } from "../src/lib/lessonCycle.ts";

const base = { id: "les-1", studentId: "stu-pip", debrief: [] };
const states = (stages) => stages.map((s) => s.state).join(" ");

test("before the lesson exists, Prepare is the step waiting and nothing links", () => {
  const stages = lessonCycle(null, "prepare");
  assert.equal(states(stages), "now todo todo todo todo");
  assert.ok(stages.every((s) => !s.href));
  assert.equal(stages.find((s) => s.current).id, "prepare");
});

test("a lesson made but not taught: Teach waits, Debrief and on are still ahead", () => {
  const stages = lessonCycle(base, "teach");
  assert.equal(states(stages), "done now todo todo todo");
  assert.equal(stages[1].href, undefined, "the page being viewed does not link to itself");
  assert.equal(stages[2].href, undefined, "a step ahead is not a link");
});

test("ended, debriefed, homework sent and finished: each step follows the record", () => {
  const ended = { ...base, endedAt: "2026-12-09T10:00:00.000Z" };
  assert.equal(states(lessonCycle(ended, "debrief")), "done done now todo todo");
  const debriefed = { ...ended, debrief: [{ prompt: "covered", text: "The lost kite" }] };
  assert.equal(states(lessonCycle(debriefed, "assign")), "done done done now todo");
  const sent = { ...debriefed, homework: { sentAt: "2026-12-09T11:00:00.000Z", exercises: [{ kind: "choose" }] } };
  const viewing = lessonCycle(sent, "assign");
  assert.equal(states(viewing), "done done done done now");
  assert.equal(viewing[4].href, "/student/stu-pip?tab=progress");
  assert.equal(viewing[2].href, "/lesson/les-1/debrief");
  assert.equal(viewing[1].href, undefined, "a finished lesson cannot be taught again");
  const finished = {
    ...sent,
    homework: { ...sent.homework, results: [{ index: 0, kind: "choose", right: 3, total: 3, at: "2026-12-10T09:00:00.000Z" }] },
  };
  assert.equal(states(lessonCycle(finished, "assign")), "done done done done done");
});

test("going on without a debrief counts as the debrief step done, an empty answer does not", () => {
  const skipped = { ...base, endedAt: "2026-12-09T10:00:00.000Z", debriefSkipped: { at: "2026-12-09T10:05:00.000Z" } };
  assert.equal(lessonCycle(skipped, "assign")[2].state, "done");
  const blank = { ...base, endedAt: "2026-12-09T10:00:00.000Z", debrief: [{ prompt: "covered", text: "   " }] };
  assert.equal(lessonCycle(blank, "debrief")[2].state, "now");
});

test("an older lesson with a summary but no end time still counts as taught", () => {
  const old = { ...base, summary: { headline: "Story time" } };
  assert.equal(lessonCycle(old, "assign")[1].state, "done");
});

test("a group lesson: Assign and Review wait for every child, and a split debrief no longer links", () => {
  const group = { id: "grp-1", debrief: [{ promptId: "group", text: "read together" }], endedAt: "2026-12-13T10:00:00Z" };
  // Debriefed, not split yet: no child lesson, so Assign is the step waiting.
  let stages = groupLessonCycle(group, [], "debrief");
  assert.equal(states(stages), "done done done now todo");
  assert.equal(stages.find((s) => s.id === "assign").href, "/lesson/grp-1/group");
  // Split, one child's homework sent and finished, the other's not sent.
  const done = { sentAt: "2026-12-13T11:00:00Z", exercises: [{}], results: [{ index: 0 }] };
  stages = groupLessonCycle(group, [{ homework: done }, { homework: undefined }], "assign");
  assert.equal(states(stages), "done done done now todo");
  assert.equal(stages.find((s) => s.id === "debrief").href, undefined);
  // Every child's sent: Review waits.
  stages = groupLessonCycle(group, [{ homework: { sentAt: "x", exercises: [{}] } }, { homework: { sentAt: "y", exercises: [{}] } }], "review");
  assert.equal(states(stages), "done done done done now");
});
