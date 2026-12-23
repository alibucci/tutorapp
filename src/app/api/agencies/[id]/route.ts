import { NextResponse } from "next/server";
import {
  agencyReadDoor,
  agencyStudents,
  agencyTenantsEnabled,
  archiveAgencyAs,
  attachTutorToAgency,
  detachTutorFromAgency,
  renameAgencyAs,
  setTutorAgencyRole,
  type Denied,
} from "@/lib/agency";
import { getSession, notAdminMessage } from "@/lib/auth";
import { LIMIT, readJson } from "@/lib/http";
import { listTutors } from "@/lib/store";
import type { Tutor } from "@/lib/types";

type Params = { params: Promise<{ id: string }> };

/** Inert until Alibi opens AGENCY_TENANTS: the route reads as if it were not there. */
function hidden() {
  return NextResponse.json({ error: "Not found." }, { status: 404 });
}

function failure(result: Denied) {
  return NextResponse.json({ error: result.error }, { status: result.status });
}

/** Never let a hash off the server (GET above already keeps to this shape). */
function safeTutor(t: Tutor) {
  return { id: t.id, name: t.name, email: t.email, active: t.active, agencyRole: t.agencyRole };
}

/**
 * One agency, its roster and its active students - the only shape in which
 * one tenant's records leave the server. The superadmin sees every agency; an
 * agency admin only their own, and a member not even that. Nothing here reads
 * another tenant's list: the roster is filtered by `agencyId`, and the
 * students by the tutors on it.
 */
export async function GET(_request: Request, { params }: Params) {
  if (!agencyTenantsEnabled()) return hidden();
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Not allowed." }, { status: 403 });

  const { id } = await params;
  const door = await agencyReadDoor(session, id);
  if (!("ok" in door)) return NextResponse.json({ error: door.error }, { status: door.status });
  const agency = door.agency;

  const tutors = (await listTutors()).filter((t) => t.agencyId === id);
  const students = await agencyStudents(id);

  return NextResponse.json({
    ...agency,
    tutors: tutors.map((t) => ({
      id: t.id,
      name: t.name,
      email: t.email,
      active: t.active,
      agencyRole: t.agencyRole,
    })),
    // A student inherits the tenant through their tutor: no student record
    // carries an agencyId of its own.
    students: students.map((s) => ({ id: s.id, name: s.name, tutorId: s.tutorId })),
  });
}

/**
 * Superadmin only: rename, archive, attach/detach a tutor, set or clear the
 * tutor's agency role. An agency admin moves students through
 * /api/agencies/[id]/move; they do not rename, archive or re-staff the agency.
 */
export async function PATCH(request: Request, { params }: Params) {
  if (!agencyTenantsEnabled()) return hidden();
  const session = await getSession();
  if (session?.role !== "admin") {
    return NextResponse.json({ error: notAdminMessage(session) }, { status: 403 });
  }

  const { id } = await params;
  const body = await readJson<{
    name?: unknown;
    archived?: unknown;
    tutorId?: unknown;
    attach?: unknown;
    agencyRole?: unknown;
  }>(request, LIMIT.small);
  if (body instanceof Response) return body;

  if (body.name !== undefined) {
    const result = await renameAgencyAs(session, id, body.name);
    return "error" in result ? failure(result) : NextResponse.json(result.agency);
  }

  if (body.archived !== undefined) {
    if (body.archived !== true) {
      return NextResponse.json({ error: "An archived agency stays archived." }, { status: 400 });
    }
    const result = await archiveAgencyAs(session, id);
    return "error" in result ? failure(result) : NextResponse.json(result.agency);
  }

  if (typeof body.tutorId === "string") {
    if (body.attach === false) {
      const result = await detachTutorFromAgency(session, id, body.tutorId);
      return "error" in result ? failure(result) : NextResponse.json(safeTutor(result.tutor));
    }
    if (body.agencyRole !== undefined && body.attach !== true) {
      const result = await setTutorAgencyRole(session, id, body.tutorId, body.agencyRole);
      return "error" in result ? failure(result) : NextResponse.json(safeTutor(result.tutor));
    }
    const result = await attachTutorToAgency(session, id, body.tutorId, body.agencyRole);
    if ("error" in result) return failure(result);
    // `invite`, shown once: a reissued link the administrator must pass on,
    // same as a new tutor's (see POST /api/tutors) - the one already sent
    // stopped working the moment this one was issued.
    return NextResponse.json(result.invite ? { ...safeTutor(result.tutor), invite: result.invite } : safeTutor(result.tutor));
  }

  return NextResponse.json({ error: "Nothing to change." }, { status: 400 });
}
