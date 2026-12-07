/**
 * F16-T03: a weekly note's approval is bound to the evidence it was written
 * from, its text stays traceable to what the model wrote, and a draft can be
 * rejected or written again without ever losing what was approved.
 * Synthetic data only.
 */
import assert from "node:assert/strict";
import { test } from "node:test";

const {
  applyReportPatch,
  reportEvidence,
  reportIsStale,
  reportVisibleToParent,
  validBody,
} = await import("../src/lib/reportApproval.ts");

const body = {
  trajectory: "Moved on with past tense.",
  strengths: ["Explains their reasoning."],
  wins: ["Used irregular verbs."],
  working: ["Question forms."],
  atHome: ["Ask them to explain one answer."],
};

const NOW = "2026-12-06T12:00:00Z";
const WEEK_END = "2026-12-06";

const skill = (evidence = [{ at: "2026-12-01T10:00:00Z" }]) => ({
  id: "sk1",
  topic: "Past simple",
  status: "improving",
  note: "",
  firstSeen: "2026-11-01T00:00:00Z",
  lastSeen: "2026-12-01T10:00:00Z",
  lessonIds: ["l1"],
  evidence: evidence.map((e) => ({ source: "lesson", lessonId: "l1", ...e })),
});

const summary = (extra = {}) => ({
  covered: ["past simple"],
  struggles: [],
  improvements: [],
  teachingSignals: [],
  whatMatters: "The child used the past tense without prompting.",
  nextLesson: ["question forms"],
  generatedAt: "2026-12-05T15:00:00Z",
  model: "m",
  ...extra,
});

const lesson = (extra = {}) => ({
  id: "l1",
  title: "Past tense",
  summary: summary(),
  createdAt: "2026-12-05T14:00:00Z",
  homework: {
    focus: "practise",
    sentAt: "2026-12-05T16:00:00Z",
    results: [
      { kind: "choose", topic: "past simple", right: 3, total: 5, finishedAt: "2026-12-05T17:00:00Z" },
    ],
    ...(extra.homework ?? {}),
  },
  ...extra,
});

const student = (skills = [skill()]) => ({ id: "s1", skills });

const report = (extra = {}) => ({
  id: "r1",
  studentId: "s1",
  weekStart: "2026-11-30",
  weekEnd: WEEK_END,
  lessonIds: ["l1"],
  body,
  generatedAt: "2026-12-06T10:00:00Z",
  model: "m",
  editedByTutor: false,
  original: body,
  revisions: [{ at: "2026-12-06T10:00:00Z", by: "model", kind: "generated", body }],
  ...extra,
});

const evidence = (lessons = [lesson()], skills = [skill()]) =>
  reportEvidence(lessons, student(skills), WEEK_END, NOW);

test("new evidence makes a note stale: a lesson, a corrected summary or a practice result", () => {
  const written = evidence();
  const base = report({ evidence: written });

  const newLesson = lesson({ id: "l2", createdAt: "2026-12-06T09:00:00Z" });
  assert.equal(reportIsStale(base, evidence([lesson(), newLesson])), true);

  const corrected = lesson({ summary: summary({ whatMatters: "Corrected: the child needed prompting." }) });
  assert.equal(reportIsStale(base, evidence([corrected])), true);

  const played = lesson({
    homework: {
      focus: "practise",
      sentAt: "2026-12-05T16:00:00Z",
      results: [
        { kind: "choose", topic: "past simple", right: 3, total: 5, finishedAt: "2026-12-05T17:00:00Z" },
        { kind: "choose", topic: "question forms", right: 2, total: 5, finishedAt: "2026-12-06T09:30:00Z" },
      ],
    },
  });
  assert.equal(reportIsStale(base, evidence([played])), true);

  // The same evidence gives the same digest: nothing moved, nothing stale.
  assert.equal(reportIsStale(base, evidence()), false);
});

test("the parent sees an approved note only while its evidence still matches", () => {
  const written = evidence();
  const approved = report({ evidence: written, approvedAt: "2026-12-06T11:00:00Z" });
  assert.equal(reportVisibleToParent(approved, written), true);

  const changed = evidence([lesson({ id: "l2" })]);
  assert.equal(reportVisibleToParent(approved, changed), false);
  // Not approved is never visible, however fresh the evidence.
  assert.equal(reportVisibleToParent(report({ evidence: written }), written), false);
  // A note from before fingerprints were recorded has nothing to compare: never called stale.
  assert.equal(reportIsStale(report({ approvedAt: NOW }), changed), false);
});

test("revalidating clears stale, keeps the approval, and records who and when", () => {
  const written = evidence();
  const current = evidence([lesson({ id: "l2", createdAt: "2026-12-06T09:00:00Z" })]);
  const approved = report({ evidence: written, approvedAt: "2026-12-06T11:00:00Z" });
  assert.equal(reportIsStale(approved, current), true);

  const r = applyReportPatch(approved, { revalidated: true }, NOW, { by: "tutor-1", evidence: current });
  assert.ok(r.ok);
  assert.equal(reportIsStale(r.report, current), false);
  assert.equal(r.report.approvedAt, "2026-12-06T11:00:00Z");
  assert.equal(r.report.revalidatedAt, NOW);
  assert.equal(r.report.revalidatedBy, "tutor-1");
  assert.equal(reportVisibleToParent(r.report, current), true);
});

test("revalidating without the current evidence is refused", () => {
  const r = applyReportPatch(report({ evidence: evidence() }), { revalidated: true }, NOW);
  assert.equal(r.ok, false);
});

test("an edit keeps the generated text, and says who changed what and when", () => {
  const r = applyReportPatch(report(), { body: { ...body, trajectory: "Sharper words." } }, NOW, { by: "tutor-1" });
  assert.ok(r.ok);
  assert.equal(r.report.body.trajectory, "Sharper words.");
  // The original is exactly what the model wrote.
  assert.deepEqual(r.report.original, body);
  assert.equal(r.report.revisions.length, 2);
  assert.equal(r.report.revisions[0].kind, "generated");
  const edit = r.report.revisions[1];
  assert.equal(edit.kind, "edited");
  assert.equal(edit.by, "tutor-1");
  assert.equal(edit.at, NOW);
  assert.deepEqual(edit.changed, ["trajectory"]);
  assert.equal(edit.body.trajectory, "Sharper words.");

  // A second change is another revision; the original still stands.
  const r2 = applyReportPatch(r.report, { body: { ...r.report.body, wins: [] } }, NOW, { by: "tutor-1" });
  assert.ok(r2.ok);
  assert.deepEqual(r2.report.original, body);
  assert.equal(r2.report.revisions.length, 3);
  assert.deepEqual(r2.report.revisions[2].changed, ["wins"]);
});

test("rejecting a draft keeps the reason, the text and the history", () => {
  const r = applyReportPatch(report(), { rejected: { reason: "Too vague about the week." } }, NOW, { by: "tutor-1" });
  assert.ok(r.ok);
  assert.equal(r.report.rejectionReason, "Too vague about the week.");
  assert.equal(r.report.rejectedAt, NOW);
  assert.deepEqual(r.report.body, body);
  assert.equal(r.report.approvedAt, undefined);
  assert.equal(r.report.revisions.length, 2);
  assert.equal(r.report.revisions[1].kind, "rejected");
  assert.equal(r.report.revisions[1].reason, "Too vague about the week.");
  // A rejection with no reason is not a rejection.
  assert.equal(applyReportPatch(report(), { rejected: { reason: "   " } }, NOW).ok, false);
});

test("an approved note cannot be rejected", () => {
  const approved = report({ approvedAt: "2026-12-06T11:00:00Z" });
  const r = applyReportPatch(approved, { rejected: { reason: "changed my mind" } }, NOW);
  assert.equal(r.ok, false);
  assert.equal(approved.rejectionReason, undefined);
});

test("regenerating replaces an unapproved draft and records where the text came from", () => {
  const current = evidence([lesson({ id: "l2" })]);
  const rejected = report({ evidence: evidence(), rejectedAt: NOW, rejectionReason: "too vague" });
  const fresh = { ...body, trajectory: "Fresh words from the current evidence." };
  const r = applyReportPatch(rejected, { regenerate: true }, NOW, { by: "tutor-1", evidence: current, fresh: { body: fresh, model: "m2" } });
  assert.ok(r.ok);
  assert.deepEqual(r.report.body, fresh);
  assert.deepEqual(r.report.original, body);
  assert.equal(r.report.approvedAt, undefined);
  assert.equal(r.report.generatedAt, NOW);
  assert.equal(r.report.model, "m2");
  assert.equal(r.report.rejectionReason, undefined);
  assert.equal(r.report.evidence.digest, current.digest);
  assert.equal(r.report.revisions.at(-1).kind, "regenerated");
  assert.equal(r.report.revisions.at(-1).by, "tutor-1");
});

test("regenerating never overwrites an approved version", () => {
  const approved = report({ evidence: evidence(), approvedAt: "2026-12-06T11:00:00Z" });
  const r = applyReportPatch(approved, { regenerate: true }, NOW, {
    by: "tutor-1",
    evidence: evidence([lesson({ id: "l2" })]),
    fresh: { body: { ...body, trajectory: "Different." }, model: "m2" },
  });
  assert.equal(r.ok, false);
  assert.deepEqual(approved.body, body);
  assert.equal(approved.approvedAt, "2026-12-06T11:00:00Z");
});

test("a draft written from evidence that has since moved cannot be approved blind", () => {
  const written = evidence();
  const current = evidence([lesson({ id: "l2" })]);
  const r = applyReportPatch(report({ evidence: written }), { approved: true }, NOW, { evidence: current });
  assert.equal(r.ok, false);
  // Approving with the evidence it was actually written from is fine.
  const ok = applyReportPatch(report({ evidence: written }), { approved: true }, NOW, { evidence: written });
  assert.ok(ok.ok);
  assert.equal(ok.report.approvedAt, NOW);
});

test("the before-lesson brief counts a new practice result and a corrected summary as evidence", async () => {
  const { briefFacts } = await import("../src/lib/brief.ts");
  const now = Date.parse("2026-12-06T12:00:00Z");
  const before = lesson();
  const afterSummary = lesson({ summary: summary({ generatedAt: "2026-12-06T09:00:00Z", whatMatters: "Corrected." }) });
  const afterPractice = lesson({
    homework: {
      focus: "practise",
      sentAt: "2026-12-05T16:00:00Z",
      results: [
        { kind: "choose", topic: "past simple", right: 3, total: 5, finishedAt: "2026-12-05T17:00:00Z" },
        { kind: "choose", topic: "past simple", right: 5, total: 5, finishedAt: "2026-12-06T10:00:00Z" },
      ],
    },
  });
  const facts = briefFacts({ ...student(), name: "Sam", profile: undefined, knowledge: [], mistakes: [] }, [before], now);
  assert.equal(facts.upTo, "2026-12-05T17:00:00Z");
  assert.equal(briefFacts({ ...student(), name: "Sam" }, [afterSummary], now).upTo, "2026-12-06T09:00:00Z");
  assert.equal(briefFacts({ ...student(), name: "Sam" }, [afterPractice], now).upTo, "2026-12-06T10:00:00Z");
});
