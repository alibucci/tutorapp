import { NextResponse } from "next/server";
import { studentFor } from "@/lib/access";
import { cleanDrawnLook } from "@/lib/avatarLook";
import { setStudentLook, setStudentPhoto } from "@/lib/avatars";
import { LIMIT, readForm, readJson } from "@/lib/http";

type Params = { params: Promise<{ id: string }> };

/**
 * A learner's face (FF-003, F01-T14), for their own tutor only.
 * PUT  `{ look }`: a drawn face, or `null` for initials (removes a photo).
 * POST multipart `photo` + `consent=yes`: a photo, only while learner photos
 *      are open for this tutor and with the guardian's permission confirmed.
 */
export async function PUT(request: Request, { params }: Params) {
  const found = await studentFor((await params).id);
  if (!found || found.session.role !== "tutor") return NextResponse.json({ error: "No such student." }, { status: 404 });
  const body = await readJson<{ look?: unknown }>(request, LIMIT.small);
  if (body instanceof Response) return body;
  const look = body.look === null ? null : cleanDrawnLook(body.look);
  if (body.look !== null && !look) return NextResponse.json({ error: "Choose a face." }, { status: 400 });
  await setStudentLook(found.student, look);
  return NextResponse.json({ ok: true });
}

export async function POST(request: Request, { params }: Params) {
  const found = await studentFor((await params).id);
  if (!found || found.session.role !== "tutor") return NextResponse.json({ error: "No such student." }, { status: 404 });
  const form = await readForm(request, LIMIT.upload);
  if (form instanceof Response) return form;
  const photo = form.get("photo");
  if (!(photo instanceof File)) return NextResponse.json({ error: "Choose a photo." }, { status: 400 });
  const done = await setStudentPhoto(found.student, found.session.id, new Uint8Array(await photo.arrayBuffer()), form.get("consent") === "yes");
  if (!done.ok) return NextResponse.json({ error: done.error }, { status: done.status });
  return NextResponse.json({ ok: true });
}
