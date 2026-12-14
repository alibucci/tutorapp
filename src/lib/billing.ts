import { instantOf, localParts } from "./schedule";
import type { Lesson } from "./types";

/**
 * The CheerPlay pilot's commercial record for one learner (E1-E5): the free
 * trial, verified manual payments, a pause, and where the family came from.
 *
 * Pure rules only; storage is billingStore.ts. A learner nobody enrolled has
 * no record, and for them nothing in the app changes. The whole thing is off
 * unless the server switch PILOT_BILLING is on.
 *
 * The rules follow the Partnership Operating Process ("Implementation
 * contract", 12 Dec 2026) and D07. Its policy defaults are proposals, not
 * customer terms, so each one is a named constant here and the version of
 * them in force is written onto every record.
 */

export const POLICY_VERSION = "pilot-proposed-2026-12-12";
/** D07 baseline. A different quote (an agreed experiment) is set per learner. */
export const BASELINE_OFFER: BillingOffer = { version: "d07-baseline", priceCny: 299 };
export const TRIAL_DAYS = 14;
/** After the trial ends: paid features pause this long afterwards (Day 16). */
export const GRACE_HOURS = 48;
/** The reminder before the trial ends (Day 11). */
export const REMIND_AFTER_DAYS = 11;
/** Renewal grace for a paid month that lapses: not agreed, so none. */
export const RENEWAL_GRACE_HOURS = 0;
/** Calendar months are counted on this clock. */
export const BILLING_TIMEZONE = "Asia/Shanghai";
/**
 * What counts as a real lesson for the trial: a recording at least this long
 * with words in it, or a debrief with at least this much said or typed. A
 * shorter recording is taken for an accident.
 */
export const MIN_RECORDED_MS = 10 * 60_000;
export const MIN_DEBRIEF_CHARS = 40;
/**
 * Paid work that goes on while a learner is paused. Lesson capture keeps
 * working so that nothing said in a lesson is lost (recordings are never
 * kept, so a refused transcription would lose it for good); processing it
 * waits until access is restored.
 */
export const PAUSE_EXEMPT_PURPOSES: readonly string[] = ["speech"];

/** The server switch. Off: no record is read or written, and nothing pauses. */
export function billingEnabled(): boolean {
  const value = (process.env.PILOT_BILLING ?? "").trim().toLowerCase();
  return value === "1" || value === "true";
}

const DAY = 86_400_000;
const HOUR = 3_600_000;

export type BillingPartner = "cheerplay";
export const PARTNERS: Record<BillingPartner, string> = { cheerplay: "CheerPlay" };

export type BillingOffer = { version: string; priceCny: number };

export type BillingTrial = {
  startedAt: string;
  endsAt: string;
  /** Paid features pause at this moment if no payment is confirmed. */
  graceEndsAt: string;
  /** The lesson that started it, and its tutor at the time. */
  lessonId: string;
  tutorId: string;
  via: "recording" | "debrief";
};

export type BillingPayment = {
  id: string;
  kind: "payment" | "refund";
  /** The operator's reference for the money: a receipt or transfer number. */
  reference: string;
  /** Yuan, positive. A refund's amount is what went back. */
  amount: number;
  currency: "CNY";
  /** The day the money arrived or went back, as the operator saw it. */
  receivedOn: string;
  verifiedAt: string;
  verifiedBy: string;
  /** A payment: the paid month it bought. */
  period?: { start: string; end: string };
  /** A refund: the payment it gives money back from. */
  refundOf?: string;
  /** A refund that ended the paid access at once. */
  endedAccess?: boolean;
};

export type ReminderState = { at: string; state: "sent" | "failed" | "no-address" | "shown" };

export type BillingRecord = {
  /** The learner's id: one record per child, so siblings never share one. */
  id: string;
  createdAt: string;
  createdBy: string;
  policyVersion: string;
  offer: BillingOffer;
  /** E5: where the family came from. Kept through tutor changes and payments. */
  referral?: { partner: BillingPartner; code?: string; recordedAt: string; by: string };
  trial?: BillingTrial;
  /** End of the paid time bought so far. */
  paidThrough?: string;
  firstPaidAt?: string;
  payments: BillingPayment[];
  /** An operator's pause, separate from a pause for not paying. */
  pause?: { at: string; by: string };
  /** E2: each notice once, by trial, milestone and channel. */
  reminders: Partial<Record<string, ReminderState>>;
  updatedAt: string;
};

export type Access =
  | { state: "waiting" }
  | { state: "trial"; endsAt: string; remindFrom: string }
  | { state: "grace"; pausesAt: string }
  | { state: "paid"; paidThrough: string }
  | { state: "paused"; since: string; why: "operator" | "unpaid" | "lapsed" };

/** Where one enrolled learner stands at `now`. */
export function accessOf(record: BillingRecord, now: number): Access {
  if (record.pause) return { state: "paused", since: record.pause.at, why: "operator" };
  const paid = record.paidThrough ? Date.parse(record.paidThrough) : 0;
  if (paid > now) return { state: "paid", paidThrough: record.paidThrough! };
  if (record.paidThrough && paid + RENEWAL_GRACE_HOURS * HOUR <= now) {
    // Paid once and not renewed. A trial still running is not cut short.
    if (!record.trial || Date.parse(record.trial.graceEndsAt) <= now) {
      return { state: "paused", since: record.paidThrough, why: "lapsed" };
    }
  }
  const t = record.trial;
  if (!t) return { state: "waiting" };
  if (Date.parse(t.endsAt) > now) {
    return { state: "trial", endsAt: t.endsAt, remindFrom: new Date(Date.parse(t.startedAt) + REMIND_AFTER_DAYS * DAY).toISOString() };
  }
  if (Date.parse(t.graceEndsAt) > now) return { state: "grace", pausesAt: t.graceEndsAt };
  return { state: "paused", since: t.graceEndsAt, why: "unpaid" };
}

export function newRecord(input: {
  studentId: string;
  by: string;
  now: string;
  partner?: BillingPartner;
  code?: string;
  offer?: BillingOffer;
}): BillingRecord {
  return {
    id: input.studentId,
    createdAt: input.now,
    createdBy: input.by,
    policyVersion: POLICY_VERSION,
    offer: input.offer ?? BASELINE_OFFER,
    ...(input.partner && {
      referral: { partner: input.partner, ...(input.code && { code: input.code }), recordedAt: input.now, by: input.by },
    }),
    payments: [],
    reminders: {},
    updatedAt: input.now,
  };
}

// ---------------------------------------------------------------- E1 trial

/**
 * How a processed lesson can start the trial, or null when it cannot: an
 * intro note, a group's shared recording, extra practice, a lesson with no
 * summary, or one too short to be a real lesson.
 */
export function trialTrigger(lesson: Lesson): BillingTrial["via"] | null {
  if (lesson.kind) return null;
  if (!lesson.summary) return null;
  if ((lesson.recordedMs ?? 0) >= MIN_RECORDED_MS && lesson.transcript.length > 0) return "recording";
  const said =
    lesson.debrief.reduce((n, a) => n + a.text.trim().length, 0) +
    lesson.debriefTranscript.reduce((n, s) => n + s.text.trim().length, 0);
  return said >= MIN_DEBRIEF_CHARS ? "debrief" : null;
}

/** The trial a lesson starts, or null: once per learner, never restarted. */
export function startTrial(record: BillingRecord, lesson: Lesson, tutorId: string, now: number): BillingTrial | null {
  if (record.trial || lesson.studentId !== record.id) return null;
  const via = trialTrigger(lesson);
  if (!via) return null;
  const ends = now + TRIAL_DAYS * DAY;
  return {
    startedAt: new Date(now).toISOString(),
    endsAt: new Date(ends).toISOString(),
    graceEndsAt: new Date(ends + GRACE_HOURS * HOUR).toISOString(),
    lessonId: lesson.id,
    tutorId,
    via,
  };
}

// ---------------------------------------------------------------- E4 payments

/** One calendar month later on the billing clock; the 31st becomes the month's last day. */
export function addMonth(at: number, timezone = BILLING_TIMEZONE): number {
  const p = localParts(at, timezone);
  const y = p.m === 12 ? p.y + 1 : p.y;
  const m = p.m === 12 ? 1 : p.m + 1;
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return instantOf(y, m, Math.min(p.d, last), p.h, p.mi, timezone) + (at % 60_000);
}

export type Outcome = { ok: true; record: BillingRecord } | { ok: false; error: string };

const REFERENCE = /^[\w\-./# ]{1,80}$/;
const DAY_ONLY = /^\d{4}-\d{2}-\d{2}$/;

function money(n: number): boolean {
  return Number.isFinite(n) && n > 0 && n <= 100_000 && Math.round(n * 100) === n * 100;
}

/**
 * A verified payment buys one calendar month: from the end of the paid time
 * when that is still ahead, otherwise from now - so the first paid month
 * starts when the payment is confirmed, never back-dated to the trial's end.
 */
export function recordPayment(
  record: BillingRecord,
  input: { id: string; reference: string; amount: number; receivedOn: string; by: string; now: number },
): Outcome {
  const reference = input.reference.trim();
  if (!REFERENCE.test(reference)) return { ok: false, error: "Give the payment's reference: letters, numbers, - . / #." };
  if (!money(input.amount)) return { ok: false, error: "Give the amount in yuan." };
  if (!DAY_ONLY.test(input.receivedOn)) return { ok: false, error: "Give the day the money arrived." };
  if (record.payments.some((p) => p.kind === "payment" && p.reference.toLowerCase() === reference.toLowerCase())) {
    return { ok: false, error: "This payment is already recorded for this learner." };
  }
  const paid = record.paidThrough ? Date.parse(record.paidThrough) : 0;
  const start = paid > input.now ? paid : input.now;
  const end = addMonth(start);
  const at = new Date(input.now).toISOString();
  const payment: BillingPayment = {
    id: input.id,
    kind: "payment",
    reference,
    amount: input.amount,
    currency: "CNY",
    receivedOn: input.receivedOn,
    verifiedAt: at,
    verifiedBy: input.by,
    period: { start: new Date(start).toISOString(), end: new Date(end).toISOString() },
  };
  return {
    ok: true,
    record: {
      ...record,
      payments: [...record.payments, payment],
      paidThrough: payment.period!.end,
      firstPaidAt: record.firstPaidAt ?? at,
      updatedAt: at,
    },
  };
}

/** What is left to refund of one payment. */
export function refundable(record: BillingRecord, paymentId: string): number {
  const payment = record.payments.find((p) => p.id === paymentId && p.kind === "payment");
  if (!payment) return 0;
  const back = record.payments.filter((p) => p.refundOf === paymentId).reduce((n, p) => n + p.amount, 0);
  return Math.round((payment.amount - back) * 100) / 100;
}

/**
 * Money given back, linked to the payment it came from. Access is kept unless
 * the operator ends it, which ends the paid time now. Nothing is deleted.
 */
export function recordRefund(
  record: BillingRecord,
  input: { id: string; of: string; reference: string; amount: number; receivedOn: string; endAccess: boolean; by: string; now: number },
): Outcome {
  const reference = input.reference.trim();
  if (!REFERENCE.test(reference)) return { ok: false, error: "Give the refund's reference." };
  if (!money(input.amount)) return { ok: false, error: "Give the amount in yuan." };
  if (!DAY_ONLY.test(input.receivedOn)) return { ok: false, error: "Give the day the money went back." };
  const left = refundable(record, input.of);
  if (left <= 0) return { ok: false, error: "There is nothing left to refund on that payment." };
  if (input.amount > left) return { ok: false, error: `At most ¥${left} is left to refund on that payment.` };
  const at = new Date(input.now).toISOString();
  const refund: BillingPayment = {
    id: input.id,
    kind: "refund",
    reference,
    amount: input.amount,
    currency: "CNY",
    receivedOn: input.receivedOn,
    verifiedAt: at,
    verifiedBy: input.by,
    refundOf: input.of,
    ...(input.endAccess && { endedAccess: true }),
  };
  const ends = input.endAccess && record.paidThrough && Date.parse(record.paidThrough) > input.now;
  return {
    ok: true,
    record: { ...record, payments: [...record.payments, refund], ...(ends && { paidThrough: at }), updatedAt: at },
  };
}

export function pauseRecord(record: BillingRecord, by: string, now: number): Outcome {
  if (record.pause) return { ok: false, error: "Already paused." };
  const at = new Date(now).toISOString();
  return { ok: true, record: { ...record, pause: { at, by }, updatedAt: at } };
}

/** Lifts an operator's pause. A pause for not paying lifts only with a payment. */
export function restoreRecord(record: BillingRecord, now: number): Outcome {
  if (!record.pause) return { ok: false, error: "Not paused by an operator." };
  const { pause: _pause, ...rest } = record;
  void _pause;
  return { ok: true, record: { ...rest, updatedAt: new Date(now).toISOString() } };
}

// ---------------------------------------------------------------- E5 referral

const CODE = /^[\w-]{1,40}$/;

export function validCode(code: string): boolean {
  return CODE.test(code);
}

/** A corrected referral, kept on the record; the audit log keeps what it was. */
export function correctReferral(
  record: BillingRecord,
  input: { partner: BillingPartner | null; code?: string; by: string; now: number },
): Outcome {
  if (input.code && !validCode(input.code)) return { ok: false, error: "A code is letters, numbers and -." };
  const at = new Date(input.now).toISOString();
  if (!input.partner) {
    const { referral: _referral, ...rest } = record;
    void _referral;
    return { ok: true, record: { ...rest, updatedAt: at } };
  }
  return {
    ok: true,
    record: {
      ...record,
      referral: { partner: input.partner, ...(input.code && { code: input.code }), recordedAt: at, by: input.by },
      updatedAt: at,
    },
  };
}

// ---------------------------------------------------------------- E2 reminders

export type Milestone = "day11" | "day14" | "day16";
export type Channel = "tutor-email" | "tutor-app" | "parent-app";

/** The milestone a trial has reached, if any notice is due for it. */
export function milestoneOf(record: BillingRecord, now: number): Milestone | null {
  const t = record.trial;
  if (!t) return null;
  // Paid or paused by hand: the trial's notices no longer apply.
  const access = accessOf(record, now);
  if (access.state === "paid" || (access.state === "paused" && access.why === "operator")) return null;
  if (now >= Date.parse(t.graceEndsAt)) return "day16";
  if (now >= Date.parse(t.endsAt)) return "day14";
  if (now >= Date.parse(t.startedAt) + REMIND_AFTER_DAYS * DAY) return "day11";
  return null;
}

/** The key a notice is kept under: one per trial, milestone and channel. */
export function reminderKey(record: BillingRecord, milestone: Milestone, channel: Channel): string | null {
  return record.trial ? `${record.trial.startedAt}|${milestone}|${channel}` : null;
}

/** Days left, rounded up: "3 days" on the morning of Day 11. */
export function daysLeft(until: string, now: number): number {
  return Math.max(0, Math.ceil((Date.parse(until) - now) / DAY));
}
