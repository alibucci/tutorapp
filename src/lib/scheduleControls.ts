import { decide, instantOf, nextSlot } from "./schedule";
import type { LearningSchedule, Lesson } from "./types";
import { learnerTimezone, nextPractice, queuedReview } from "./week";

/**
 * The schedule as the tutor sees and acts on it (F13-T03): whether it is
 * paused or off, when the next practice really comes in the learner's own
 * time, and why a review is due now. Pure and read-only - decide() and the
 * runner still own what happens; nothing here makes, sends or changes a slot.
 */

const DAY = 86_400_000;

/** A schedule's visible state. `tone` is for the banner: quiet, warn, or live. */
export type ScheduleState = {
  kind: "off" | "paused" | "manual" | "no_days" | "running";
  tone: "quiet" | "warn" | "live";
  headline: string;
  detail: string;
  paused: boolean;
};

const shortDate = (iso: string, timezone: string) =>
  new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: timezone }).format(Date.parse(iso));

/**
 * What the tutor should see first: a pause must never hide behind a small
 * muted line. Off, paused, manual and "no day chosen" all read differently.
 */
export function scheduleState(s: LearningSchedule | undefined): ScheduleState {
  const timezone = s?.timezone ?? "Asia/Shanghai";
  if (!s || !s.enabled) {
    return {
      kind: "off",
      tone: "quiet",
      headline: "Automatic Smart Reviews off",
      detail: "Smart Reviews come only when you make one. Lesson homework goes out as before.",
      paused: false,
    };
  }
  if (s.pausedAt) {
    return {
      kind: "paused",
      tone: "warn",
      headline: `Paused since ${shortDate(s.pausedAt, timezone)}`,
      detail: "Nothing will be made until you resume. Lesson homework goes out as before.",
      paused: true,
    };
  }
  if (s.mode === "manual") {
    return {
      kind: "manual",
      tone: "quiet",
      headline: "Schedule on, nothing automatic",
      detail: "Make a Smart Review yourself when you want one.",
      paused: false,
    };
  }
  if (!s.reviewDays.length) {
    return {
      kind: "no_days",
      tone: "warn",
      headline: "No day chosen",
      detail: "Pick at least one Smart Review day, or nothing will come.",
      paused: false,
    };
  }
  return {
    kind: "running",
    tone: "live",
    headline: "Schedule on",
    detail: "Smart Reviews come at the days and time below, in the learner's time zone.",
    paused: false,
  };
}

/** "Fri 27 Nov, 17:00" for a slot key ("2026-11-27"), in the schedule's zone. */
export function slotLabel(slot: string, s: LearningSchedule): string {
  const [y, m, d] = slot.split("-").map(Number);
  const [h, mi] = s.time.split(":").map(Number);
  const at = instantOf(y, m, d, h || 17, mi || 0, s.timezone);
  return new Intl.DateTimeFormat("en-GB", {
    weekday: "short",
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
    timeZone: s.timezone,
  }).format(at);
}

/** The next practice that will really come, worded in the learner's own zone. */
export type NextPracticeView = { at: number; text: string; timezone: string };

export function nextPracticeInZone(
  s: LearningSchedule | undefined,
  lessons: Lesson[],
  now = Date.now(),
): NextPracticeView | null {
  if (!s) return null;
  const next = nextPractice(s, lessons, now);
  if (!next) return null;
  const timezone = learnerTimezone({ schedule: s });
  const text = new Intl.DateTimeFormat("en-GB", {
    weekday: "short",
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
    timeZone: timezone,
  }).format(next.at);
  return { at: next.at, text, timezone };
}

export type WhyNowTone = "quiet" | "warn" | "accent";
export type WhyNow = { text: string; tone: WhyNowTone };

const lower = (s: string) => (s ? s[0].toLowerCase() + s.slice(1) : s);

/**
 * Why a review is (or is not) due now, for the place the tutor acts. It reads
 * the same queue the runner would: a waiting draft, an unfinished review, the
 * weekly limit, or the next slot. Read-only: it never claims a slot.
 */
export function whyNow(s: LearningSchedule | undefined, lessons: Lesson[], now = Date.now()): WhyNow {
  const state = scheduleState(s);
  if (state.kind === "off") return { text: "The schedule is off, so this is your own choice.", tone: "quiet" };
  if (state.kind === "paused") return { text: `${state.headline} - nothing is due until you resume.`, tone: "warn" };
  if (state.kind === "manual") return { text: "The schedule never makes a review by itself, so this is your own choice.", tone: "quiet" };
  if (state.kind === "no_days") return { text: "No day is chosen, so nothing is scheduled.", tone: "warn" };
  if (!s) return { text: "The schedule is off, so this is your own choice.", tone: "quiet" };
  const schedule = s;
  const timezone = learnerTimezone({ schedule });
  const slot = nextSlot(schedule, now);
  if (!slot) return { text: "Nothing more is scheduled in the next week.", tone: "quiet" };
  const reviews = lessons.filter((l) => l.review).map(queuedReview);
  const d = decide(schedule, reviews, slot.at);
  const label = slotLabel(slot.key, schedule);
  if (d.kind === "make") {
    const used = reviews.filter(
      (r) => r.by === "schedule" && !r.setAside && slot.at - Date.parse(r.createdAt) < 7 * DAY,
    ).length;
    return {
      text: `Next practice: ${label} (${timezone}). ${used} of ${schedule.maxPerWeek} scheduled this week; nothing is open.`,
      tone: "accent",
    };
  }
  if (d.kind === "defer") {
    return { text: `Held back: ${lower(d.reason)} The next slot is ${label} (${timezone}).`, tone: "warn" };
  }
  if (d.kind === "skip") {
    return { text: `The ${label} slot is passed over: ${lower(d.reason)}`, tone: "warn" };
  }
  return { text: `Next practice: ${label} (${timezone}).`, tone: "quiet" };
}

/**
 * Why this Smart Review is on screen now. A scheduled one names its slot and
 * the reason the queue recorded; a hand-made one says so and what the
 * schedule is doing. No lessons needed: the schedule's own log is the record.
 */
export function reviewWhyNow(s: LearningSchedule | undefined, lesson: Lesson): WhyNow {
  const review = lesson.review;
  if (review?.by === "schedule" && review.slot && s) {
    // The newest finished event: a retried slot has two, and the outcome is
    // the later one - never the "started" marker.
    const event = (s.log ?? [])
      .filter((e) => e.slot === review.slot && e.lessonId === lesson.id && !e.pending)
      .at(-1);
    const label = slotLabel(review.slot, s);
    const reason = event?.reason ?? "Made from the newest results.";
    return { text: `${label} slot (${learnerTimezone({ schedule: s })}). ${reason}`, tone: "accent" };
  }
  const state = s ? scheduleState(s) : null;
  return { text: `You made this by hand${state ? `. ${state.headline}.` : ", with no schedule on."}`, tone: "quiet" };
}
