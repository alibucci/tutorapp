import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { LIMIT, readJson } from "@/lib/http";
import { openSession } from "@/lib/liveSessions";
import { learningOpenTo } from "@/lib/tutorList";
import type { SessionMode } from "@/lib/liveSession";

const MODES: readonly SessionMode[] = ["tutor_device", "shared_device", "student_devices"];

/**
 * Open a live lesson session (F05-T03). Only the tutor who owns the lesson,
 * and only while continuous learning is open to them. The response is the
 * session id and the short code the children type; the code expires with the
 * session and is useless without a child's own `/s/<key>` link.
 */
export async function POST(request: Request) {
  const session = await getSession();
  if (session?.role !== "tutor" || !(await learningOpenTo(session.id))) {
    return NextResponse.json({ error: "Not found." }, { status: 404 });
  }
  const body = await readJson<{ lessonId?: unknown; mode?: unknown; admission?: unknown }>(request, LIMIT.small);
  if (body instanceof Response) return body;
  if (typeof body.lessonId !== "string") {
    return NextResponse.json({ error: "Choose a lesson." }, { status: 400 });
  }
  const mode = MODES.includes(body.mode as SessionMode) ? (body.mode as SessionMode) : undefined;
  const admission = body.admission === "code" || body.admission === "admit" ? body.admission : undefined;

  const opened = await openSession(session.id, body.lessonId, { ...(mode && { mode }), ...(admission && { admission }) });
  if (!opened.ok) return NextResponse.json({ error: opened.error }, { status: opened.status });
  return NextResponse.json({ id: opened.session.id, joinCode: opened.session.joinCode });
}
