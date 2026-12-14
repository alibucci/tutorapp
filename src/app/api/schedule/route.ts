import { NextResponse } from "next/server";
import { groupFor, studentFor } from "@/lib/access";
import { LIMIT, readJson } from "@/lib/http";
import { changeSchedule, tutorToday, type ScheduleTarget } from "@/lib/scheduleService";
import { readScheduleOp } from "@/lib/scheduleOps";
import { plansOpenTo } from "@/lib/tutorList";

/**
 * One change to a student's or a saved group's lessons (FF-005): cancel or
 * move one date, add a one-off lesson, change the weekly pattern now or from
 * a date on. `preview: true` answers with the result and any clashes with the
 * tutor's other lessons, and saves nothing. `base` is the schedule's
 * updatedAt the change was prepared against; if it moved on, nothing is saved.
 */
export async function POST(request: Request) {
  const body = await readJson<{ target?: { kind?: unknown; id?: unknown }; op?: unknown; preview?: unknown; base?: unknown; today?: unknown }>(
    request,
    LIMIT.small,
  );
  if (body instanceof Response) return body;
  const kind = body.target?.kind;
  const id = typeof body.target?.id === "string" ? body.target.id : "";
  if ((kind !== "student" && kind !== "group") || !id) {
    return NextResponse.json({ error: "Say whose lessons to change." }, { status: 400 });
  }
  // Ownership through the same doors as the rest of the app; a saved group is a plans feature.
  const owner = kind === "student" ? await studentFor(id) : await groupFor(id);
  if (!owner || (kind === "group" && !(await plansOpenTo(owner.session.id)))) {
    return NextResponse.json({ error: "No such student or group." }, { status: 404 });
  }
  const tutorId = "student" in owner ? owner.student.tutorId : owner.group.tutorId;
  const op = readScheduleOp(body.op);
  if (!op) return NextResponse.json({ error: "That change is not one this page can make." }, { status: 400 });
  const base = body.base === null ? null : typeof body.base === "string" ? body.base : undefined;
  const result = await changeSchedule({
    tutorId,
    target: { kind, id } as ScheduleTarget,
    ops: [op],
    today: tutorToday(body.today),
    ...(base !== undefined && { base }),
    save: body.preview !== true,
  });
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });
  return NextResponse.json(result);
}
