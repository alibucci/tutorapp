import { NextResponse } from "next/server";
import { studentFor } from "@/lib/access";
import { LIMIT, readJson } from "@/lib/http";
import { nextMaterialMeta, parseMaterialKey } from "@/lib/materialList";
import { getLesson, getReport, updateLesson, updateReport } from "@/lib/store";
import type { LessonMaterial } from "@/lib/types";

type Params = { params: Promise<{ id: string }> };

/**
 * Rename or archive one of a learner's materials (UI/UX V2, Student
 * Materials, decided by Alibi on 13 Dec 2026). Only the Materials list reads
 * it: the lesson, the homework, the attempts and what the family saw are not
 * touched. The material must be this learner's own, under a tutor who may
 * open them.
 */
export async function PATCH(request: Request, { params }: Params) {
  const { id } = await params;
  const found = await studentFor(id);
  if (!found) return NextResponse.json({ error: "No such student." }, { status: 404 });

  const body = await readJson<{ key?: unknown; title?: unknown; archived?: unknown }>(request, LIMIT.small);
  if (body instanceof Response) return body;
  const target = typeof body.key === "string" ? parseMaterialKey(body.key) : null;
  const title = body.title === null || typeof body.title === "string" ? body.title : undefined;
  const archived = typeof body.archived === "boolean" ? body.archived : undefined;
  if (!target || (title === undefined && archived === undefined)) {
    return NextResponse.json({ error: "Say which material and what to change." }, { status: 400 });
  }
  const at = new Date().toISOString();

  if (target.category === "report") {
    const report = await getReport(target.id);
    if (!report || report.studentId !== id) return NextResponse.json({ error: "No such material." }, { status: 404 });
    const saved = await updateReport(target.id, (r) => ({ materialMeta: nextMaterialMeta(r.materialMeta, { title, archived }, at) }));
    return NextResponse.json({ materialMeta: saved?.materialMeta ?? {} });
  }

  const lesson = await getLesson(target.id);
  // A group lesson is nobody's own material: each child has their split lesson.
  if (!lesson || lesson.studentId !== id || lesson.kind === "group") {
    return NextResponse.json({ error: "No such material." }, { status: 404 });
  }
  const which = target.category as LessonMaterial;
  const saved = await updateLesson(target.id, (l) => ({
    materialMeta: { ...l.materialMeta, [which]: nextMaterialMeta(l.materialMeta?.[which], { title, archived }, at) },
  }));
  return NextResponse.json({ materialMeta: saved?.materialMeta?.[which] ?? {} });
}
