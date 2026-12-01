import { NextResponse } from "next/server";
import { studentFor } from "@/lib/access";
import { LIMIT, readJson } from "@/lib/http";
import { updateStudent } from "@/lib/store";
import { readTeaching } from "@/lib/teaching";

type Params = { params: Promise<{ id: string }> };

/**
 * The tutor's teaching defaults changed for this learner only. Saved on its
 * own route so the profile and programme forms never overwrite it, and it
 * never touches the tutor's defaults themselves.
 */
export async function PUT(request: Request, { params }: Params) {
  const { id } = await params;
  const found = await studentFor(id);
  if (!found) return NextResponse.json({ error: "No such student." }, { status: 404 });
  const body = await readJson<{ teaching?: unknown }>(request, LIMIT.small);
  if (body instanceof Response) return body;
  const teaching = readTeaching(body.teaching);
  if (teaching === null) {
    return NextResponse.json({ error: "Check the boxes: the language is just its name, and the homework size one of the choices." }, { status: 400 });
  }
  const saved = await updateStudent(id, { teaching });
  return NextResponse.json({ teaching: saved?.teaching ?? null });
}

/** Back to the tutor's defaults for this learner. */
export async function DELETE(_request: Request, { params }: Params) {
  const { id } = await params;
  const found = await studentFor(id);
  if (!found) return NextResponse.json({ error: "No such student." }, { status: 404 });
  await updateStudent(id, { teaching: undefined });
  return NextResponse.json({ teaching: null });
}
