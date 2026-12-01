import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { LIMIT, readJson } from "@/lib/http";
import { getTutor, updateTutor } from "@/lib/store";
import { readTeaching } from "@/lib/teaching";

/**
 * The tutor's own teaching defaults (teaching.ts). Only the signed-in tutor
 * changes their own; nothing else writes here - a wish typed at a build stays
 * with that build.
 */
async function tutorOrNull() {
  const session = await getSession();
  if (session?.role !== "tutor") return null;
  return getTutor(session.id);
}

/** Save the form whole. An emptied form clears the defaults. */
export async function PUT(request: Request) {
  const tutor = await tutorOrNull();
  if (!tutor) return NextResponse.json({ error: "Not allowed." }, { status: 403 });
  const body = await readJson<{ teaching?: unknown }>(request, LIMIT.small);
  if (body instanceof Response) return body;
  const teaching = readTeaching(body.teaching);
  if (teaching === null) {
    return NextResponse.json({ error: "Check the boxes: the language is just its name, and the homework size one of the choices." }, { status: 400 });
  }
  const saved = await updateTutor(tutor.id, { teaching });
  return NextResponse.json({ teaching: saved?.teaching ?? null });
}

/** Clear them: lessons and homework go back to the platform's own way. */
export async function DELETE() {
  const tutor = await tutorOrNull();
  if (!tutor) return NextResponse.json({ error: "Not allowed." }, { status: 403 });
  await updateTutor(tutor.id, { teaching: undefined });
  return NextResponse.json({ teaching: null });
}
