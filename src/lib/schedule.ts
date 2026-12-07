import type { LearningPolicy, LearningSchedule, ScheduleEvent } from "./types";

/**
 * The learning schedule: when a learner's Smart Reviews come, and what the
 * queue does at each slot. Pure functions only - the runner that acts on them
 * is scheduler.ts - so every rule can be tested with a fixed clock.
 *
 * The rules, in short:
 * - only the latest slot that has come round counts: slots missed while the
 *   server was down, or long ago, never pile up into a backlog;
 * - a slot is dealt with once (made, deferred or skipped); a failure is the
 *   one exception - it gets a single retry inside the same window, and never
 *   a review made late;
 * - a review the child has not finished, or a draft the tutor has not
 *   approved, holds the next one back - nothing required piles up;
 * - never more than `maxPerWeek` in any seven days, and never more than the
 *   agency's cap - read when the schedule is read, so a policy changed
 *   mid-week applies to the next slot and never rewrites what was sent;
 * - a learner who is behind is held back, never given a heavier week;
 * - the content is written at the slot, from the newest results.
 */

const DAY = 86_400_000;
/** A slot found later than this (the server was off) is let go, not made late. */
export const LATE_LIMIT_MS = 12 * 3_600_000;
/** A slot gets the first try, and one more if that one failed - both inside the window. */
export const MAX_ATTEMPTS = 2;
const LOG_KEPT = 20;

export const DEFAULT_TIMEZONE = "Asia/Shanghai";

/** The agency's template when the admin set one; otherwise Wednesdays at five, approved by the tutor. */
export const BUILT_IN_TEMPLATE: LearningPolicy["template"] = {
  reviewDays: [3],
  time: "17:00",
  timezone: DEFAULT_TIMEZONE,
  minutes: 10,
  maxPerWeek: 2,
  mode: "approval",
};

export function defaultSchedule(now: string, policy?: LearningPolicy | null): LearningSchedule {
  return { enabled: false, ...(policy?.template ?? BUILT_IN_TEMPLATE), updatedAt: now };
}

/**
 * How a schedule really delivers under the agency's policy and the learner's
 * own programme: either can insist the tutor approves first.
 */
export function effectiveMode(s: LearningSchedule, policy: LearningPolicy | null | undefined, learnerApproval: boolean | undefined): LearningSchedule["mode"] {
  if (s.mode === "auto" && (policy?.requireApproval || learnerApproval)) return "approval";
  return s.mode;
}

// ---------------------------------------------------------------------------
// Time zones, without a library
// ---------------------------------------------------------------------------

type Local = { y: number; m: number; d: number; weekday: number; h: number; mi: number };

const WEEKDAY: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };

/** The wall clock in a time zone at an instant. */
export function localParts(at: number, timezone: string): Local {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", {
      timeZone: timezone,
      year: "numeric",
      month: "numeric",
      day: "numeric",
      weekday: "short",
      hour: "numeric",
      minute: "numeric",
      hourCycle: "h23",
    })
      .formatToParts(new Date(at))
      .map((p) => [p.type, p.value]),
  );
  return {
    y: Number(parts.year),
    m: Number(parts.month),
    d: Number(parts.day),
    weekday: WEEKDAY[parts.weekday],
    h: Number(parts.hour),
    mi: Number(parts.minute),
  };
}

/** The instant a wall-clock time happens in a time zone. */
export function instantOf(y: number, m: number, d: number, h: number, mi: number, timezone: string): number {
  const wanted = Date.UTC(y, m - 1, d, h, mi);
  let at = wanted;
  // Twice is enough to settle on the zone's offset, daylight saving included.
  for (let i = 0; i < 2; i++) {
    const p = localParts(at, timezone);
    at += wanted - Date.UTC(p.y, p.m - 1, p.d, p.h, p.mi);
  }
  return at;
}

export function validTimezone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

function hhmm(time: string): [number, number] {
  const m = /^(\d{1,2}):(\d{2})$/.exec(time);
  const h = m ? Math.min(23, Number(m[1])) : 17;
  return [h, m ? Math.min(59, Number(m[2])) : 0];
}

export type Slot = { key: string; at: number };

/**
 * The slot on the local day `offset` days from the local date at `now`, if the
 * schedule has one that day.
 *
 * Days are counted on the calendar, not by adding 24 h: across a daylight-saving
 * change an instant a day away is not the same wall-clock date. Adding a fixed
 * day skipped a whole local day around the spring-forward change - a Sunday
 * slot looked a week away on the Saturday evening before it.
 */
function slotOn(s: LearningSchedule, now: number, offset: number): Slot | null {
  const today = localParts(now, s.timezone);
  const day = new Date(Date.UTC(today.y, today.m - 1, today.d + offset));
  const y = day.getUTCFullYear();
  const m = day.getUTCMonth() + 1;
  const d = day.getUTCDate();
  if (!s.reviewDays.includes(day.getUTCDay())) return null;
  const [h, mi] = hhmm(s.time);
  const key = `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
  return { key, at: instantOf(y, m, d, h, mi, s.timezone) };
}

/** The latest slot that has come round. */
export function latestSlot(s: LearningSchedule, now: number): Slot | null {
  for (let k = 0; k <= 8; k++) {
    const slot = slotOn(s, now, -k);
    if (slot && slot.at <= now) return slot;
  }
  return null;
}

/** The next slot still to come - what the tutor and the child are shown. */
export function nextSlot(s: LearningSchedule, now: number): Slot | null {
  if (!s.enabled || s.pausedAt || !s.reviewDays.length) return null;
  for (let k = 0; k <= 8; k++) {
    const slot = slotOn(s, now, k);
    if (slot && slot.at > now && slot.key !== s.lastSlot) return slot;
  }
  return null;
}

// ---------------------------------------------------------------------------
// The queue
// ---------------------------------------------------------------------------

/** A Smart Review as the queue sees it. */
export type QueuedReview = {
  id: string;
  by: "tutor" | "schedule";
  createdAt: string;
  sent: boolean;
  done: boolean;
  /** Set aside by the tutor: skipped or archived. */
  setAside: boolean;
};

export type Decision =
  | { kind: "wait" }
  | { kind: "make"; slot: Slot; attempt: number }
  | { kind: "skip" | "defer"; slot: Slot; reason: string };

/**
 * Whether a slot already claimed can be tried once more: the last thing
 * written for it was a finished failure, the one retry has not been used, and
 * it is still inside the slot's window. A pending entry means a run is (or
 * was) in flight, so it is never doubled.
 */
function retryDue(s: LearningSchedule, slot: Slot, now: number): boolean {
  const last = s.log?.at(-1);
  if (!last || last.slot !== slot.key) return false;
  if (last.outcome !== "failed" || last.pending || last.deleted) return false;
  if ((last.attempt ?? 1) >= MAX_ATTEMPTS) return false;
  return now - slot.at <= LATE_LIMIT_MS;
}

/** What to do now. Nothing here acts: scheduler.ts does, under the learner's lock. */
export function decide(s: LearningSchedule, reviews: QueuedReview[], now: number): Decision {
  if (!s.enabled || s.pausedAt || s.mode === "manual" || !s.reviewDays.length) return { kind: "wait" };
  const slot = latestSlot(s, now);
  if (!slot || (s.lastSlot && slot.key < s.lastSlot)) return { kind: "wait" };
  if (slot.key === s.lastSlot) {
    // A failed slot is tried once more, from where it stopped: the same
    // review, not a second one, and never once the window has passed.
    return retryDue(s, slot, now) ? { kind: "make", slot, attempt: MAX_ATTEMPTS } : { kind: "wait" };
  }
  if (now - slot.at > LATE_LIMIT_MS) {
    return { kind: "skip", slot, reason: "Missed while the app was offline - not made late." };
  }
  const live = reviews.filter((r) => !r.setAside);
  const draft = live.find((r) => !r.sent);
  if (draft) return { kind: "defer", slot, reason: "A Smart Review is still waiting for you to check and send it." };
  const open = live.find((r) => r.sent && !r.done);
  if (open) return { kind: "defer", slot, reason: "The last Smart Review is not finished yet - nothing piles up on top of it." };
  const week = live.filter((r) => r.by === "schedule" && now - Date.parse(r.createdAt) < 7 * DAY).length;
  if (week >= s.maxPerWeek) {
    return { kind: "skip", slot, reason: `Already ${week} this week - the most the schedule allows.` };
  }
  return { kind: "make", slot, attempt: 1 };
}

/** The schedule with an event added and the slot marked as dealt with. */
export function logged(s: LearningSchedule, e: ScheduleEvent): LearningSchedule {
  return { ...s, lastSlot: e.slot, log: [...(s.log ?? []), e].slice(-LOG_KEPT) };
}

/**
 * The schedule once a run has ended: its outcome takes the place of the
 * "started" marker that was written when the slot was claimed. The marker is
 * what the tutor sees if the run never got this far.
 */
export function settled(s: LearningSchedule, e: ScheduleEvent): LearningSchedule {
  const kept = [...(s.log ?? [])];
  const last = kept.at(-1);
  if (last?.pending && last.slot === e.slot) kept.pop();
  return { ...s, lastSlot: e.slot, log: [...kept, e].slice(-LOG_KEPT) };
}

// ---------------------------------------------------------------------------
// Workload: policy, programme, and how the learner is actually doing
// ---------------------------------------------------------------------------

/** What the learner already has on, as the queue sees it. */
export type LearnerWorkload = {
  /** Scheduled reviews made in the last seven days; ones set aside do not count. */
  thisWeek: number;
  /** One is sent and not finished: the learner is behind on it. */
  open: boolean;
  /** One is made and not sent yet: waiting for the tutor. */
  waiting: boolean;
};

export type WorkloadReason = { code: "cap" | "approval" | "behind" | "waiting" | "full"; text: string };

/** The schedule in force now, and why it is the one in force. */
export type EffectiveSchedule = {
  schedule: LearningSchedule;
  reasons: WorkloadReason[];
  workload: LearnerWorkload;
};

export function workloadOf(reviews: QueuedReview[], now: number): LearnerWorkload {
  const live = reviews.filter((r) => !r.setAside);
  return {
    thisWeek: live.filter((r) => r.by === "schedule" && now - Date.parse(r.createdAt) < 7 * DAY).length,
    open: live.some((r) => r.sent && !r.done),
    waiting: live.some((r) => !r.sent),
  };
}

/**
 * The schedule the queue and the tutor should follow, worked out from the
 * learner's own programme and the agency's policy at the moment it is read.
 *
 * Pure on purpose: it changes no stored schedule and no lesson. A policy the
 * admin changes mid-week therefore takes effect at the next slot, while
 * everything already made or sent stands as it was.
 *
 * One rule for a learner who is behind or overloaded: their load is never
 * raised. Missed practice is not a debt to be paid off with a heavier week -
 * the next slot is held back, the same weekly limit applies, and a missed
 * homework is not marked wrong.
 */
export function effectiveSchedule(
  s: LearningSchedule | undefined,
  reviews: QueuedReview[],
  policy: LearningPolicy | null | undefined,
  now: number,
  learnerApproval?: boolean,
): EffectiveSchedule {
  const base = s ?? defaultSchedule(new Date(now).toISOString(), policy);
  const workload = workloadOf(reviews, now);
  const reasons: WorkloadReason[] = [];
  const cap = policy?.maxPerWeekCap;
  const limited = typeof cap === "number" && Number.isFinite(cap) && cap > 0 && cap < base.maxPerWeek ? cap : base.maxPerWeek;
  if (limited < base.maxPerWeek) {
    reasons.push({
      code: "cap",
      text: `The agency's limit is ${cap} a week, so this learner's ${base.maxPerWeek} is lowered to ${limited}.`,
    });
  }
  const mode = effectiveMode(base, policy, learnerApproval);
  if (mode !== base.mode && policy?.requireApproval) {
    reasons.push({ code: "approval", text: "The agency requires a tutor to approve every Smart Review, so nothing is sent unseen." });
  }
  if (workload.waiting) {
    reasons.push({ code: "waiting", text: "A Smart Review is waiting to be sent, so nothing new is made yet." });
  } else if (workload.open) {
    reasons.push({ code: "behind", text: "A Smart Review is still open: nothing is added to catch up, and missed practice is not marked wrong." });
  }
  if (workload.thisWeek >= limited) {
    reasons.push({ code: "full", text: `This week is full: ${workload.thisWeek} of ${limited} scheduled so far.` });
  }
  return { schedule: { ...base, maxPerWeek: limited, mode }, reasons, workload };
}

/**
 * The schedule as the tutor sees it now, its next slot in the learner's own
 * time, and the policy reasons behind both.
 */
export function scheduleView(
  s: LearningSchedule | undefined,
  now = Date.now(),
  policy?: LearningPolicy | null,
  reviews: QueuedReview[] = [],
  learnerApproval?: boolean,
): { schedule: LearningSchedule; next: string | null; reasons: WorkloadReason[]; workload: LearnerWorkload } {
  const effective = effectiveSchedule(s, reviews, policy, now, learnerApproval);
  const slot = nextSlot(effective.schedule, now);
  const next = slot
    ? new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: effective.schedule.timezone }).format(slot.at)
    : null;
  return { ...effective, next };
}
