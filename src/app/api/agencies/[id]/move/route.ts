import { NextResponse } from "next/server";
import { agencyTenantsEnabled, moveStudentWithinAgency } from "@/lib/agency";
import { getSession } from "@/lib/auth";
import { LIMIT, readJson } from "@/lib/http";

type Params = { params: Promise<{ id: string }> };

/** Inert until Alibi opens AGENCY_TENANTS: the route reads as if it were not there. */
function hidden() {
  return NextResponse.json({ error: "Not found." }, { status: 404 });
}

/**
 * Move one student between two tutors of the agency in the URL. The
 * superadmin or that agency's admin may do it; another tenant's student or
 * tutor is a 404, and a changed `fromTutorId` is a 409 with nothing written.
 */
export async function POST(request: Request, { params }: Params) {
  if (!agencyTenantsEnabled()) return hidden();
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Not allowed." }, { status: 403 });

  const { id } = await params;
  const body = await readJson<{ studentId?: unknown; fromTutorId?: unknown; toTutorId?: unknown }>(
    request,
    LIMIT.small,
  );
  if (body instanceof Response) return body;

  if ([body.studentId, body.fromTutorId, body.toTutorId].some((v) => typeof v !== "string")) {
    return NextResponse.json({ error: "A student and both tutors are required." }, { status: 400 });
  }

  const result = await moveStudentWithinAgency(session, {
    agencyId: id,
    studentId: body.studentId as string,
    fromTutorId: body.fromTutorId as string,
    toTutorId: body.toTutorId as string,
  });
  if ("error" in result) return NextResponse.json({ error: result.error }, { status: result.status });
  return NextResponse.json({
    student: result.student,
    fromTutorId: body.fromTutorId,
    toTutorId: body.toTutorId,
  });
}
