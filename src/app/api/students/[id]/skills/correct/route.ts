import { NextResponse } from "next/server";
import { studentFor } from "@/lib/access";
import { LIMIT, readJson } from "@/lib/http";
import { CorrectionIn, applyMemoryWrite, tutorActor, type MemoryWrite, type WriteResult } from "@/lib/memoryPolicy";
import { updateStudent } from "@/lib/store";
import { learningCoreOpenTo } from "@/lib/tutorList";

type Params = { params: Promise<{ id: string }> };

/**
 * The tutor corrects what the memory says about one skill: its status or
 * note, what a mistake was, or a result that should not count. Every one of
 * these keeps the original results (memoryPolicy.ts) and goes in the change
 * log. Same audience as the memory itself: the owning tutor, learning on.
 */
export async function POST(request: Request, { params }: Params) {
  const found = await studentFor((await params).id);
  if (!found || found.student.archivedAt || !(await learningCoreOpenTo(found.student.tutorId))) {
    return NextResponse.json({ error: "No such student." }, { status: 404 });
  }
  const raw = await readJson<unknown>(request, LIMIT.small);
  if (raw instanceof Response) return raw;
  const parsed = CorrectionIn.safeParse(raw);
  if (!parsed.success) return NextResponse.json({ error: "Check the correction." }, { status: 400 });
  const c = parsed.data;
  const write: MemoryWrite =
    c.action === "status"
      ? { kind: "skill_correction", skillId: c.skillId, status: c.status, note: c.note, practice: c.practice, reason: c.reason }
      : c.action === "mistake"
        ? { kind: "mistake_type", skillId: c.skillId, mistake: c.mistake, type: c.type, reason: c.reason }
        : { kind: "evidence_removal", skillId: c.skillId, evidence: c.evidence, reason: c.reason };

  let result: WriteResult | null = null;
  await updateStudent(found.student.id, (current) => {
    const r = applyMemoryWrite(current, write, tutorActor(found.session));
    result = r;
    return r.patch;
  });
  const done = result as WriteResult | null;
  if (!done) return NextResponse.json({ error: "No such student." }, { status: 404 });
  if (done.outcome === "refused") return NextResponse.json({ error: done.reason }, { status: 403 });
  return NextResponse.json({ outcome: done.outcome, ...(done.outcome === "ignored" && { reason: done.reason }) });
}
