/**
 * F16-T03 slice 1: the weekly note's approval is bound to the approved text.
 * Synthetic data only.
 */
import assert from "node:assert/strict";
import { test } from "node:test";

const { applyReportPatch, approvable } = await import("../src/lib/reportApproval.ts");

const body = { trajectory: "Moved on with past tense.", strengths: [], wins: [], working: [], atHome: [] };
const report = (extra = {}) => ({
  id: "r1", studentId: "s1", weekStart: "2026-11-30", weekEnd: "2026-12-06", lessonIds: ["l1"],
  body, generatedAt: "2026-12-06T10:00:00Z", model: "m", editedByTutor: false, ...extra,
});
const NOW = "2026-12-06T12:00:00Z";

test("editing an approved note withdraws the approval", () => {
  const r = applyReportPatch(report({ approvedAt: "2026-12-06T11:00:00Z" }), { body: { ...body, trajectory: "Changed." } }, NOW);
  assert.ok(r.ok);
  assert.equal(r.report.approvedAt, undefined);
  assert.equal(r.report.editedByTutor, true);
});

test("editing and approving in one step approves the edited text", () => {
  const r = applyReportPatch(report(), { body: { ...body, trajectory: "Changed." }, approved: true }, NOW);
  assert.ok(r.ok);
  assert.equal(r.report.approvedAt, NOW);
  assert.equal(r.report.body.trajectory, "Changed.");
});

test("saving unchanged text keeps an approval and is not an edit", () => {
  const r = applyReportPatch(report({ approvedAt: "2026-12-06T11:00:00Z" }), { body: { ...body } }, NOW);
  assert.ok(r.ok);
  assert.equal(r.report.approvedAt, "2026-12-06T11:00:00Z");
  assert.equal(r.report.editedByTutor, false);
});

test("approving twice keeps the first approval time", () => {
  const r = applyReportPatch(report({ approvedAt: "2026-12-06T11:00:00Z" }), { approved: true }, NOW);
  assert.ok(r.ok);
  assert.equal(r.report.approvedAt, "2026-12-06T11:00:00Z");
});

test("a note that says nothing about the week cannot be approved", () => {
  assert.equal(approvable({ ...body, trajectory: "   " }), false);
  const r = applyReportPatch(report(), { body: { ...body, trajectory: " " }, approved: true }, NOW);
  assert.equal(r.ok, false);
});

test("withdrawing hides the note again", () => {
  const r = applyReportPatch(report({ approvedAt: "2026-12-06T11:00:00Z" }), { approved: false }, NOW);
  assert.ok(r.ok);
  assert.equal(r.report.approvedAt, undefined);
});

test("a malformed body is refused, not a crash", () => {
  for (const bad of [null, "text", { trajectory: 5 }, { ...body, wins: "x" }, { ...body, atHome: [1] }]) {
    const r = applyReportPatch(report(), { body: bad }, NOW);
    assert.equal(r.ok, false);
  }
  assert.equal(applyReportPatch(report(), { approved: "yes" }, NOW).ok, false);
});

test("the same words in another key order are not an edit", () => {
  const reordered = { atHome: [], working: [], wins: [], strengths: [], trajectory: body.trajectory };
  const r = applyReportPatch(report({ approvedAt: "2026-12-06T11:00:00Z" }), { body: reordered }, NOW);
  assert.ok(r.ok);
  assert.equal(r.report.approvedAt, "2026-12-06T11:00:00Z");
  assert.equal(r.report.editedByTutor, false);
});
