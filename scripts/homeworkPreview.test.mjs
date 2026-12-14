/**
 * FF-013: the tutor sees the homework as the learner does, in the review.
 * The frame shows the stored homework and says which version it is; a tutor
 * is always the preview viewer, never the child, so nothing they answer is
 * saved (the answer, score and consent routes take only the child). Fictional
 * data only. Run with `npm test`.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { previewNote, previewVersion } from "../src/lib/homeworkPreview.ts";
import { homeworkViewer } from "../src/lib/accessRules.ts";

const hw = (over = {}) => ({ focus: "Use went and saw", exercises: [{ kind: "pick", rounds: [] }], ...over });

test("the note says which version is shown", () => {
  assert.match(previewNote(hw(), "Pip"), /^Not sent yet/);
  assert.match(previewNote(hw({ takenBackAt: "2026-12-10T10:00:00.000Z" }), "Pip"), /^Taken back: not on Pip's page now/);
  assert.match(previewNote(hw({ sentAt: "2026-12-10T10:00:00.000Z", builtAt: "2026-12-10T09:59:00.000Z" }), "Pip"), /^Sent 10 Dec, exactly as Pip has it/);
  // Games rebuilt after sending (allowed until the child starts): said, not hidden.
  assert.match(
    previewNote(hw({ sentAt: "2026-12-10T10:00:00.000Z", builtAt: "2026-12-11T08:00:00.000Z" }), "Pip"),
    /rebuilt after that, and Pip gets these/,
  );
});

test("the frame reloads whenever what the learner would see changes", () => {
  const base = previewVersion(hw({ sentAt: "a" }));
  assert.equal(previewVersion(hw({ sentAt: "a" })), base, "same homework, same key");
  for (const change of [
    { sentAt: "b" },
    { focus: "Use ate" },
    { imageFile: "x.png" },
    { builtAt: "later" },
    { exercises: [] },
    { answers: { describe: "", next: "", adjectives: [] } },
    { results: [{ index: 0 }] },
  ]) {
    assert.notEqual(previewVersion(hw({ sentAt: "a", ...change })), base, JSON.stringify(change));
  }
});

test("the lesson's tutor is the preview viewer even holding the child's key", () => {
  const student = { id: "s1", tutorId: "t1", studentKey: "child-key", parentKey: "parent-key" };
  const lesson = { id: "l1", studentId: "s1", kind: "lesson", homework: hw({ sentAt: "2026-12-10T10:00:00.000Z" }) };
  const tutor = { id: "t1", role: "tutor" };
  assert.equal(homeworkViewer({ lesson, student, staff: tutor, familyId: null, key: null }), "tutor");
  assert.equal(homeworkViewer({ lesson, student, staff: tutor, familyId: null, key: "child-key" }), "tutor");
  // Another tutor is not the preview viewer of this child's homework.
  assert.equal(homeworkViewer({ lesson, student, staff: { id: "t2", role: "tutor" }, familyId: null, key: null }), null);
});

test("the routes that write the child's work take only the child", () => {
  const route = (name) => readFileSync(new URL(`../src/app/api/lessons/[id]/homework/${name}/route.ts`, import.meta.url), "utf8");
  assert.match(route("answers"), /found\.viewer !== "child"/);
  assert.match(route("results"), /found\.viewer !== "child"/);
  assert.match(route("voice"), /found\.tutor/);
  // The preview page is the tutor's own lesson only, and runs the game as a preview.
  const page = readFileSync(new URL("../src/app/(embed)/preview/homework/[lessonId]/page.tsx", import.meta.url), "utf8");
  assert.match(page, /lessonFor\(lessonId\)/);
  const quest = readFileSync(new URL("../src/components/QuestPage.tsx", import.meta.url), "utf8");
  assert.match(quest, /preview=\{found\.tutor\}/);
});
