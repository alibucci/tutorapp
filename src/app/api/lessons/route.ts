import { LIMIT, readJson } from "@/lib/http";
import { NextResponse } from "next/server";
import { studentFor } from "@/lib/access";
import { getSession } from "@/lib/auth";
import { cardForLesson, linkLesson } from "@/lib/plans";
import { createLesson, getGroup, getPlan, listLessons, listStudents } from "@/lib/store";
import {
  DEFAULT_LANGUAGE,
  LESSON_LANGUAGES,
  type Lesson,
  type LessonMode,
} from "@/lib/types";

/** A second tap of the same launch button, close enough to be the same one. */
const RELAUNCH_WINDOW_MS = 5 * 60 * 1000;

/** What a launch's "is this the same one" signature is made of. */
type RelaunchShape = {
  title: string;
  kind: Lesson["kind"];
  mode: LessonMode;
  language: string;
  planCard: { planId: string; cardId: string } | null;
};

/**
 * An empty lesson an earlier click of this same launch already made: no
 * recording started, nothing said, same student, same title, language,
 * mode, kind and plan card, made moments ago. Reusing it instead of making
 * another is what keeps a doubled tap (or a slow page the tutor tapped
 * again) from doubling the History record - it never touches a lesson
 * that has anything in it, and any actual difference (a different topic,
 * a different language) always gets its own fresh lesson, so teaching the
 * same card again later does too.
 */
export function emptyRelaunchOf(lessons: Lesson[], shape: RelaunchShape, now: number): Lesson | undefined {
  return lessons.find((l) => {
    if (l.kind !== shape.kind || l.mode !== shape.mode || l.language !== shape.language) return false;
    if (l.title.trim().toLowerCase() !== shape.title.trim().toLowerCase()) return false;
    if (l.startedAt || (l.transcript?.length ?? 0) > 0 || (l.debrief?.length ?? 0) > 0) return false;
    if (now - Date.parse(l.createdAt) > RELAUNCH_WINDOW_MS) return false;
    return shape.planCard
      ? l.planCard?.planId === shape.planCard.planId && l.planCard?.cardId === shape.planCard.cardId
      : !l.planCard;
  });
}

/**
 * Serializes the check-then-maybe-create step per launch signature, so two
 * near-simultaneous taps can't both see "nothing to reuse" and each create
 * their own lesson. In-process only, same as autoHomework.ts's job map -
 * right for one server, and the window this closes is a user's own double
 * tap, not a distributed race.
 */
const relaunching: Map<string, Promise<unknown>> = ((globalThis as { __aloudliRelaunching?: Map<string, Promise<unknown>> })
  .__aloudliRelaunching ??= new Map());

function onceRelaunch<T>(key: string, run: () => Promise<T>): Promise<T> {
  const running = relaunching.get(key) as Promise<T> | undefined;
  if (running) return running;
  const job = run().finally(() => relaunching.delete(key));
  relaunching.set(key, job);
  return job;
}

export async function GET(request: Request) {
  const session = await getSession();
  if (!session) {
    return NextResponse.json({ error: "Not allowed." }, { status: 403 });
  }
  const studentId = new URL(request.url).searchParams.get("studentId");
  if (studentId) {
    if (!(await studentFor(studentId))) {
      return NextResponse.json({ error: "No such student." }, { status: 404 });
    }
    return NextResponse.json(await listLessons(studentId));
  }
  // No student named: only the caller's own students' lessons. This used to
  // fall through to every lesson in the system.
  const lessons = await listLessons();
  if (session.role === "admin") return NextResponse.json(lessons);
  const mine = new Set((await listStudents(session.id)).map((s) => s.id));
  return NextResponse.json(lessons.filter((l) => mine.has(l.studentId)));
}

export async function POST(request: Request) {
  const parsed = await readJson<{
    title?: string;
    mode?: LessonMode;
    studentId?: string;
    /** More than one child: a group lesson. */
    studentIds?: string[];
    language?: string;
    kind?: string;
    /** Taught from a lesson plan's card. */
    planCard?: unknown;
    /** A group lesson started from a saved group. */
    studentGroupId?: unknown;
  }>(request, LIMIT.small);
  if (parsed instanceof Response) return parsed;
  const body = parsed;

  if (!body.title?.trim()) {
    return NextResponse.json({ error: "A title is required." }, { status: 400 });
  }
  if (Array.isArray(body.studentIds) && body.studentIds.length > 1) {
    return createGroupLesson(body.title.trim(), body.studentIds, body.language, body.planCard, body.studentGroupId);
  }
  if (!body.studentId) {
    return NextResponse.json({ error: "A student is required." }, { status: 400 });
  }

  const found = await studentFor(body.studentId);
  if (!found) {
    return NextResponse.json({ error: "No such student." }, { status: 404 });
  }
  const { student } = found;
  const planCard =
    body.kind === "intro" ? null : await cardForLesson(student.tutorId, body.planCard, { studentId: student.id });
  if (student.archivedAt) {
    return NextResponse.json(
      { error: "This student is archived. Restore them first." },
      { status: 409 },
    );
  }

  const title = body.title.trim();
  const mode = body.mode === "classroom" ? "classroom" : "online";
  const language = LESSON_LANGUAGES.some((l) => l.tag === body.language) ? body.language! : DEFAULT_LANGUAGE;
  const kind = body.kind === "intro" ? ("intro" as const) : undefined;
  const shape: RelaunchShape = { title, kind, mode, language, planCard: planCard ?? null };
  const relaunchKey = JSON.stringify([body.studentId, shape]);

  const { lesson, reused } = await onceRelaunch(relaunchKey, async () => {
    const existing = emptyRelaunchOf(await listLessons(body.studentId), shape, Date.now());
    if (existing) return { lesson: existing, reused: true };

    const created = await createLesson({
      title,
      mode,
      language,
      // Derived here, never taken from the client: no consent on file means
      // the student is not recorded, whatever the request asks for.
      capture: student.recordingConsent ? "both" : "tutor",
      studentId: body.studentId!,
      // A spoken note about a child nobody has taught yet. Nothing is
      // recorded, so consent does not come into it.
      ...(kind && { kind }),
      ...(planCard && { planCard }),
    });
    if (planCard) await linkLesson(planCard, created.id);
    return { lesson: created, reused: false };
  });

  return NextResponse.json(lesson, { status: reused ? 200 : 201 });
}

/** A few children around one microphone is the most this is meant to read. */
const MAX_GROUP = 6;

/**
 * The saved group a group lesson belongs to, for the group's history: the one
 * the tutor picked, or the one the plan is for. Only this tutor's group, and
 * only when every child taking part is in it now - otherwise the lesson is
 * not that group's, and is linked to none.
 */
async function savedGroupOf(tutorId: string, ids: string[], picked: unknown, planId?: string): Promise<string | undefined> {
  const candidate = typeof picked === "string" && picked ? picked : planId ? (await getPlan(planId))?.groupId : undefined;
  if (!candidate) return undefined;
  const group = await getGroup(candidate);
  if (!group || group.tutorId !== tutorId || group.archivedAt) return undefined;
  return ids.every((id) => group.studentIds.includes(id)) ? group.id : undefined;
}

async function createGroupLesson(title: string, studentIds: string[], language?: string, planRef?: unknown, pickedGroup?: unknown) {
  const ids = [...new Set(studentIds)];
  if (ids.length < 2 || ids.length > MAX_GROUP) {
    return NextResponse.json(
      { error: `A group lesson is for 2 to ${MAX_GROUP} students.` },
      { status: 400 },
    );
  }
  const found = await Promise.all(ids.map((id) => studentFor(String(id))));
  const students = found.map((f) => f?.student);
  if (students.some((s) => !s) || new Set(students.map((s) => s?.tutorId)).size !== 1) {
    return NextResponse.json({ error: "No such student." }, { status: 404 });
  }
  if (students.some((s) => s?.archivedAt)) {
    return NextResponse.json(
      { error: "One of these students is archived. Restore them first." },
      { status: 409 },
    );
  }
  const planCard = await cardForLesson(students[0]!.tutorId, planRef, { studentIds: ids });
  const studentGroupId = await savedGroupOf(students[0]!.tutorId, ids, pickedGroup, planCard?.planId);
  const lesson = await createLesson({
    title,
    kind: "group",
    groupStudentIds: ids,
    ...(studentGroupId && { studentGroupId }),
    studentId: ids[0],
    // One microphone in one room: that is the only way several children's
    // voices are heard at all. Online, echo cancellation removes them.
    mode: "classroom",
    language: LESSON_LANGUAGES.some((l) => l.tag === language) ? language! : DEFAULT_LANGUAGE,
    // The transcript holds every child's words, so every parent has to agree.
    capture: students.every((s) => s?.recordingConsent) ? "both" : "tutor",
    ...(planCard && { planCard }),
  });
  if (planCard) await linkLesson(planCard, lesson.id);
  return NextResponse.json(lesson, { status: 201 });
}
