import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { cleanDrawnLook } from "@/lib/avatarLook";
import { setTutorLook, setTutorPhoto } from "@/lib/avatars";
import { LIMIT, readForm, readJson } from "@/lib/http";

/**
 * The signed-in tutor's own face (FF-014).
 * PUT  `{ look }`: a drawn face, or `null` for initials (removes a photo).
 * POST multipart `photo`: their own photo, a JPEG the page made; cleaned of
 *      its metadata before it is kept.
 */
async function tutor() {
  const session = await getSession();
  return session?.role === "tutor" ? session : null;
}

export async function PUT(request: Request) {
  const session = await tutor();
  if (!session) return NextResponse.json({ error: "Not found." }, { status: 404 });
  const body = await readJson<{ look?: unknown }>(request, LIMIT.small);
  if (body instanceof Response) return body;
  const look = body.look === null ? null : cleanDrawnLook(body.look);
  if (body.look !== null && !look) return NextResponse.json({ error: "Choose a face." }, { status: 400 });
  const done = await setTutorLook(session.id, look);
  if (!done.ok) return NextResponse.json({ error: done.error }, { status: done.status });
  return NextResponse.json({ ok: true });
}

export async function POST(request: Request) {
  const session = await tutor();
  if (!session) return NextResponse.json({ error: "Not found." }, { status: 404 });
  const form = await readForm(request, LIMIT.upload);
  if (form instanceof Response) return form;
  const photo = form.get("photo");
  if (!(photo instanceof File)) return NextResponse.json({ error: "Choose a photo." }, { status: 400 });
  const done = await setTutorPhoto(session.id, new Uint8Array(await photo.arrayBuffer()));
  if (!done.ok) return NextResponse.json({ error: done.error }, { status: done.status });
  return NextResponse.json({ ok: true });
}
