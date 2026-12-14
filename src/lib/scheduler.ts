import { backgroundRecordOpen } from "./agency";
import { markSent } from "./autoHomework";
import { homeworkDone } from "./homework";
import { noticeReviewWaiting } from "./notices";
import { buildReviewGames, makeSmartReview } from "./review";
import {
  type Decision,
  type EffectiveSchedule,
  type QueuedReview,
  decide,
  effectiveSchedule,
  logged,
  settled,
} from "./schedule";
import { getLearningPolicy, getLesson, getStudent, listLessons, listStudents, updateLesson, updateStudent } from "./store";
import { learningCoreOpenTo } from "./tutorList";
import type { Lesson, ScheduleEvent, Student } from "./types";

/**
 * The runner behind the learning schedule: every few minutes it asks each
 * scheduled learner's queue what to do (schedule.ts) and does it. Started
 * once per server from instrumentation.ts.
 *
 * A slot is claimed under the learner's lock before anything is made, so two
 * runs - or two server processes - never make the same review twice. The
 * claim also writes a "started" entry to the schedule's log: if the process
 * stops there, the tutor sees that the slot was begun rather than nothing.
 *
 * A finished failure is retried once, on a later tick and only inside the
 * slot's own window: the retry resumes whatever the failed attempt already
 * made for that slot, so it never becomes a second review. A send only
 * reaches the child when it really happened, and the tutor's notice only
 * goes out once the outcome behind it is on the record.
 */

const EVERY_MS = 5 * 60_000;

type Make = Extract<Decision, { kind: "make" }>;

/** What every outcome of one attempt carries. */
type AttemptBase = Pick<ScheduleEvent, "slot" | "at" | "attempt" | "lessonId">;

export function queued(lesson: Lesson): QueuedReview {
  return {
    id: lesson.id,
    by: lesson.review?.by ?? "tutor",
    createdAt: lesson.createdAt,
    sent: Boolean(lesson.homework?.sentAt),
    done: homeworkDone(lesson.homework),
    setAside: Boolean(lesson.review?.state && lesson.review.state !== "deferred"),
  };
}

/** The entry written when a slot is claimed - the record if the run dies here. */
function started(slot: string, at: string, attempt: number): ScheduleEvent {
  return {
    slot,
    at,
    outcome: "failed",
    attempt,
    pending: true,
    reason: "Started but not finished - if this entry stays, the run stopped before it finished.",
  };
}

/**
 * Claim a slot that is about to be made. Under the lock: a first attempt is
 * only possible while the slot is new, and the one retry only straight after
 * the failed first attempt - so a second tick, or a second server, gets
 * nothing.
 */
async function claimMake(studentId: string, d: Make, at: string): Promise<boolean> {
  let claimed = false;
  await updateStudent(studentId, (s) => {
    const schedule = s.schedule;
    if (!schedule) return null;
    if (d.attempt === 1) {
      if (schedule.lastSlot && schedule.lastSlot >= d.slot.key) return null;
    } else {
      const last = schedule.log?.at(-1);
      if (schedule.lastSlot !== d.slot.key) return null;
      if (!last || last.slot !== d.slot.key || last.outcome !== "failed" || last.pending || last.deleted) return null;
      if ((last.attempt ?? 1) + 1 !== d.attempt) return null;
    }
    claimed = true;
    return { schedule: logged(schedule, started(d.slot.key, at, d.attempt)) };
  });
  return claimed;
}

/** A slot that needs no work (skipped or deferred): claimed and written in one go. */
async function recordSlot(studentId: string, slotKey: string, e: ScheduleEvent): Promise<boolean> {
  let claimed = false;
  await updateStudent(studentId, (s) => {
    if (!s.schedule || (s.schedule.lastSlot && s.schedule.lastSlot >= slotKey)) return null;
    claimed = true;
    return { schedule: logged(s.schedule, e) };
  });
  return claimed;
}

/**
 * The review the failed attempt for this slot already made, if any. Found by
 * the slot on the review itself, so a run cut off between creating the review
 * and sending it resumes that one - never a second review.
 */
async function madeFor(studentId: string, slot: string): Promise<Lesson | undefined> {
  return (await listLessons(studentId)).find((l) => l.review?.slot === slot);
}

/**
 * Take a made review as far as it goes: build its games if they are missing,
 * send it in auto mode, or leave it for the tutor to check. Never sends what
 * the tutor set aside or took back, and never builds a second review.
 */
async function finish(
  student: Student,
  effective: EffectiveSchedule,
  base: AttemptBase,
  lesson: Lesson,
): Promise<ScheduleEvent> {
  const state = lesson.review?.state;
  if (state === "skipped" || state === "archived") {
    return { ...base, outcome: "skipped", reason: "Set aside by the tutor, so the retry left it alone." };
  }
  // Already out: the send really happened; record it, send nothing more.
  if (lesson.homework?.sentAt) {
    return { ...base, outcome: "sent", reason: "Made from the newest results and sent." };
  }
  // Taken back by the tutor: a retry must never send what they cancelled.
  if (lesson.homework?.takenBackAt) {
    return { ...base, outcome: "failed", reason: "Taken back by the tutor, so the retry did not send it." };
  }
  if (!lesson.homework?.exercises?.length) {
    const built = await buildReviewGames(lesson.id, student, lesson.review?.minutes ?? effective.schedule.minutes);
    if (!built) {
      return { ...base, outcome: "failed", reason: "The games could not be built. Open it to try again." };
    }
  }
  // The agency's policy and "I approve practice first" both override "sent by itself".
  if (effective.schedule.mode === "auto") {
    const sent = await updateLesson(lesson.id, (current) => {
      // A Smart Review never carries a Character plan card - nothing to recheck.
      const r = markSent(current, student, true);
      return "error" in r ? null : { homework: r.homework };
    });
    return sent?.homework?.sentAt
      ? { ...base, outcome: "sent", reason: "Made from the newest results and sent." }
      : { ...base, outcome: "failed", reason: "Made, but could not be sent. Open it to send." };
  }
  return {
    ...base,
    outcome: "awaiting_approval",
    reason: "Made from the newest results; waiting for you to check and send.",
  };
}

/** One try at a slot, from the newest results: make (or resume), then send. */
async function attempt(
  student: Student,
  effective: EffectiveSchedule,
  d: Make,
  at: string,
): Promise<ScheduleEvent> {
  const base: AttemptBase = { slot: d.slot.key, at, attempt: d.attempt };
  try {
    const prior = await madeFor(student.id, d.slot.key);
    if (prior) return await finish(student, effective, { ...base, lessonId: prior.id }, prior);

    // Written now, from the newest results - not when the slot was planned.
    const made = await makeSmartReview(student, {
      minutes: effective.schedule.minutes,
      by: "schedule",
      slot: d.slot.key,
    });
    if ("error" in made) return { ...base, outcome: "failed", reason: made.error };
    if (!made.built) {
      return {
        ...base,
        outcome: "failed",
        lessonId: made.lesson.id,
        reason: "The games could not be built. Open it to try again.",
      };
    }
    return await finish(student, effective, { ...base, lessonId: made.lesson.id }, made.lesson);
  } catch (e) {
    console.error("[schedule]", student.id, e);
    return {
      ...base,
      outcome: "failed",
      reason: e instanceof Error ? e.message : "The run stopped before it finished.",
    };
  }
}

/** One learner: decide, claim the slot, act, write down what happened. */
export async function runSchedule(studentId: string, now = Date.now()): Promise<ScheduleEvent | null> {
  const student = await getStudent(studentId);
  if (!student) return null;
  // F17-T05: the record's own tenant, checked again when the job runs. Off by
  // default, so the scheduler behaves exactly as before.
  if (!(await backgroundRecordOpen(student.tutorId))) return null;
  const schedule = student.schedule;
  if (!schedule || student.archivedAt || !(await learningCoreOpenTo(student.tutorId))) return null;
  const reviews = (await listLessons(studentId)).filter((l) => l.review).map(queued);
  // The agency's policy applies as it is read, so a change mid-week reaches the
  // next slot without touching anything already made or sent.
  const effective = effectiveSchedule(schedule, reviews, await getLearningPolicy(), now, student.profile?.learning?.approval);
  const d = decide(effective.schedule, reviews, now);
  if (d.kind === "wait") return null;

  const at = new Date(now).toISOString();
  if (d.kind !== "make") {
    const e: ScheduleEvent = { slot: d.slot.key, at, outcome: d.kind === "skip" ? "skipped" : "deferred", reason: d.reason };
    return (await recordSlot(studentId, d.slot.key, e)) ? e : null;
  }

  if (!(await claimMake(studentId, d, at))) return null;
  const e = await attempt(student, effective, d, at);
  // The outcome replaces the "started" marker, and is written before any
  // notice goes out: what the tutor is told is what is on the record.
  await updateStudent(studentId, (s) => (s.schedule ? { schedule: settled(s.schedule, e) } : null));
  if (e.outcome === "awaiting_approval" && e.lessonId) {
    const lesson = await getLesson(e.lessonId);
    if (lesson) await noticeReviewWaiting(lesson);
  }
  return e;
}

/** Every learner with a schedule on, one at a time - a handful of model calls at most. */
export async function runSchedules(now = Date.now()): Promise<void> {
  const students = (await listStudents()).filter((s) => s.schedule?.enabled && !s.schedule.pausedAt && !s.archivedAt);
  for (const s of students) {
    await runSchedule(s.id, now).catch((e) => console.error("[schedule]", s.id, e));
  }
}

const startedTicker = globalThis as unknown as { __aloudliScheduler?: boolean };

/** Start the ticker, once per server process. */
export function startScheduler(): void {
  if (startedTicker.__aloudliScheduler || process.env.LEARNING_SCHEDULER === "off") return;
  startedTicker.__aloudliScheduler = true;
  let running = false;
  const tick = () => {
    if (running) return;
    running = true;
    void runSchedules()
      .catch((e) => console.error("[schedule]", e))
      .finally(() => (running = false));
  };
  setTimeout(tick, 60_000);
  setInterval(tick, EVERY_MS).unref?.();
}
