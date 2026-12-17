/**
 * CheerPlay pilot billing (E1-E5): the trial, verified manual payments,
 * pauses, referral attribution and the Day 11/14/16 notices.
 *
 * Pure rules first, then the real routes and store against a throwaway data
 * folder. The only fake is the browser's cookie jar (next/headers). Fictional
 * learners and addresses only; no mail leaves (no mail key, *.test domains).
 *
 * Run with `npm test`.
 */
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { registerHooks } from "node:module";
import { test } from "node:test";
import { randomBytes } from "node:crypto";

const ROOT = mkdtempSync(path.join(tmpdir(), "aloudli-billing-"));
process.chdir(ROOT);
const adminPw = `admin-${randomBytes(6).toString("hex")}`;
process.env.SESSION_SECRET = "x".repeat(48);
process.env.SUPERADMIN_EMAIL = "admin@example.test";
process.env.SUPERADMIN_PASSWORD = adminPw;
delete process.env.RESEND_API_KEY;
delete process.env.PILOT_BILLING;

const HEADERS = `data:text/javascript,${encodeURIComponent(`
export async function cookies() { return globalThis.__jar; }
export async function headers() { return new Headers(); }
`)}`;
registerHooks({
  resolve(specifier, context, next) {
    if (specifier === "next/headers") return { url: HEADERS, shortCircuit: true };
    return next(specifier, context);
  },
});
function jar() {
  const map = new Map();
  return { get: (n) => (map.has(n) ? { name: n, value: map.get(n) } : undefined), set: (n, v) => void map.set(n, v), delete: (n) => void map.delete(n) };
}

const billing = await import("../src/lib/billing.ts");
const copy = await import("../src/lib/billingCopy.ts");
const store = await import("../src/lib/store.ts");
const service = await import("../src/lib/billingService.ts");
const { withUsage } = await import("../src/lib/usage.ts");
const { POST: signIn } = await import("../src/app/api/auth/route.ts");
const { POST: enrolRoute } = await import("../src/app/api/admin/billing/route.ts");
const { POST: actRoute } = await import("../src/app/api/admin/billing/[studentId]/route.ts");

const DAY = 86_400_000;
const HOUR = 3_600_000;
const T0 = Date.parse("2026-12-20T02:00:00.000Z"); // 10:00 in Shanghai

let ip = 0;
const req = (url, body) =>
  new Request(`http://localhost${url}`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-forwarded-for": `10.1.0.${++ip % 250}` },
    body: JSON.stringify(body),
  });
async function call(handler, url, body, params) {
  const res = await handler(req(url, body), ...(params ? [{ params: Promise.resolve(params) }] : []));
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
}

const lesson = (over = {}) => ({
  id: "lesson-1",
  studentId: "kid-a",
  transcript: [{ text: "Hello" }],
  debrief: [],
  debriefTranscript: [],
  recordedMs: 40 * 60_000,
  summary: { covered: ["colours"] },
  ...over,
});
const fresh = (id = "kid-a") => billing.newRecord({ studentId: id, by: "admin:superadmin", now: new Date(T0).toISOString(), partner: "cheerplay", code: "CP-01" });
const withTrial = (rec = fresh()) => ({ ...rec, trial: billing.startTrial(rec, lesson(), "tutor-1", T0) });
const ok = (outcome) => {
  assert.equal(outcome.ok, true, outcome.error);
  return outcome.record;
};

// ------------------------------------------------------------------ rules

test("E1: only a genuine processed lesson starts the trial, once, for its own learner", () => {
  assert.equal(billing.trialTrigger(lesson()), "recording");
  assert.equal(billing.trialTrigger(lesson({ recordedMs: 3 * 60_000 })), null, "a short recording is an accident");
  assert.equal(billing.trialTrigger(lesson({ summary: undefined })), null, "not processed");
  assert.equal(billing.trialTrigger(lesson({ kind: "intro" })), null, "an intro note is not a lesson");
  assert.equal(billing.trialTrigger(lesson({ kind: "practice" })), null);
  assert.equal(billing.trialTrigger(lesson({ kind: "group" })), null, "the group's shared recording is not a child's lesson");
  const typed = lesson({ recordedMs: 0, transcript: [], debrief: [{ promptId: "p", text: "We practised colours and animals; she named eight." }] });
  assert.equal(billing.trialTrigger(typed), "debrief", "a typed debrief counts: no recording is ever required");
  assert.equal(billing.trialTrigger({ ...typed, debrief: [{ promptId: "p", text: "ok" }] }), null);

  const rec = fresh();
  const trial = billing.startTrial(rec, lesson(), "tutor-1", T0);
  assert.equal(trial.startedAt, new Date(T0).toISOString());
  assert.equal(Date.parse(trial.endsAt) - T0, 14 * DAY);
  assert.equal(Date.parse(trial.graceEndsAt) - Date.parse(trial.endsAt), 48 * HOUR);
  assert.equal(billing.startTrial({ ...rec, trial }, lesson({ id: "lesson-2" }), "tutor-2", T0 + DAY), null, "never restarted, not by a new tutor either");
  assert.equal(billing.startTrial(rec, lesson({ studentId: "kid-b" }), "tutor-1", T0), null, "another learner's lesson");
});

test("E2/E4: waiting, trial, Day 11, Day 14 grace, Day 16 pause", () => {
  assert.equal(billing.accessOf(fresh(), T0).state, "waiting");
  const rec = withTrial();
  assert.equal(billing.accessOf(rec, T0 + 3 * DAY).state, "trial");
  assert.equal(billing.milestoneOf(rec, T0 + 10 * DAY), null);
  assert.equal(billing.milestoneOf(rec, T0 + 11 * DAY), "day11");
  assert.equal(billing.accessOf(rec, T0 + 14 * DAY).state, "grace");
  assert.equal(billing.milestoneOf(rec, T0 + 14 * DAY), "day14");
  assert.equal(billing.accessOf(rec, T0 + 16 * DAY - 1).state, "grace");
  const paused = billing.accessOf(rec, T0 + 16 * DAY);
  assert.deepEqual([paused.state, paused.why], ["paused", "unpaid"]);
  assert.equal(billing.milestoneOf(rec, T0 + 16 * DAY), "day16");
  assert.notEqual(billing.reminderKey(rec, "day11", "tutor-email"), billing.reminderKey(rec, "day11", "parent-app"), "one per channel");
});

test("E4: the first paid month starts when payment is confirmed, never back-dated", () => {
  const rec = withTrial();
  const late = T0 + 20 * DAY; // paid after the Day 16 pause
  const paid = ok(billing.recordPayment(rec, { id: "p1", reference: "WX-1001", amount: 299, receivedOn: "2027-01-09", by: "admin:superadmin", now: late }));
  assert.equal(paid.payments[0].period.start, new Date(late).toISOString(), "starts at activation, not at the trial's end");
  assert.equal(paid.paidThrough, "2027-02-09T02:00:00.000Z", "one calendar month on the Shanghai clock");
  assert.equal(billing.accessOf(paid, late + HOUR).state, "paid", "late restoration");
  assert.equal(paid.firstPaidAt, new Date(late).toISOString());

  // Renewal before the month ends extends from the end, with no overlap.
  const renewed = ok(billing.recordPayment(paid, { id: "p2", reference: "WX-1002", amount: 299, receivedOn: "2027-02-01", by: "admin:superadmin", now: late + 20 * DAY }));
  assert.equal(renewed.payments[1].period.start, paid.paidThrough);
  assert.equal(renewed.paidThrough, "2027-03-09T02:00:00.000Z");
  assert.equal(renewed.firstPaidAt, paid.firstPaidAt);

  // Not renewed: paused once the paid month runs out.
  const lapsed = billing.accessOf(renewed, Date.parse(renewed.paidThrough) + 1);
  assert.deepEqual([lapsed.state, lapsed.why], ["paused", "lapsed"]);
});

test("E4: a duplicate payment, a bad amount and an over-refund are refused; refunds keep the history", () => {
  const rec = ok(billing.recordPayment(withTrial(), { id: "p1", reference: "WX-1", amount: 299, receivedOn: "2026-12-30", by: "a", now: T0 + 10 * DAY }));
  const dup = billing.recordPayment(rec, { id: "p2", reference: "wx-1", amount: 299, receivedOn: "2026-12-30", by: "a", now: T0 + 10 * DAY });
  assert.equal(dup.ok, false, "the same reference twice for one learner");
  assert.equal(billing.recordPayment(rec, { id: "p3", reference: "WX-2", amount: -5, receivedOn: "2026-12-30", by: "a", now: T0 }).ok, false);
  assert.equal(billing.recordPayment(rec, { id: "p3", reference: "WX-2", amount: 299.001, receivedOn: "2026-12-30", by: "a", now: T0 }).ok, false);

  const partial = ok(billing.recordRefund(rec, { id: "r1", of: "p1", reference: "RF-1", amount: 100, receivedOn: "2027-01-02", endAccess: false, by: "a", now: T0 + 12 * DAY }));
  assert.equal(billing.refundable(partial, "p1"), 199);
  assert.equal(partial.paidThrough, rec.paidThrough, "a partial refund keeps access");
  assert.equal(partial.payments.length, 2, "nothing deleted");
  assert.equal(billing.recordRefund(partial, { id: "r2", of: "p1", reference: "RF-2", amount: 200, receivedOn: "2027-01-02", endAccess: false, by: "a", now: T0 }).ok, false);

  const ended = ok(billing.recordRefund(partial, { id: "r2", of: "p1", reference: "RF-2", amount: 199, receivedOn: "2027-01-03", endAccess: true, by: "a", now: T0 + 13 * DAY }));
  assert.equal(ended.paidThrough, new Date(T0 + 13 * DAY).toISOString(), "a full refund can end access now");
  assert.equal(billing.accessOf(ended, T0 + 13 * DAY + 1).state, "trial", "the trial still runs to its own end");
});

test("E4: an operator's pause wins over everything and lifts only by hand", () => {
  const rec = ok(billing.recordPayment(withTrial(), { id: "p1", reference: "WX-9", amount: 299, receivedOn: "2026-12-21", by: "a", now: T0 + DAY }));
  const paused = ok(billing.pauseRecord(rec, "admin:superadmin", T0 + 2 * DAY));
  assert.deepEqual([billing.accessOf(paused, T0 + 3 * DAY).state, billing.accessOf(paused, T0 + 3 * DAY).why], ["paused", "operator"]);
  assert.equal(billing.pauseRecord(paused, "a", T0).ok, false);
  const back = ok(billing.restoreRecord(paused, T0 + 4 * DAY));
  assert.equal(billing.accessOf(back, T0 + 4 * DAY).state, "paid");
  assert.equal(billing.restoreRecord(back, T0).ok, false, "an unpaid pause is not lifted by hand");
});

test("calendar months: the 31st becomes the month's last day, on the Shanghai clock", () => {
  const jan31 = Date.parse("2027-01-31T04:00:00.000Z"); // 12:00 Shanghai
  assert.equal(new Date(billing.addMonth(jan31)).toISOString(), "2027-02-28T04:00:00.000Z");
  const late = Date.parse("2027-03-31T17:30:00.000Z"); // 1:30 on 1 Apr in Shanghai
  assert.equal(new Date(billing.addMonth(late)).toISOString(), "2027-04-30T17:30:00.000Z", "1 Apr -> 1 May local");
});

test("E5: the referral stays through payments and is corrected only on the record", () => {
  const paid = ok(billing.recordPayment(withTrial(), { id: "p1", reference: "WX-5", amount: 299, receivedOn: "2026-12-30", by: "a", now: T0 + 5 * DAY }));
  assert.equal(paid.referral.partner, "cheerplay");
  assert.equal(paid.referral.code, "CP-01", "a converted family remains attributed");
  const fixed = ok(billing.correctReferral(paid, { partner: "cheerplay", code: "CP-07", by: "admin:superadmin", now: T0 }));
  assert.equal(fixed.referral.code, "CP-07");
  assert.equal(billing.correctReferral(paid, { partner: "cheerplay", code: "bad code!", by: "a", now: T0 }).ok, false);
  assert.equal(ok(billing.correctReferral(paid, { partner: null, by: "a", now: T0 })).referral, undefined);
});

test("E3: the parent's card uses the learner's own quote and says what to do; the tutor's never sells", () => {
  const rec = withTrial({ ...fresh(), offer: { version: "test-quote", priceCny: 399 } });
  assert.equal(copy.familyNotice(rec, billing.accessOf(rec, T0 + DAY), T0 + DAY).offer, false, "early in the trial: time left only");
  const day11 = copy.familyNotice(rec, billing.accessOf(rec, T0 + 11 * DAY), T0 + 11 * DAY);
  assert.equal(day11.offer, true);
  assert.match(day11.title, /3 days left/);
  assert.match(day11.lines.join(" "), /¥399 per child per month/);
  const grace = copy.familyNotice(rec, billing.accessOf(rec, T0 + 15 * DAY), T0 + 15 * DAY);
  assert.match(grace.lines.join(" "), /pause on/);
  assert.equal(copy.familyNotice(fresh(), { state: "waiting" }, T0), null, "nothing before the first lesson");
  assert.equal(copy.tutorNotice(billing.accessOf(rec, T0 + DAY), T0 + DAY), null, "no tutor line until Day 11");
  const line = copy.tutorNotice(billing.accessOf(rec, T0 + 11 * DAY), T0 + 11 * DAY).text;
  assert.doesNotMatch(line, /¥/, "the tutor reminds; prices are Aloudli's to give");
});

// ------------------------------------------------------------------ app

const tutor = await store.createTutor({ name: "Tess Tutor", email: "tess@example.test", passwordHash: "x" });
const tutorId = tutor.id;
const kidA = await store.createStudent("Kid A", tutorId);
const kidB = await store.createStudent("Kid B", tutorId);

async function admin() {
  const j = jar();
  globalThis.__jar = j;
  const r = await call(signIn, "/api/auth", { email: "admin@example.test", password: adminPw });
  assert.equal(r.body?.role, "admin", JSON.stringify(r.body));
  return j;
}

test("the switch: off, nothing is read, written or refused", async () => {
  delete process.env.PILOT_BILLING;
  globalThis.__jar = await admin();
  assert.equal((await call(enrolRoute, "/api/admin/billing", { studentId: kidA.id, partner: "cheerplay" })).status, 404);
  await service.trialFromLesson(lesson({ studentId: kidA.id }), kidA);
  assert.equal(await store.getBilling(kidA.id), null);
  await withUsage({ studentId: kidA.id, purpose: "lesson_summary" }, () => service.assertPaidWorkAllowed());
});

test("operator routes: enrol once, admin only, payments need a confirmed receipt", async () => {
  process.env.PILOT_BILLING = "1";
  const a = await admin();
  globalThis.__jar = a;
  const enrolled = await call(enrolRoute, "/api/admin/billing", { studentId: kidA.id, partner: "cheerplay", code: "CP-01" });
  assert.equal(enrolled.status, 201, JSON.stringify(enrolled.body));
  assert.equal(enrolled.body.offer.priceCny, 299, "the D07 baseline");
  assert.equal((await call(enrolRoute, "/api/admin/billing", { studentId: kidA.id, partner: "cheerplay" })).status, 409);

  globalThis.__jar = jar();
  assert.equal((await call(enrolRoute, "/api/admin/billing", { studentId: kidB.id, partner: null })).status, 403, "nobody signed in");
  assert.equal((await call(actRoute, `/api/admin/billing/${kidA.id}`, { action: "pause" }, { studentId: kidA.id })).status, 403);

  globalThis.__jar = a;
  const unverified = await call(actRoute, "/x", { action: "payment", reference: "WX-1", amount: 299, receivedOn: "2026-12-21", verified: false }, { studentId: kidA.id });
  assert.equal(unverified.status, 400);
  assert.match(unverified.body.error, /saw the money arrive/);
  assert.equal((await call(actRoute, "/x", { action: "pause" }, { studentId: kidB.id })).status, 404, "not enrolled");
});

test("E1 in the app: one trial from repeated summaries, and a sibling is untouched", async () => {
  process.env.PILOT_BILLING = "1";
  const l = lesson({ id: "lesson-app", studentId: kidA.id });
  await Promise.all([service.trialFromLesson(l, kidA), service.trialFromLesson(l, kidA), service.trialFromLesson({ ...l, id: "lesson-app-2" }, kidA)]);
  const rec = await store.getBilling(kidA.id);
  assert.ok(rec.trial);
  const events = (await store.readBillingEvents(kidA.id)).filter((e) => e.event === "trial.started");
  assert.equal(events.length, 1, "one start, however many retries");
  assert.equal(await store.getBilling(kidB.id), null, "a sibling is a separate learner with no record");
  const log = readFileSync(path.join(ROOT, "data", "audit", "billing.jsonl"), "utf8");
  assert.doesNotMatch(log, /Kid A|Kid B/, "no names in the log");
});

test("E4 in the app: a paused learner's paid work is refused server-side; capture and siblings go on", async () => {
  process.env.PILOT_BILLING = "1";
  // Move the trial into the past so the learner is paused for not paying.
  await store.updateBilling(kidA.id, (r) => ({
    trial: { ...r.trial, startedAt: new Date(Date.now() - 20 * DAY).toISOString(), endsAt: new Date(Date.now() - 6 * DAY).toISOString(), graceEndsAt: new Date(Date.now() - 4 * DAY).toISOString() },
  }));
  assert.equal(await service.learnerPaused(kidA.id), true);
  await assert.rejects(withUsage({ studentId: kidA.id, purpose: "lesson_homework" }, () => service.assertPaidWorkAllowed()), /Paused/);
  await withUsage({ studentId: kidA.id, purpose: "speech" }, () => service.assertPaidWorkAllowed());
  await withUsage({ studentId: kidB.id, purpose: "lesson_homework" }, () => service.assertPaidWorkAllowed());

  globalThis.__jar = await admin();
  const paid = await call(actRoute, "/x", { action: "payment", reference: "WX-77", amount: 299, receivedOn: "2026-12-21", verified: true }, { studentId: kidA.id });
  assert.equal(paid.status, 200, JSON.stringify(paid.body));
  assert.equal(await service.learnerPaused(kidA.id), false, "restored by the verified payment");
  const again = await call(actRoute, "/x", { action: "payment", reference: "WX-77", amount: 299, receivedOn: "2026-12-21", verified: true }, { studentId: kidA.id });
  assert.equal(again.status, 409, "the same payment twice");

  const paused = await call(actRoute, "/x", { action: "pause" }, { studentId: kidA.id });
  assert.equal(paused.body.pause.by, "admin:superadmin");
  const restored = await call(actRoute, "/x", { action: "restore" }, { studentId: kidA.id });
  assert.equal(restored.body.pause, undefined, "the pause is gone from the record");
  assert.equal((await store.getBilling(kidA.id)).pause, undefined);
});

test("E5 in the app: moving the learner to another tutor keeps the referral and the trial", async () => {
  process.env.PILOT_BILLING = "1";
  const before = await store.getBilling(kidA.id);
  await store.updateStudent(kidA.id, { tutorId: "another-tutor" });
  const after = await store.getBilling(kidA.id);
  assert.deepEqual(after.referral, before.referral);
  assert.deepEqual(after.trial, before.trial);
  await store.updateStudent(kidA.id, { tutorId });
  globalThis.__jar = await admin();
  const fixed = await call(actRoute, "/x", { action: "referral", partner: "cheerplay", code: "CP-02" }, { studentId: kidA.id });
  assert.equal(fixed.body.referral.code, "CP-02");
  const line = (await store.readBillingEvents(kidA.id)).find((e) => e.event === "referral");
  assert.deepEqual([line.fromCode, line.code], ["CP-01", "CP-02"], "the correction is on the log with what it was");
});

test("E2 in the app: the Day 11 email is claimed once and its real outcome recorded", async () => {
  process.env.PILOT_BILLING = "1";
  globalThis.__jar = await admin();
  await call(enrolRoute, "/api/admin/billing", { studentId: kidB.id, partner: "cheerplay" });
  await service.trialFromLesson(lesson({ id: "lesson-b", studentId: kidB.id }), kidB);
  const start = Date.parse((await store.getBilling(kidB.id)).trial.startedAt);
  assert.equal(await service.sendDay11Email(kidB.id, start + 5 * DAY), null, "not due yet");
  const day11 = start + 11 * DAY + HOUR;
  const [first, second] = await Promise.all([service.sendDay11Email(kidB.id, day11), service.sendDay11Email(kidB.id, day11)]);
  assert.deepEqual([first, second].filter(Boolean), ["no-address"], "one attempt; the tutor has no confirmed address, and the record says so");
  assert.equal(await service.sendDay11Email(kidB.id, day11 + HOUR), null, "never again for this trial");
  await service.noteShown(kidB.id, "parent-app", day11);
  await service.noteShown(kidB.id, "parent-app", day11 + HOUR);
  const rec = await store.getBilling(kidB.id);
  const states = Object.entries(rec.reminders).map(([k, v]) => `${k.split("|").slice(1).join(" ")}=${v.state}`).sort();
  assert.deepEqual(states, ["day11 parent-app=shown", "day11 tutor-email=no-address"]);
});

test("a paused learner's refused work answers 409, not a server fault", async () => {
  const { failureStatus, LearnerPaused } = await import("../src/lib/billingGuard.ts");
  assert.equal(failureStatus(new LearnerPaused()), 409);
  const crossed = Object.assign(new Error("Paused: ..."), { name: "LearnerPaused" });
  assert.equal(failureStatus(crossed), 409, "recognised by name across bundles");
  assert.equal(failureStatus(new Error("The model is down")), 502);
  assert.equal(failureStatus("odd", 503), 503);
});
