import { NextResponse } from "next/server";
import { LIMIT, readJson } from "@/lib/http";
import { childState, joinSession } from "@/lib/liveSessions";

type Params = { params: Promise<{ id: string }> };

/**
 * A child joins a live session (F05-T03) with their own link key and the
 * short code. Both are required: the key says who they are, the code says
 * which lesson. The session must belong to their lesson, and an admission
 * session leaves them waiting until the tutor lets them in.
 */
export async function POST(request: Request, { params }: Params) {
  const { id } = await params;
  const body = await readJson<{ key?: unknown; code?: unknown }>(request, LIMIT.small);
  if (body instanceof Response) return body;
  if (typeof body.key !== "string" || typeof body.code !== "string") {
    return NextResponse.json({ error: "Enter the code your tutor gave you." }, { status: 400 });
  }
  const joined = await joinSession(id, body.key, body.code);
  if (!joined.ok) return NextResponse.json({ error: joined.error }, { status: joined.status });
  return NextResponse.json(
    { ok: true, state: await childState(joined.session, joined.member.studentId) },
    { headers: { "Cache-Control": "no-store" } },
  );
}
