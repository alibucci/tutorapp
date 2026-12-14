import { randomUUID } from "crypto";
import { billingEnabled, daysLeft, milestoneOf, reminderKey, startTrial, type BillingRecord, type Channel, type Milestone } from "./billing";
import { billingFor } from "./billingGuard";
import { backgroundRecordOpen } from "./agency";
import { familyNotice, tutorNotice, type FamilyNotice } from "./billingCopy";
import { escapeHtml, sendEmail, siteUrl } from "./email";
import { noticeAddress } from "./notices";
import { getStudent, getTutor, listBilling, logBillingEvent, updateBilling } from "./store";
import type { Lesson, Student } from "./types";

/**
 * The pilot's commercial rules applied to the app (E1, E2, E4). Every entry
 * point returns at once when the server switch is off or the learner was
 * never enrolled, so the app behaves exactly as it did before.
 */

export { billingFor, learnerPaused, LearnerPaused, PAUSED_MESSAGE, assertPaidWorkAllowed } from "./billingGuard";

/**
 * E1: a lesson whose summary was just saved may start the learner's trial.
 * Once per learner, under the record's lock: a retry, a second summary or a
 * lesson moved to another tutor never starts it again.
 */
export async function trialFromLesson(lesson: Lesson, student: Pick<Student, "id" | "tutorId" | "archivedAt">, now = Date.now()): Promise<void> {
  if (!billingEnabled() || student.archivedAt || lesson.studentId !== student.id) return;
  let started: BillingRecord["trial"] | null = null;
  await updateBilling(student.id, (current) => {
    started = startTrial(current, lesson, student.tutorId, now);
    return started ? { trial: started, updatedAt: new Date(now).toISOString() } : null;
  });
  const trial = started as BillingRecord["trial"] | null;
  if (trial) {
    await logBillingEvent({ event: "trial.started", studentId: student.id, by: "system", lessonId: lesson.id, via: trial.via, endsAt: trial.endsAt });
  }
}

// ---------------------------------------------------------------- E2 notices

/**
 * Mark an in-app notice as seen on the page it was shown on: once per trial,
 * milestone and channel, so the record says what really reached someone.
 */
export async function noteShown(studentId: string, channel: Exclude<Channel, "tutor-email">, now = Date.now()): Promise<void> {
  const found = await billingFor(studentId, now);
  if (!found) return;
  const milestone = milestoneOf(found.record, now);
  if (!milestone) return;
  const key = reminderKey(found.record, milestone, channel);
  if (!key || found.record.reminders[key]) return;
  let wrote = false;
  await updateBilling(studentId, (current) => {
    if (current.reminders[key]) return null;
    wrote = true;
    return { reminders: { ...current.reminders, [key]: { at: new Date(now).toISOString(), state: "shown" } } };
  });
  if (wrote) await logBillingEvent({ event: "notice.shown", studentId, by: "system", milestone, channel });
}

const DAY_MONTH = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", timeZone: "Asia/Shanghai" });

/**
 * The Day 11 email to the tutor, once per trial. Claimed on the record before
 * it is sent, so two ticks never send it twice; the outcome replaces the
 * claim, so the record says whether it went.
 */
export async function sendDay11Email(studentId: string, now = Date.now()): Promise<ReminderStateName | null> {
  const found = await billingFor(studentId, now);
  if (!found || milestoneOf(found.record, now) !== "day11") return null;
  const key = reminderKey(found.record, "day11", "tutor-email");
  if (!key || found.record.reminders[key]) return null;
  let claimed = false;
  await updateBilling(studentId, (current) => {
    if (current.reminders[key]) return null;
    claimed = true;
    return { reminders: { ...current.reminders, [key]: { at: new Date(now).toISOString(), state: "failed" } } };
  });
  if (!claimed) return null;

  const student = await getStudent(studentId);
  // F17-T05: the learner's own tenant, checked when the notice is sent.
  const open = student ? await backgroundRecordOpen(student.tutorId) : false;
  const tutor = student && open ? await getTutor(student.tutorId) : null;
  const to = tutor ? noticeAddress(tutor) : null;
  let state: ReminderStateName = "no-address";
  if (student && tutor && to && found.record.trial) {
    const ends = DAY_MONTH.format(new Date(found.record.trial.endsAt));
    const left = daysLeft(found.record.trial.endsAt, now);
    const link = `${siteUrl()}/student/${student.id}`;
    const text = [
      `${student.name}'s free Aloudli trial ends on ${ends} (${left} ${left === 1 ? "day" : "days"} left).`,
      "Please tell the family briefly that the trial is ending and that Aloudli support will help them continue. Payment goes to Aloudli only, never to you.",
      link,
    ].join("\n\n");
    const html = `<p>${escapeHtml(text.split("\n\n")[0])}</p><p>${escapeHtml(text.split("\n\n")[1])}</p><p><a href="${escapeHtml(link)}">Open ${escapeHtml(student.name)}'s page</a></p>`;
    state = (await sendEmail({ to, subject: `${student.name}'s free trial ends on ${ends}`, text, html })) ? "sent" : "failed";
  }
  await updateBilling(studentId, (current) => ({
    reminders: { ...current.reminders, [key]: { at: new Date(now).toISOString(), state } },
  }));
  await logBillingEvent({ event: "notice.email", studentId, by: "system", milestone: "day11", state });
  return state;
}

type ReminderStateName = "sent" | "failed" | "no-address";

/** Every enrolled learner's due emails. Small: the pilot is a few dozen children. */
export async function runBillingNotices(now = Date.now()): Promise<void> {
  if (!billingEnabled()) return;
  for (const record of await listBilling()) {
    await sendDay11Email(record.id, now).catch((e) => console.error("[billing]", record.id, e));
  }
}

const startedTicker = globalThis as unknown as { __aloudliBilling?: boolean };

/** Start the notices ticker, once per server process, only with the switch on. */
export function startBillingTicker(): void {
  if (startedTicker.__aloudliBilling || !billingEnabled()) return;
  startedTicker.__aloudliBilling = true;
  let running = false;
  const tick = () => {
    if (running) return;
    running = true;
    void runBillingNotices()
      .catch((e) => console.error("[billing]", e))
      .finally(() => (running = false));
  };
  setTimeout(tick, 90_000);
  setInterval(tick, 15 * 60_000).unref?.();
}

/** Operator actions get a fresh id each. */
export const newPaymentId = () => randomUUID();

export type { Milestone };

/** The parent's card (E3) as of now, recording that it was shown (E2). */
export async function familyCard(studentId: string): Promise<FamilyNotice | null> {
  const now = Date.now();
  const found = await billingFor(studentId, now);
  if (!found) return null;
  const notice = familyNotice(found.record, found.access, now);
  if (notice) await noteShown(studentId, "parent-app", now).catch((e) => console.error("[billing]", e));
  return notice;
}

/** The tutor's line (E2) as of now, recording that it was shown. */
export async function tutorLine(studentId: string): Promise<ReturnType<typeof tutorNotice>> {
  const now = Date.now();
  const found = await billingFor(studentId, now);
  if (!found) return null;
  const note = tutorNotice(found.access, now);
  if (note) await noteShown(studentId, "tutor-app", now).catch((e) => console.error("[billing]", e));
  return note;
}
