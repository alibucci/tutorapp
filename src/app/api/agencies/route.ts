import { NextResponse } from "next/server";
import { agencyTenantsEnabled, createAgencyAs } from "@/lib/agency";
import { getSession, notAdminMessage } from "@/lib/auth";
import { LIMIT, readJson } from "@/lib/http";
import { listAgencies } from "@/lib/store";

/** Inert until Alibi opens AGENCY_TENANTS: the route reads as if it were not there. */
function hidden() {
  return NextResponse.json({ error: "Not found." }, { status: 404 });
}

export async function GET() {
  if (!agencyTenantsEnabled()) return hidden();
  const session = await getSession();
  if (session?.role !== "admin") {
    return NextResponse.json({ error: notAdminMessage(session) }, { status: 403 });
  }
  return NextResponse.json(await listAgencies());
}

export async function POST(request: Request) {
  if (!agencyTenantsEnabled()) return hidden();
  const session = await getSession();
  if (session?.role !== "admin") {
    return NextResponse.json({ error: notAdminMessage(session) }, { status: 403 });
  }

  const body = await readJson<{ name?: unknown }>(request, LIMIT.small);
  if (body instanceof Response) return body;

  const result = await createAgencyAs(session, body.name);
  if ("error" in result) return NextResponse.json({ error: result.error }, { status: result.status });
  return NextResponse.json(result.agency, { status: 201 });
}
