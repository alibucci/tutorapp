import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { getLesson } from "@/lib/store";
import { childState, getLiveSession, studentInLesson } from "@/lib/liveSessions";
import { isOpen } from "@/lib/liveSession";
import { getStudentByKey } from "@/lib/store";

type Params = { params: Promise<{ id: string }> };

/**
 * What a device polling a live session may see (F05-T03), every ~2s.
 *
 * Two viewers, two payloads, never mixed:
 * - the signed-in tutor who owns the session gets the roster and the current
 *   check id;
 * - a child arriving with their own `/s/<key>` link gets ONLY stateFor():
 *   whether they are in and admitted, the current check id, and the revision.
 *   No peers, no names, no answers - not even the class's.
 *
 * `since=<rev>` equal to the current revision is answered 304 with no body,
 * so an idle classroom costs an empty response.
 */
export async function GET(request: Request, { params }: Params) {
  const { id } = await params;
  const live = await getLiveSession(id);
  if (!live) return NextResponse.json({ error: "Not found." }, { status: 404 });

  const url = new URL(request.url);
  const since = url.searchParams.get("since");
  const key = url.searchParams.get("key");

  if (key !== null) {
    const student = await getStudentByKey("studentKey", key);
    if (!student) return new NextResponse(null, { status: 404 });
    const lesson = await getLesson(live.lessonId);
    // A child's key opens only their own lesson, never a peer's or another tutor's.
    if (!lesson || !studentInLesson(lesson, student.id)) return new NextResponse(null, { status: 404 });
    const state = childState(live, student.id);
    if (since !== null && since !== "" && Number(since) === state.rev) return notModified();
    return NextResponse.json(state, { headers: { "Cache-Control": "no-store" } });
  }

  const session = await getSession();
  if (session?.role !== "tutor" || live.tutorId !== session.id) {
    return NextResponse.json({ error: "Not found." }, { status: 404 });
  }
  const now = new Date().toISOString();
  const state = {
    rev: live.rev,
    open: isOpen(live, now),
    status: live.status,
    admission: live.admission,
    ...(live.currentCheckId && { currentCheckId: live.currentCheckId }),
    expiresIn: Math.max(0, Math.round((new Date(live.expiresAt).getTime() - new Date(now).getTime()) / 1000)),
    members: live.members.map((m) => ({
      studentId: m.studentId,
      joinedAt: m.joinedAt,
      ...(m.admittedAt && { admittedAt: m.admittedAt }),
      ...(m.leftAt && { leftAt: m.leftAt }),
    })),
  };
  if (since !== null && since !== "" && Number(since) === state.rev) return notModified();
  return NextResponse.json(state, { headers: { "Cache-Control": "no-store" } });
}

function notModified(): NextResponse {
  return new NextResponse(null, { status: 304, headers: { "Cache-Control": "no-store" } });
}
