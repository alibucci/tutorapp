/**
 * F16-T04: who may see a weekly note, and the audit of it.
 *
 * Publication is visibility on the family's own page (D42): an approved,
 * non-stale note is shown behind the private link that belongs to that child -
 * never a sibling's, never another family's. The child being archived, the
 * link being regenerated or the child moving tutor closes that way in while
 * the notes and their audit lines stay. Nothing is sent anywhere: there is no
 * send/retry state and no outbound call, and the module exposes no way to add
 * one. The store writes under process.cwd()/data, so this runs in a temp folder
 * entered BEFORE the app modules are imported. Fictional records only.
 *
 * Run with: node --import ./scripts/ts-resolve.mjs --test scripts/parentAccess.test.mjs
 */
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const ROOT = mkdtempSync(path.join(tmpdir(), "aloudli-parent-access-"));
process.chdir(ROOT);

const store = await import("../src/lib/store.ts");
const { applyReportPatch, linkFingerprint, reportAccess } = await import("../src/lib/reportApproval.ts");

const NOW = "2026-12-08T09:00:00.000Z";
const LATER = "2026-12-09T09:00:00.000Z";
const WEEK_END = "2026-12-06";
const TUTOR_A = "tutor-a";
const TUTOR_B = "tutor-b";

const body = {
  trajectory: "Moved on with past tense.",
  strengths: ["Explains their reasoning."],
  wins: ["Used irregular verbs."],
  atHome: ["Ask them to explain one answer."],
  working: ["Question forms."],
};

/** The digest a note was written from, and the digest the evidence has now. */
const digest = (value) => ({ digest: value, at: NOW });

let seq = 0;
const draft = (studentId, extra = {}) => ({
  id: `r${++seq}`,
  studentId,
  weekStart: "2026-11-30",
  weekEnd: WEEK_END,
  lessonIds: [],
  body,
  generatedAt: NOW,
  model: "test-model",
  editedByTutor: false,
  ...extra,
});

const link = (key) => ({ via: "link", key });
const family = (studentId) => ({ via: "family", studentId });

const approved = (report, by = TUTOR_A, now = NOW) => {
  const result = applyReportPatch(report, { approved: true }, now, { by });
  assert.ok(result.ok, result.ok ? "" : result.error);
  return result.report;
};

function readAudit() {
  const file = path.join(ROOT, "data", "audit", "parent-reports.jsonl");
  if (!existsSync(file)) return [];
  return readFileSync(file, "utf8")
    .trim()
    .split("\n")
    .filter(Boolean)
    .map((line) => JSON.parse(line));
}

test("the child's own family link sees the approved note", async () => {
  const student = await store.createStudent("Mina", TUTOR_A);
  const report = approved(draft(student.id));

  assert.equal(reportAccess(report, student, digest("d1"), link(student.parentKey)), "visible");
  assert.equal(reportAccess(report, student, digest("d1"), family(student.id)), "visible", "the signed-in family is the same family");
});

test("an unapproved draft is not visible", async () => {
  const student = await store.createStudent("Mina", TUTOR_A);
  assert.equal(reportAccess(draft(student.id), student, digest("d1"), link(student.parentKey)), "unapproved");
});

test("an approval written from evidence that changed is stale and hidden", async () => {
  const student = await store.createStudent("Mina", TUTOR_A);
  const report = approved(draft(student.id, { evidence: digest("written-from") }));

  assert.equal(reportAccess(report, student, digest("as-it-is-now"), link(student.parentKey)), "stale");
  assert.equal(reportAccess(report, student, digest("written-from"), link(student.parentKey)), "visible");
});

test("a sibling's link reaches nothing, even for the same tutor", async () => {
  const mina = await store.createStudent("Mina", TUTOR_A);
  const zara = await store.createStudent("Zara", TUTOR_A);
  const report = approved(draft(mina.id));

  assert.equal(reportAccess(report, mina, digest("d1"), link(zara.parentKey)), "wrong-family", "the sibling's key is not this child's");
  assert.equal(reportAccess(report, zara, digest("d1"), link(zara.parentKey)), "wrong-family", "the sibling's page never gets this note");
});

test("another family is refused, keyed or signed in", async () => {
  const mina = await store.createStudent("Mina", TUTOR_A);
  const other = await store.createStudent("Nadia", TUTOR_B);
  const report = approved(draft(mina.id));

  assert.equal(reportAccess(report, mina, digest("d1"), link(other.parentKey)), "wrong-family");
  assert.equal(reportAccess(report, mina, digest("d1"), family(other.id)), "wrong-family");
  assert.equal(reportAccess(report, mina, digest("d1"), link("")), "wrong-family", "no key is not a key");
});

test("an archived child's link stops resolving and stops showing notes", async () => {
  const student = await store.createStudent("Mina", TUTOR_A);
  const report = approved(draft(student.id));
  await store.updateStudent(student.id, { archivedAt: NOW });
  const archived = await store.getStudent(student.id);

  assert.equal(store.findStudentByKey([archived], "parentKey", student.parentKey), null, "the link resolves to nobody");
  assert.equal(reportAccess(report, archived, digest("d1"), link(archived.parentKey)), "archived");
});

test("a regenerated link revokes the old one; the new one still shows the note", async () => {
  const student = await store.createStudent("Mina", TUTOR_A);
  const report = approved(draft(student.id));
  const oldKey = student.parentKey;

  await store.updateStudent(student.id, { parentKey: store.accessKey() });
  const rotated = await store.getStudent(student.id);

  assert.notEqual(rotated.parentKey, oldKey);
  assert.equal(store.findStudentByKey([rotated], "parentKey", oldKey), null, "the old link is dead");
  assert.equal(reportAccess(report, rotated, digest("d1"), link(oldKey)), "wrong-family");
  assert.equal(reportAccess(report, rotated, digest("d1"), link(rotated.parentKey)), "visible", "the family's new link still works");
});

test("the tutor relationship ending revokes the note until a tutor publishes it again", async () => {
  const student = await store.createStudent("Mina", TUTOR_A);
  const report = approved(draft(student.id));
  await store.saveReport(report);

  await store.updateStudent(student.id, { tutorId: TUTOR_B });
  assert.equal(await store.revokeStudentReports(student.id, "tutor-changed"), 1);
  const moved = await store.getStudent(student.id);
  const revoked = await store.getReport(report.id);

  assert.equal(reportAccess(revoked, moved, digest("d1"), link(moved.parentKey)), "revoked");
  assert.equal(revoked.approvedAt, report.approvedAt, "the approval is kept, not thrown away");
  assert.equal(revoked.publishedBy, TUTOR_A, "the audit can still say who published it");

  // The new tutor approves it: visibility is bound to the tutor who publishes now.
  const again = applyReportPatch(revoked, { approved: true }, LATER, { by: TUTOR_B });
  assert.ok(again.ok);
  assert.equal(again.report.revokedAt, undefined);
  assert.equal(again.report.publishedBy, TUTOR_B);
  assert.equal(again.report.publishedAt, report.publishedAt, "the first publication time is kept");
  assert.equal(reportAccess(again.report, moved, digest("d1"), link(moved.parentKey)), "visible");
});

test("publishing the same note twice keeps one moment, one visibility and one audit row", async () => {
  const student = await store.createStudent("Mina", TUTOR_A);
  const first = approved(draft(student.id));
  const second = applyReportPatch(first, { approved: true }, LATER, { by: TUTOR_A });
  assert.ok(second.ok);

  assert.equal(second.report.publishedAt, first.publishedAt);
  assert.equal(second.report.publishedBy, TUTOR_A);
  assert.equal(reportAccess(second.report, student, digest("d1"), link(student.parentKey)), "visible");

  const line = { event: "report.published", reportId: first.id, studentId: student.id, tutorId: TUTOR_A, keyId: linkFingerprint(student.parentKey) };
  await store.logReportAccess(line);
  await store.logReportAccess(line);
  assert.equal(readAudit().filter((row) => row.event === "report.published" && row.reportId === first.id).length, 1);
});

test("a refused approval leaves no publication row", async () => {
  const student = await store.createStudent("Mina", TUTOR_A);
  const refusedDraft = draft(student.id, { evidence: digest("written-from") });
  const refused = applyReportPatch(refusedDraft, { approved: true }, NOW, { by: TUTOR_A, evidence: digest("changed-since") });

  assert.equal(refused.ok, false, "a stale approval is refused");
  assert.equal(readAudit().filter((row) => row.reportId === refusedDraft.id).length, 0);
});

test("the audit keeps ids, timestamps and a one-way link fingerprint - no key, name or note words", async () => {
  const student = await store.createStudent("Mina", TUTOR_A);
  const keyId = linkFingerprint(student.parentKey);
  await store.logReportAccess({ event: "report.published", reportId: "audited", studentId: student.id, tutorId: TUTOR_A, keyId });
  await store.logReportAccess({ event: "report.viewed", reportId: "audited", studentId: student.id, via: "link", keyId });

  const rows = readAudit().filter((row) => row.reportId === "audited");
  assert.equal(rows.length, 2);
  for (const row of rows) {
    assert.ok(!Number.isNaN(Date.parse(row.at)), "every line carries a time");
    assert.equal(row.studentId, student.id);
    assert.equal(row.keyId, keyId);
  }
  assert.equal(rows.find((row) => row.event === "report.viewed").via, "link");
  assert.equal(keyId.length, 16);
  assert.notEqual(keyId, student.parentKey, "the link itself is never written");

  const raw = readFileSync(path.join(ROOT, "data", "audit", "parent-reports.jsonl"), "utf8");
  assert.ok(!raw.includes(student.parentKey), "not the key");
  assert.ok(!raw.includes("Mina"), "not the child's name");
  assert.ok(!raw.includes("Moved on with past tense"), "not a word of the note");
});

test("there is no send path: publication is visibility, not outbound delivery", async () => {
  const approval = await import("../src/lib/reportApproval.ts");
  const outbound = Object.keys(approval).filter((name) => /send|deliver|channel|email|whatsapp|push|notify|address/i.test(name));
  assert.deepEqual(outbound, [], "the parent-access module exposes no way to send anything");

  const file = fileURLToPath(new URL("../src/lib/reportApproval.ts", import.meta.url));
  const source = readFileSync(file, "utf8");
  assert.equal(/from\s+["'][^"']*(email|telegram|notices|push)/.test(source), false, "it imports no outbound channel");
});
