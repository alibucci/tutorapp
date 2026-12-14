import { NextResponse } from "next/server";
import { LIMIT, readJson } from "@/lib/http";
import { resourceTutor } from "@/lib/resourceAccess";
import { discoverMaterials, learnerContext } from "@/lib/resourceDiscovery";

/**
 * Find materials (FF-008): `{ q, studentId? }` ->
 * `{ query, resources, lessons, next? }`. Only the signed-in tutor's own
 * resources and lessons and what their agency shares with them are searched;
 * a learner id that is not theirs is "not found". No model is called and no
 * resource text is sent anywhere: the answer carries titles, reasons and
 * where the match is, never the text itself.
 */
export async function POST(request: Request) {
  const session = await resourceTutor();
  if (!session) return NextResponse.json({ error: "Not found." }, { status: 404 });
  const body = await readJson<{ q?: unknown; studentId?: unknown }>(request, LIMIT.small);
  if (body instanceof Response) return body;
  const q = typeof body.q === "string" ? body.q.trim() : "";
  if (!q) return NextResponse.json({ error: "Say what you are looking for." }, { status: 400 });

  let learner: Awaited<ReturnType<typeof learnerContext>> = null;
  if (typeof body.studentId === "string" && body.studentId) {
    learner = await learnerContext(session.id, body.studentId);
    if (!learner) return NextResponse.json({ error: "No such student." }, { status: 404 });
  }
  const found = await discoverMaterials(session.id, {
    text: q,
    ...(learner?.level && { level: learner.level }),
    ...(learner?.age && { age: learner.age }),
    ...(learner && { scope: learner.scope }),
  });
  return NextResponse.json({ ...found, ...(learner?.next && { next: learner.next }) });
}
