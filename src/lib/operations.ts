import { assignmentOf } from "./assignment";
import { attendanceHolds } from "./attendance";
import { homeworkDone, sendsItself } from "./homework";
import { tabHref } from "./studentPage";
import type { Lesson, ParentReport, Student } from "./types";

/**
 * The dashboard's one list of what needs the tutor today (F14-T04).
 *
 * A read model, like assignment.ts: every row is worked out from fields the
 * records already keep - a lesson's homework and review, the schedule's log, a
 * report's approval - so nothing here is stored, nothing is migrated, and the
 * tutor's actions still go through the route they always did (the lesson page's
 * homework send) or simply open the page that owns the work (debrief, review,
 * a failed build). A weekly note is never published from here: it opens where
 * the tutor can read it before approving (D35).
 *
 * The order is a product decision (F14-T04): a failure first, then what has
 * been waiting too long, then what is ready to go out, then what waits for an
 * approval. Inside a group the oldest wait comes first, so the thing most
 * overdue is the first thing on the page. Pure, so scripts/operations.test.mjs
 * can hold it to its word.
 */

export type OperationAction = "send" | "open";

/**
 * failed: something did not get made or sent.
 * overdue: it has waited longer than it should.
 * send: it is ready and the tutor has to send it.
 * approval: someone's words wait for the tutor's yes.
 */
export type OperationBucket = "failed" | "overdue" | "send" | "approval";

export type OperationIcon = "homework" | "mic" | "book" | "chat";

export type OperationRow = {
  /** Stable across renders: one row per record, so the same operation is never offered twice. */
  id: string;
  action: OperationAction;
  bucket: OperationBucket;
  /** The icon bubble: a failure or send is a warning, a nudge is the accent colour. */
  tone: "warn" | "accent";
  icon: OperationIcon;
  title: string;
  detail: string;
  /** Where opening the row goes: the record that owns the work. */
  href: string;
  /** When it started waiting. Oldest first inside a bucket. */
  since: string;
  studentId: string;
  lessonId?: string;
  reportId?: string;
  /** What went wrong, when the row is a failure. */
  error?: string;
};

export const DAY = 86_400_000;

/** An unfinished Smart Review only becomes the tutor's business after this long. */
export const REVIEW_STALE_MS = 4 * DAY;

/** A weekly note whose week ended this long ago is overdue, not just waiting. */
export const REPORT_OVERDUE_MS = 7 * DAY;

/** Older than this and a loose end is history, not a to-do. */
export const TODO_WINDOW_MS = 14 * DAY;

/** The schedule's failure is only news this fresh; older ones are history. */
const SCHEDULE_FAILURE_MS = 3 * DAY;

/**
 * A run that was claimed this long ago and never wrote its outcome is one the
 * server stopped under. Well past a tick and any model call, so a run still
 * working is never called a failure.
 */
const SCHEDULE_STARTED_STALE_MS = 30 * 60_000;

/** A schedule paused for two weeks is a loose end, as before. */
const PAUSED_STALE_MS = 14 * DAY;

const WEEK = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });

const at = (iso: string | undefined): number => {
  const t = iso ? Date.parse(iso) : Number.NaN;
  return Number.isFinite(t) ? t : Number.MAX_SAFE_INTEGER;
};

/**
 * Homework that has not gone out, when that needs the tutor: they took it
 * back, it never sent itself because the lesson predates that, or the build or
 * send failed. On its way otherwise - nothing to do.
 */
function notSentRow(lesson: Lesson, name: string, what: string): OperationRow | null {
  const href = `/lesson/${lesson.id}/review?view=homework`;
  // A story is written by the model from a fixed card and read by the tutor
  // before it goes anywhere; it opens rather than sending in one tap.
  const story = Boolean(lesson.module || lesson.planCard?.storyId);
  const action: OperationAction = story ? "open" : "send";
  const sendRow = (detail: string, since: string, id = `lesson:${lesson.id}`): OperationRow => ({
    id,
    action,
    bucket: "send",
    tone: "warn",
    icon: "homework",
    title: `Send ${name} their ${what}`,
    detail: `${lesson.title} · ${detail}`,
    href,
    since,
    studentId: lesson.studentId,
    lessonId: lesson.id,
  });
  const assignment = assignmentOf(lesson);

  if (assignment) {
    const since = assignment.since ?? lesson.createdAt;
    switch (assignment.status) {
      case "failed":
        return failedRow({
          id: `lesson:${lesson.id}`,
          title: `${name}'s ${what} did not go out`,
          detail: `${lesson.title} · try again`,
          href,
          since,
          error: assignment.error,
          studentId: lesson.studentId,
          lessonId: lesson.id,
          icon: "homework",
        });
      // Taken back by the tutor: theirs to send again, never sent by itself.
      case "cancelled":
        return lesson.homework?.takenBackAt ? sendRow("you took it back", lesson.homework.takenBackAt) : null;
      case "ready":
        // It goes out by itself (or is about to): nothing for the tutor.
        if (sendsItself(lesson) && !story) return null;
        return sendRow("check it, then send", since);
      default:
        // Scheduled, sent, started, done: nothing to do here.
        return null;
    }
  }
  // Nothing built at all. This one never sends itself - a story, or a lesson
  // from before homework sent itself - so the tutor makes and sends it on the
  // page. A build already running is shown there as "Preparing…".
  if (!sendsItself(lesson)) return sendRow("check it, then send", lesson.endedAt ?? lesson.createdAt);
  return null;
}

/** A failure row: same shape every time, so "what counts as failed" lives in one place. */
function failedRow(
  input: Pick<OperationRow, "id" | "title" | "detail" | "href" | "since" | "studentId" | "icon"> & {
    error?: string;
    lessonId?: string;
    reportId?: string;
  },
): OperationRow {
  return { ...input, action: "open", bucket: "failed", tone: "warn" };
}

/** A Smart Review that needs the tutor: to be sent, or one that has sat unfinished too long. */
function reviewRow(lesson: Lesson, name: string, now: number): OperationRow | null {
  const review = lesson.review!;
  if (review.state === "skipped" || review.state === "archived") return null;
  const assignment = assignmentOf(lesson);
  if (!assignment || assignment.status === "scheduled") return null;
  const href = `/lesson/${lesson.id}/review?view=homework`;
  const hw = lesson.homework;
  const id = `lesson:${lesson.id}`;
  const title = `${name}'s Smart Review`;
  const since = assignment.since ?? lesson.createdAt;

  if (assignment.status === "failed") {
    return failedRow({
      id,
      title: hw?.exercises?.length ? `${title} did not go out` : `${title} could not be made`,
      detail: `${lesson.title} · try again`,
      href,
      since,
      error: assignment.error,
      studentId: lesson.studentId,
      lessonId: lesson.id,
      icon: "homework",
    });
  }
  // Made but not sent - or taken back: the tutor checks it, then sends it.
  if (assignment.status === "ready" || (assignment.status === "cancelled" && hw?.takenBackAt)) {
    return {
      id,
      action: "open",
      bucket: "approval",
      tone: "warn",
      icon: "homework",
      title: `Check ${name}'s Smart Review`,
      detail: `${lesson.title} · ${review.by === "schedule" ? "made by the schedule" : "your draft"} - send it when it looks right`,
      href,
      since,
      studentId: lesson.studentId,
      lessonId: lesson.id,
    };
  }
  if (assignment.status === "assigned" || assignment.status === "in_progress") {
    if (homeworkDone(hw) || now - Date.parse(hw?.sentAt ?? "") <= REVIEW_STALE_MS) return null;
    return {
      id,
      action: "open",
      bucket: "overdue",
      tone: "accent",
      icon: "homework",
      title: `${name} has not finished a Smart Review`,
      detail: `${lesson.title} · keep it, or archive it so the next one can come`,
      href,
      since: hw?.sentAt ?? since,
      studentId: lesson.studentId,
      lessonId: lesson.id,
    };
  }
  return null;
}

/**
 * One lesson's one row, if it has one. The same precedence the dashboard has
 * always used: a review first, then the preparation steps, then the homework.
 * "One row per lesson" is what keeps the list from offering the same operation
 * twice.
 */
export function lessonOperation(
  lesson: Lesson,
  name: string,
  opts: { isAdult?: boolean; now?: number } = {},
): OperationRow | null {
  const now = opts.now ?? Date.now();
  const base = `/lesson/${lesson.id}`;
  const since = lesson.endedAt ?? lesson.createdAt;

  if (lesson.review) return reviewRow(lesson, name, now);

  // Founder decision (14 Dec 2026): a child marked absent on the group
  // lesson it was split from - homework is held for the tutor to assign by
  // hand, whatever the debrief or summary say, until it is actually sent.
  if (attendanceHolds(lesson) && !lesson.homework?.sentAt) {
    return {
      id: `lesson:${lesson.id}`,
      action: "open",
      bucket: "send",
      tone: "warn",
      icon: "homework",
      title: `Assign ${name}'s homework by hand`,
      detail: `${lesson.title} · marked absent - nothing goes out on its own`,
      href: `${base}/review?view=homework`,
      since,
      studentId: lesson.studentId,
      lessonId: lesson.id,
    };
  }

  if (lesson.kind === "practice") {
    if (lesson.homework?.sentAt) return null;
    return notSentRow(lesson, name, lesson.module ? "story" : "extra homework");
  }

  if (lesson.kind === "intro" && lesson.debrief.length === 0) {
    const begun = lesson.debriefTranscript.length > 0;
    return {
      id: `lesson:${lesson.id}`,
      action: "open",
      bucket: "send",
      tone: "warn",
      icon: "mic",
      title: `${begun ? "Finish" : "Record"} the note about ${name}`,
      detail: begun ? "it was interrupted" : "five short questions",
      href: `${base}/debrief`,
      since,
      studentId: lesson.studentId,
      lessonId: lesson.id,
    };
  }

  if (lesson.startedAt && !lesson.endedAt) {
    return {
      id: `lesson:${lesson.id}`,
      action: "open",
      bucket: "send",
      tone: "warn",
      icon: "mic",
      title: `Finish ${name}'s lesson`,
      detail: `${lesson.title} · it was interrupted`,
      href: base,
      since: lesson.startedAt,
      studentId: lesson.studentId,
      lessonId: lesson.id,
    };
  }

  // Gone on without a debrief and nothing recorded either: the tutor said so,
  // and there is nothing for the app to make (F10-T03).
  if (lesson.debriefSkipped && lesson.debrief.length === 0 && lesson.transcript.length === 0) return null;

  if (lesson.endedAt && lesson.debrief.length === 0 && !lesson.debriefSkipped) {
    const begun = lesson.debriefTranscript.length > 0;
    return {
      id: `lesson:${lesson.id}`,
      action: "open",
      bucket: "send",
      tone: "warn",
      icon: "mic",
      title: `${begun ? "Finish" : "Record"} the debrief for ${name}`,
      detail: `${lesson.title} · ${begun ? "it was interrupted" : "five short prompts"}`,
      href: `${base}/debrief`,
      since,
      studentId: lesson.studentId,
      lessonId: lesson.id,
    };
  }

  if ((lesson.debrief.length > 0 || lesson.debriefSkipped) && !lesson.summary) {
    return {
      id: `lesson:${lesson.id}`,
      action: "open",
      bucket: "send",
      tone: "warn",
      icon: "book",
      title: `Review ${name}'s lesson`,
      detail: `${lesson.title} · the summary writes itself`,
      href: `${base}/review`,
      since,
      studentId: lesson.studentId,
      lessonId: lesson.id,
    };
  }

  if (lesson.summary && !lesson.homework?.sentAt) {
    const todo = notSentRow(lesson, name, "homework");
    if (todo) return todo;
  }

  // An adult has nobody to send it to; the review page hides it for them too.
  if (!opts.isAdult && lesson.parentMessage && !lesson.parentMessage.copiedAt) {
    return {
      id: `lesson:${lesson.id}`,
      action: "open",
      bucket: "send",
      tone: "accent",
      icon: "chat",
      title: `Message ${name}'s parent`,
      detail: `${lesson.title} · ready to copy`,
      href: `${base}/review#parent`,
      since,
      studentId: lesson.studentId,
      lessonId: lesson.id,
    };
  }
  return null;
}

/** Loose ends from the last two weeks, each lesson contributing at most one row. */
export function lessonOperations(
  lessons: Lesson[],
  names: Map<string, string>,
  adults: Set<string>,
  now = Date.now(),
): OperationRow[] {
  const cutoff = now - TODO_WINDOW_MS;
  return lessons
    .filter((l) => Date.parse(l.createdAt) > cutoff)
    .map((l) => lessonOperation(l, names.get(l.studentId) ?? "your student", { isAdult: adults.has(l.studentId), now }))
    .filter((r): r is OperationRow => r !== null);
}

/** A group lesson still on its way to becoming each child's own lesson. */
export function groupOperation(lesson: Lesson): OperationRow | null {
  if (lesson.groupLessonIds) return null;
  const base = `/lesson/${lesson.id}`;
  const row = (title: string, detail: string, href: string): OperationRow => ({
    id: `group:${lesson.id}`,
    action: "open",
    bucket: "send",
    tone: "warn",
    icon: "mic",
    title,
    detail,
    href,
    since: lesson.endedAt ?? lesson.createdAt,
    studentId: lesson.studentId,
    lessonId: lesson.id,
  });
  if (lesson.startedAt && !lesson.endedAt) return row("Finish the group lesson", `${lesson.title} · it was interrupted`, base);
  if (lesson.endedAt && lesson.debrief.length === 0) {
    return row("Record the group debrief", `${lesson.title} · the group, then a few words on each child`, `${base}/debrief`);
  }
  if (lesson.debrief.length > 0) return row("Review learning observations", `${lesson.title} · group lesson`, `${base}/group`);
  return null;
}

/** The next story of a programme that could not be built and sent by itself. */
export function programmeOperation(student: Student): OperationRow | null {
  const programme = student.modules?.christianity;
  if (!programme?.enabled || !programme.failed) return null;
  return failedRow({
    id: `programme:${student.id}`,
    title: `The next story for ${student.name} did not go out`,
    detail: "send it from their page",
    href: `/student/${student.id}`,
    since: programme.failed.at,
    error: programme.failed.error,
    studentId: student.id,
    icon: "book",
  });
}

/** A schedule that could not make a review, has no days, or has been paused a long time. */
export function scheduleOperation(student: Student, now = Date.now()): OperationRow | null {
  const schedule = student.schedule;
  if (!schedule?.enabled || student.archivedAt) return null;
  const href = `/student/${student.id}`;
  const failed = (schedule.log ?? [])
    .filter(
      (e) =>
        e.outcome === "failed" &&
        !e.lessonId &&
        // Deleted on purpose: history, not a failure to chase.
        !e.deleted &&
        // A "started" entry is a run still in flight - or one the server died
        // under. Only the second is a failure worth the tutor's attention.
        (e.pending
          ? now - Date.parse(e.at) > SCHEDULE_STARTED_STALE_MS
          : now - Date.parse(e.at) < SCHEDULE_FAILURE_MS),
    )
    .at(-1);
  if (failed) {
    return failedRow({
      id: `schedule:${student.id}`,
      title: `The schedule could not make ${student.name}'s Smart Review`,
      detail: failed.reason,
      href,
      since: failed.at,
      studentId: student.id,
      icon: "homework",
    });
  }
  if (!schedule.reviewDays.length && schedule.mode !== "manual") {
    return {
      id: `schedule:${student.id}`,
      action: "open",
      bucket: "send",
      tone: "accent",
      icon: "homework",
      title: `${student.name}'s schedule has no days`,
      detail: "pick the days Smart Reviews come",
      href,
      since: student.createdAt,
      studentId: student.id,
    };
  }
  if (schedule.pausedAt && now - Date.parse(schedule.pausedAt) > PAUSED_STALE_MS) {
    return {
      id: `schedule:${student.id}`,
      action: "open",
      bucket: "overdue",
      tone: "accent",
      icon: "homework",
      title: `${student.name}'s schedule has been paused two weeks`,
      detail: "resume it, or switch it off",
      href,
      since: schedule.pausedAt,
      studentId: student.id,
    };
  }
  return null;
}

/**
 * A weekly note written but not yet approved: the parent sees nothing until
 * the tutor reads it and says so (D35). The row therefore opens the note on
 * its own page - it never publishes anything in one tap from here. An
 * approved note whose evidence has since changed is here too, for the
 * revalidation that makes it visible again (F16-T03).
 */
export function reportOperation(report: ParentReport, name: string, now = Date.now(), stale = false): OperationRow | null {
  const approved = Boolean(report.approvedAt);
  if (approved && !stale) return null;
  const weekEnd = Date.parse(`${report.weekEnd}T12:00:00Z`);
  const overdue = Number.isFinite(weekEnd) && now - weekEnd > REPORT_OVERDUE_MS;
  const week = Number.isFinite(weekEnd) ? `week of ${WEEK.format(weekEnd)}` : "this week";
  return {
    id: `report:${report.id}`,
    action: "open",
    bucket: overdue ? "overdue" : "approval",
    tone: overdue ? "accent" : "warn",
    icon: "book",
    title: approved ? `Revalidate ${name}'s weekly note` : `Review and approve ${name}'s weekly note`,
    detail: approved
      ? `${week} · the evidence changed since you approved it · hidden from the parent`
      : `${week} · ${overdue ? "the parent is still waiting" : "not yet visible to the parent"}`,
    href: `${tabHref(report.studentId, "materials")}#report-${report.id}`,
    since: report.generatedAt,
    studentId: report.studentId,
    reportId: report.id,
  };
}

const RANK: Record<OperationBucket, number> = { failed: 0, overdue: 1, send: 2, approval: 3 };

/**
 * The order the tutor works in: failures first, then the most overdue, then
 * what is ready to send, then what waits for approval. One row per operation:
 * a duplicate id is dropped, so the same send or approval is never offered twice.
 */
export function orderOperations(rows: OperationRow[]): OperationRow[] {
  const seen = new Set<string>();
  return rows
    .filter((r) => {
      if (seen.has(r.id)) return false;
      seen.add(r.id);
      return true;
    })
    .sort((a, b) => RANK[a.bucket] - RANK[b.bucket] || at(a.since) - at(b.since) || a.id.localeCompare(b.id));
}
