import { NextResponse } from "next/server";
import { shareResourceWithAgency, unshareResourceAs } from "@/lib/agencyResources";
import { resourceTutor } from "@/lib/resourceAccess";

type Params = { params: Promise<{ id: string }> };

/**
 * Sharing one resource with the tutor's agency (F17-T04).
 *
 * POST   share the owner's own resource with the owner's open agency.
 * DELETE revoke it: the owner, that agency's admin, or the superadmin.
 *
 * The feature flag and every tenant check live in agencyResources.ts; while
 * AGENCY_TENANTS is off both answer 404, exactly like a route that does not
 * exist. Revocation never rewrites a lesson that already used the resource.
 */
export async function POST(_request: Request, { params }: Params) {
  const session = await resourceTutor();
  if (!session) return NextResponse.json({ error: "No such resource." }, { status: 404 });
  const { id } = await params;
  const shared = await shareResourceWithAgency(session, id);
  if ("error" in shared) return NextResponse.json({ error: shared.error }, { status: shared.status });
  return NextResponse.json({ ok: true });
}

export async function DELETE(_request: Request, { params }: Params) {
  const session = await resourceTutor();
  if (!session) return NextResponse.json({ error: "No such resource." }, { status: 404 });
  const { id } = await params;
  const unshared = await unshareResourceAs(session, id);
  if ("error" in unshared) return NextResponse.json({ error: unshared.error }, { status: unshared.status });
  return NextResponse.json({ ok: true });
}
