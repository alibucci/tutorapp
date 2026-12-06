import { NextResponse } from "next/server";
import { z } from "zod";
import { lessonFor, studentFor } from "@/lib/access";
import { runAutoHomework } from "@/lib/autoHomework";
import { copyBlocked, copyRequest, copyTip } from "@/lib/homeworkCopy";
import { LIMIT, readJson } from "@/lib/http";
import { createLesson, updateLesson } from "@/lib/store";
import { DEFAULT_LANGUAGE } from "@/lib/types";

type Params = { params: Promise<{ id: string }> };

const CopyIn = z.object({ studentId: z.string().min(1).max(80) });

/**
 * Send this homework to another child (F11-T04, D37): a new extra homework
 * of their own, built for them from what this one practised. It is built and
 * sent as any extra homework is (students/[id]/practice); if building fails,
 * it is still there and its page tries again.
 */
export async function POST(request: Request, { params }: Params) {
  const { id } = await params;
  const found = await lessonFor(id);
  if (!found) return NextResponse.json({ error: "No such lesson." }, { status: 404 });
  const body = await readJson(request, LIMIT.small);
  if (body instanceof Response) return body;
  const parsed = CopyIn.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: "Pick a child to send it to." }, { status: 400 });

  const blocked = copyBlocked(found.lesson);
  if (blocked) return NextResponse.json({ error: blocked }, { status: 409 });
  if (parsed.data.studentId === found.student.id) {
    return NextResponse.json({ error: "That is the same child. Use Send on this homework instead." }, { status: 400 });
  }
  const target = await studentFor(parsed.data.studentId);
  if (!target || target.student.archivedAt) {
    return NextResponse.json({ error: "No such student." }, { status: 404 });
  }
  const asked = copyRequest(found.lesson, found.student);
  if (!asked) return NextResponse.json({ error: "This homework does not say what it practises." }, { status: 409 });

  const title = asked.length <= 60 ? asked : `${asked.slice(0, 59)}…`;
  const now = new Date().toISOString();
  const lesson = await createLesson({
    title: title[0].toUpperCase() + title.slice(1),
    kind: "practice",
    request: asked,
    studentId: target.student.id,
    mode: "online",
    capture: "tutor",
    language: found.lesson.language ?? DEFAULT_LANGUAGE,
    startedAt: now,
    endedAt: now,
  });
  await updateLesson(lesson.id, {
    copiedFrom: found.lesson.id,
    homework: { focus: copyTip(found.lesson, found.student, target.student, asked) },
  });
  const result = await runAutoHomework(lesson.id);
  return NextResponse.json({ id: lesson.id, built: result.ok && Boolean(result.value?.exercises?.length) });
}
