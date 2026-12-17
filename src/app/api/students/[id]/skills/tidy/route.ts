import { NextResponse } from "next/server";
import { failureStatus } from "@/lib/billingGuard";
import { studentFor } from "@/lib/access";
import { LIMIT, readJson } from "@/lib/http";
import { MergeGroupsIn, applyMemoryWrite, tutorActor } from "@/lib/memoryPolicy";
import { proposeMerges } from "@/lib/skills";
import { updateStudent } from "@/lib/store";
import { learningCoreOpenTo } from "@/lib/tutorList";

type Params = { params: Promise<{ id: string }> };

async function open(id: string) {
  const found = await studentFor(id);
  if (!found || found.student.archivedAt) return null;
  return (await learningCoreOpenTo(found.student.tutorId)) ? found : null;
}

/** Which skills look like one. Writes nothing. */
export async function POST(_request: Request, { params }: Params) {
  const found = await open((await params).id);
  if (!found) return NextResponse.json({ error: "No such student." }, { status: 404 });
  try {
    return NextResponse.json({ groups: await proposeMerges(found.student) });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Could not read the skills." }, { status: failureStatus(e) });
  }
}

/**
 * The groups the tutor ticked, merged. Nothing is lost (mergeSkills), and
 * the merge goes in the change log with the names it had (memoryPolicy.ts).
 */
export async function PUT(request: Request, { params }: Params) {
  const found = await open((await params).id);
  if (!found) return NextResponse.json({ error: "No such student." }, { status: 404 });
  const raw = await readJson<unknown>(request, LIMIT.medium);
  if (raw instanceof Response) return raw;
  const parsed = MergeGroupsIn.safeParse(raw);
  if (!parsed.success) return NextResponse.json({ error: "Check the groups." }, { status: 400 });
  let refused: string | undefined;
  const saved = await updateStudent(found.student.id, (current) => {
    const result = applyMemoryWrite(current, { kind: "skill_merge", groups: parsed.data.groups }, tutorActor(found.session, "accepted"));
    if (result.outcome === "refused") refused = result.reason;
    return result.patch;
  });
  if (refused) return NextResponse.json({ error: refused }, { status: 403 });
  return NextResponse.json({ skills: saved?.skills ?? [] });
}
