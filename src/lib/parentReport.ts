import { randomUUID } from "crypto";
import { z } from "zod";
import { MODEL, complete } from "./llm";
import { describeForFamily, forWeeklyNote } from "./learningOutputs";
import { NAME_STAND_IN, maskName, unmaskNameDeep } from "./redact";
import { reportEvidence } from "./reportApproval";
import type { Lesson, ParentReport, Student } from "./types";

/** The lessons handed in are already this week's (lessonsInWeek): count all of their homework. */
const EARLIEST = "1970-01-01T00:00:00.000Z";

const BodySchema = z.object({
  trajectory: z
    .string()
    .describe(
      "Two or three sentences on what moved this week. This is the question the parent is actually asking.",
    ),
  strengths: z
    .array(z.string())
    .describe(
      "What this child is genuinely good at - stable strengths, not this week's wins",
    ),
  wins: z.array(z.string()).describe("What the child can now do that they could not before"),
  working: z.array(z.string()).describe("What is being worked on, framed as in progress"),
  atHome: z
    .array(z.string())
    .describe("One to three specific things a parent can do, never 'practise more'"),
});

const SYSTEM = `You write a short weekly note from a tutor to a parent about
their child.

The parent's real question is not "what is wrong with my child" - it is "is this
working, and is my money well spent". Answer that question first, honestly.

Rules:
- Lead with movement. What changed this week, in plain language a parent
  understands without knowing the curriculum.
- Name strengths explicitly. A parent wants to know what their child is good at,
  not only what is being fixed. Strengths are stable traits shown over several
  lessons - "explains their reasoning clearly", "spots patterns quickly" - not a
  restatement of this week's wins. Leave the list empty rather than inventing
  one.
- Be honest about difficulty, but describe it as work in progress, never as a
  deficiency in the child. "Still working out how to..." not "cannot" or "is
  weak at". The parent should finish this section knowing exactly where the gaps
  are - vagueness is not kindness - but never reading a verdict on the child.
- Never label the child. No "struggling student", no ability judgements, no
  comparison to other children or to a grade level.
- A week with little progress is a real outcome. Say so plainly and say what the
  plan is. Do not manufacture progress that the evidence does not show.
- The at-home items must be specific and finishable in a few minutes. "Ask them
  to explain how they got the answer" beats "practise more".
- No jargon, no bullet-point padding, no praise inflation. A parent can tell.

Where the lesson recorded the child as well as the tutor, one short quote of
something the child said is worth more than a paragraph of description - a
parent recognises their own child's words. Use at most one, and only where it
shows something real. Never quote a mistake to embarrass; quote understanding
arriving.

Do not state anything the recording does not support.

This is a draft. The tutor reads and edits it before the parent ever sees it.`;

/**
 * The week for the prompt. Where the child stands comes from the shared
 * analytics' family slice (learningOutputs.ts forWeeklyNote): states in
 * plain words, with homework completion on its own line, and nothing the
 * family should not see - no tutor notes, no mistakes word for word, nothing
 * about other children.
 */
export function renderWeek(lessons: Lesson[], student: Student): string {
  const bodies = lessons
    .map((lesson, i) => {
      const summary = lesson.summary;
      return [
        `--- Lesson ${i + 1}: ${lesson.title} (${lesson.createdAt.slice(0, 10)}) ---`,
        summary
          ? JSON.stringify(summary, null, 2)
          : "(no summary generated for this lesson)",
      ].join("\n");
    })
    .join("\n\n");

  const topics = student.skills.length ? describeForFamily(forWeeklyNote(student, lessons, { since: EARLIEST })) : "(no topics tracked yet)";

  return [
    "=== WHERE THE STUDENT STANDS NOW ===",
    topics,
    "",
    "=== LESSONS THIS WEEK ===",
    bodies || "(no lessons this week)",
  ].join("\n");
}

/**
 * Which calendar week a lesson belongs to, in one fixed timezone.
 *
 * This used to read the server clock, so the answer depended on where the
 * process happened to run. Hong Kong and Shanghai are both UTC+8, so it would
 * have looked correct right up until someone moved the box, and then weekly
 * notes would have started cutting in the wrong place with no visible cause.
 *
 * Week boundaries are calendar dates, not instants, so everything below works
 * on Y-M-D strings once the timezone has been applied.
 */
export const REPORT_TIMEZONE = process.env.REPORT_TIMEZONE ?? "Asia/Shanghai";

const DATE_IN_ZONE = new Intl.DateTimeFormat("en-CA", {
  timeZone: REPORT_TIMEZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

const WEEKDAY_IN_ZONE = new Intl.DateTimeFormat("en-US", {
  timeZone: REPORT_TIMEZONE,
  weekday: "short",
});

const MONDAY_FIRST = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

/** Shift a plain Y-M-D by whole days, with no timezone in play. */
function shiftDays(ymd: string, days: number): string {
  const [y, m, d] = ymd.split("-").map(Number);
  const moved = new Date(Date.UTC(y, m - 1, d + days));
  return moved.toISOString().slice(0, 10);
}

/** The Monday and Sunday of the week containing `date`, in REPORT_TIMEZONE. */
export function weekBounds(date: Date): { start: string; end: string } {
  const today = DATE_IN_ZONE.format(date);
  const fromMonday = MONDAY_FIRST.indexOf(WEEKDAY_IN_ZONE.format(date));
  const start = shiftDays(today, -fromMonday);
  return { start, end: shiftDays(start, 6) };
}

/** The calendar day a lesson falls on, in the same zone. */
export function lessonDay(createdAt: string): string {
  return DATE_IN_ZONE.format(new Date(createdAt));
}

export function lessonsInWeek(
  lessons: Lesson[],
  start: string,
  end: string,
): Lesson[] {
  return lessons
    .filter((l) => {
      // Extra homework is not a lesson: nothing was taught or recorded.
      if (l.kind === "practice") return false;
      const day = lessonDay(l.createdAt);
      return day >= start && day <= end;
    })
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

export async function draftParentReport(
  student: Student,
  lessons: Lesson[],
  start: string,
  end: string,
): Promise<ParentReport> {
  const parsed = await complete({
    system: SYSTEM,
    // The child's name stays in the app (F01-T12): a stand-in goes to the
    // model and the real name is put back in the draft.
    user: maskName(
      [
        `Child: ${NAME_STAND_IN}`,
        `Week: ${start} to ${end}`,
        `Lessons this week: ${lessons.length}`,
        "",
        renderWeek(lessons, student),
      ].join("\n"),
      student.name,
    ),
    schema: BodySchema,
    schemaName: "ParentReportBody",
    maxTokens: 8000,
    outputLanguage: "English",
  });

  const body = unmaskNameDeep(parsed, student.name);
  const at = new Date().toISOString();
  return {
    id: randomUUID(),
    studentId: student.id,
    weekStart: start,
    weekEnd: end,
    lessonIds: lessons.map((l) => l.id),
    body,
    // The generated text is kept apart from the note itself (F16-T03):
    // later edits are traceable, and changed evidence can make it stale.
    original: body,
    revisions: [{ at, by: "model", kind: "generated", body }],
    evidence: reportEvidence(lessons, student, end, at),
    generatedAt: at,
    model: MODEL,
    editedByTutor: false,
  };
}
