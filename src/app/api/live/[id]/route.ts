import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { LIMIT, readJson } from "@/lib/http";
import { advanceCheck, admitStudent, closeSession, getLiveSession, hideReveal, removeStudent, revealCurrent } from "@/lib/liveSessions";

type Params = { params: Promise<{ id: string }> };

/**
 * The tutor's controls for one live session (F05-T03): put a check in front
 * of the class, reveal or hide its answer, let a waiting child in, remove
 * one, or end the lesson. Only the tutor the session belongs to can reach it;
 * another tutor's session is a 404, exactly like a session that does not
 * exist.
 */
export async function PATCH(request: Request, { params }: Params) {
  const { id } = await params;
  const session = await getSession();
  if (session?.role !== "tutor") return NextResponse.json({ error: "Not found." }, { status: 404 });
  const live = await getLiveSession(id);
  if (!live || live.tutorId !== session.id) return NextResponse.json({ error: "Not found." }, { status: 404 });

  const body = await readJson<{ action?: unknown; checkId?: unknown; studentId?: unknown }>(request, LIMIT.small);
  if (body instanceof Response) return body;

  if (body.action === "advance") {
    if (typeof body.checkId !== "string") {
      return NextResponse.json({ error: "Choose an activity." }, { status: 400 });
    }
    const done = await advanceCheck(id, body.checkId);
    return done.ok
      ? NextResponse.json({ ok: true, rev: done.session.rev, currentCheckId: done.session.currentCheckId })
      : NextResponse.json({ error: done.error }, { status: done.status });
  }
  if (body.action === "reveal" || body.action === "hide") {
    // No checkId: reveal means the check in front of the class, never another.
    const done = body.action === "reveal" ? await revealCurrent(id) : await hideReveal(id);
    return done.ok
      ? NextResponse.json({ ok: true, rev: done.session.rev, revealedCheckId: done.session.revealedCheckId })
      : NextResponse.json({ error: done.error }, { status: done.status });
  }
  if (body.action === "close") {
    const done = await closeSession(id);
    return done.ok
      ? NextResponse.json({ ok: true, rev: done.session.rev, closed: true })
      : NextResponse.json({ error: done.error }, { status: done.status });
  }
  if (body.action === "admit" || body.action === "remove") {
    if (typeof body.studentId !== "string") {
      return NextResponse.json({ error: "Choose a child." }, { status: 400 });
    }
    const done = body.action === "admit" ? await admitStudent(id, body.studentId) : await removeStudent(id, body.studentId);
    return done.ok
      ? NextResponse.json({ ok: true, rev: done.session.rev })
      : NextResponse.json({ error: done.error }, { status: done.status });
  }
  return NextResponse.json({ error: "Unknown action." }, { status: 400 });
}
