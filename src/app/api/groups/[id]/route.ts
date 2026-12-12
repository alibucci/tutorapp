import { NextResponse } from "next/server";
import { groupFor } from "@/lib/access";
import { membershipAfter } from "@/lib/groupContext";
import { groupMembers, readGroupName, readGroupObjectives } from "@/lib/groups";
import { LIMIT, readJson } from "@/lib/http";
import { readLessonTimes } from "@/lib/lessonTimes";
import { updateGroup } from "@/lib/store";
import { plansOpenTo } from "@/lib/tutorList";
import type { StudentGroup } from "@/lib/types";

type Params = { params: Promise<{ id: string }> };

async function found(id: string) {
  const result = await groupFor(id);
  if (!result || !(await plansOpenTo(result.session.id))) return null;
  return result;
}

export async function GET(_request: Request, { params }: Params) {
  const result = await found((await params).id);
  if (!result) return NextResponse.json({ error: "No such group." }, { status: 404 });
  return NextResponse.json(result.group);
}

/** Rename, change who is in it or when it meets, archive or restore. */
export async function PATCH(request: Request, { params }: Params) {
  const { id } = await params;
  const result = await found(id);
  if (!result) return NextResponse.json({ error: "No such group." }, { status: 404 });

  const body = await readJson<{ name?: unknown; studentIds?: unknown; archived?: unknown; objectives?: unknown; lessonTimes?: unknown }>(
    request,
    LIMIT.small,
  );
  if (body instanceof Response) return body;

  const patch: Partial<StudentGroup> = {};
  if (body.name !== undefined) {
    const name = readGroupName(body.name);
    if (!name) return NextResponse.json({ error: "Give the group a name." }, { status: 400 });
    patch.name = name;
  }
  if (body.studentIds !== undefined) {
    const members = await groupMembers(result.session, body.studentIds);
    if ("error" in members) return NextResponse.json({ error: members.error }, { status: members.status });
    if (members.students.some((s) => s.tutorId !== result.group.tutorId)) {
      return NextResponse.json({ error: "No such student." }, { status: 404 });
    }
    patch.studentIds = members.students.map((s) => s.id);
  }
  if (body.objectives !== undefined) {
    const objectives = readGroupObjectives(body.objectives);
    if (objectives === null) return NextResponse.json({ error: "Check the shared objectives." }, { status: 400 });
    patch.objectives = objectives;
  }
  const times = readLessonTimes(body.lessonTimes);
  if (times === null) return NextResponse.json({ error: "Check the lesson days and times." }, { status: 400 });
  if (times !== undefined) {
    patch.lessonTimes = times ? { ...times, updatedAt: new Date().toISOString() } : undefined;
  }
  if (typeof body.archived === "boolean") {
    patch.archivedAt = body.archived ? new Date().toISOString() : undefined;
  }
  if (Object.keys(patch).length === 0) {
    return NextResponse.json({ error: "Nothing to change." }, { status: 400 });
  }
  // A change of members is dated, under the group's lock: who left keeps their
  // place in the group's past, and who joined starts from today.
  const next = patch.studentIds;
  return NextResponse.json(
    await updateGroup(id, (current) => (next ? { ...patch, membership: membershipAfter(current, next) } : patch)),
  );
}
