import { LIMIT, readJson } from "@/lib/http";
import { NextResponse } from "next/server";
import { cleanAttendance } from "@/lib/attendance";
import { syncAttendanceHolds } from "@/lib/attendanceSync";
import { lessonFor } from "@/lib/access";
import { autoHomeworkAfter } from "@/lib/autoHomework";
import { deleteLessonForever } from "@/lib/deleteRun";
import { recordTaughtEnd } from "@/lib/plans";
import { updateLesson } from "@/lib/store";
import { ATTENDANCE, type Attendance } from "@/lib/types";
import { z } from "zod";

type Params = { params: Promise<{ id: string }> };

/**
 * Only what the recorder legitimately produces.
 *
 * A blanket `Partial<Lesson>` let a client set `capture` directly, which walks
 * straight past the rule that capture is derived from the student's consent on
 * the server. Everything not listed here is decided by the server and cannot be
 * moved from outside.
 */
const Segment = z.object({
  t: z.number().nonnegative(),
  text: z.string().max(4000),
  confidence: z.number().optional(),
  speaker: z.enum(["tutor", "student", "unknown"]).optional(),
  who: z.string().max(40).optional(),
  tag: z.string().max(40).optional(),
});

/**
 * The shape of every writable field, checked. A wrong type used to be stored
 * as sent - a debrief saved as a string broke the lesson's page for good.
 */
const Patch = z
  .object({
    transcript: z.array(Segment).max(5000),
    interruptions: z
      .array(
        z.object({
          at: z.string().max(40),
          kind: z.enum(["page-hidden", "track-muted", "track-ended", "audio-suspended"]),
        }),
      )
      .max(200),
    startedAt: z.iso.datetime(),
    endedAt: z.iso.datetime(),
    recordedMs: z.number().nonnegative().max(24 * 60 * 60 * 1000),
    debrief: z
      .array(
        z.object({
          promptId: z.string().max(40),
          text: z.string().max(4000),
          source: z.enum(["said", "typed", "both", "corrected"]).optional(),
        }),
      )
      // A group of six (the most there can be) asks three questions on each
      // child and one on the group: 19.
      .max(20),
    // The tutor's alone (F10-T03): stored, never sent on.
    privateNote: z.string().max(4000),
    // Who was in a group lesson, by child id (UI/UX V2): the whole map each time.
    attendance: z.record(z.string().max(80), z.enum(ATTENDANCE)),
    debriefTranscript: z.array(Segment).max(1000),
  })
  .partial()
  .strip();

export async function GET(_request: Request, { params }: Params) {
  const { id } = await params;
  const found = await lessonFor(id);
  if (!found) {
    return NextResponse.json({ error: "No such lesson." }, { status: 404 });
  }
  return NextResponse.json(found.lesson);
}

export async function PATCH(request: Request, { params }: Params) {
  const { id } = await params;
  const found = await lessonFor(id);
  if (!found) {
    return NextResponse.json({ error: "No such lesson." }, { status: 404 });
  }

  const parsed = await readJson<Record<string, unknown>>(request, LIMIT.transcript);
  if (parsed instanceof Response) return parsed;
  const body = parsed;
  // A transcript is a record of what was heard, kept alongside the answers.
  // One malformed line in it - a page restored from the phone's memory after
  // a trip to WeChat produced one - used to refuse the whole save, answers
  // and all. Drop the lines that do not fit instead, and keep the rest.
  for (const key of ["transcript", "debriefTranscript"] as const) {
    const list = body[key];
    if (Array.isArray(list)) {
      const kept = list.filter((item) => Segment.safeParse(item).success);
      if (kept.length !== list.length) {
        console.error(`lesson ${id}: dropped ${list.length - kept.length} malformed ${key} line(s)`);
      }
      body[key] = kept;
    }
  }
  const result = Patch.safeParse(body);
  if (!result.success) {
    // Which fields, not what was in them: answers are about a child.
    const where = result.error.issues.map((i) => `${i.path.join(".")} (${i.code})`).slice(0, 5);
    console.error(`lesson ${id}: refused patch -`, where.join(", "));
    return NextResponse.json(
      { error: `That lesson data is not valid: ${where.join(", ")}.` },
      { status: 400 },
    );
  }
  const patch = result.data;

  // The browser's recogniser takes the microphone itself and cannot be handed
  // the gated stream, so in tutor-only mode its transcript contains whatever
  // else was said in the room - including a child whose parents consented to
  // nothing. Refuse to store it.
  if (found.lesson.capture === "tutor") delete patch.transcript;

  // Removed under the retention rule: a phone that kept a copy offline must
  // not bring the words back.
  if (found.lesson.transcriptClearedAt) {
    delete patch.transcript;
    delete patch.debriefTranscript;
  }

  // Attendance belongs to a group lesson, and only to its own children.
  if (patch.attendance) {
    const marks = cleanAttendance(found.lesson, patch.attendance);
    if (marks) patch.attendance = marks as Record<string, Attendance>;
    else delete patch.attendance;
  }

  // When the lesson started is set once. A page that pressed Start again after
  // stopping used to move it to the end of the lesson.
  if (found.lesson.startedAt) delete patch.startedAt;

  // A debrief saved: when, so a summary written before it reads as out of
  // date, and it ends a "went on without one" (F10-T03).
  const lesson = await updateLesson(
    id,
    patch.debrief
      ? { ...patch, debriefAt: new Date().toISOString(), debriefSkipped: undefined }
      : patch,
  );
  // The lesson has ended: slides changed during it are kept as taught too (F10-T02).
  if (lesson && patch.endedAt) await recordTaughtEnd(id);
  // The debrief is in: the summary, the games and sending them follow by
  // themselves, whether or not the tutor opens the review page. Autosaves of
  // the spoken debrief carry only its transcript, so they do not start this.
  if (lesson && patch.debrief?.length) autoHomeworkAfter(id);
  // Attendance corrected after the children's own lessons were made: their
  // absence holds follow it, and a child no longer absent gets homework the
  // usual way.
  if (lesson && patch.attendance) {
    const released = await syncAttendanceHolds(lesson);
    if (released.length) autoHomeworkAfter(...released);
  }
  return NextResponse.json(lesson);
}

/**
 * Delete one lesson for good: its transcript, debrief, summary, homework and
 * pictures, and its traces in the learner's skills, weekly notes and plan
 * (deleteRun.ts). The page asks first; the request must say so too.
 */
export async function DELETE(request: Request, { params }: Params) {
  const { id } = await params;
  const found = await lessonFor(id);
  if (!found) {
    return NextResponse.json({ error: "No such lesson." }, { status: 404 });
  }
  const parsed = await readJson<{ confirm?: unknown }>(request, LIMIT.small);
  if (parsed instanceof Response) return parsed;
  if (parsed.confirm !== true) {
    return NextResponse.json({ error: "Confirm the deletion." }, { status: 400 });
  }
  const counts = await deleteLessonForever(found.lesson, found.session);
  return NextResponse.json({ deleted: true, counts });
}
