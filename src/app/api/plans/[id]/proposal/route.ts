import { NextResponse } from "next/server";
import { LIMIT, readJson } from "@/lib/http";
import { approveProposal, discardProposal, editProposal, isOpenPlan, planFor } from "@/lib/plans";
import { planEngineOpenTo } from "@/lib/tutorList";

type Params = { params: Promise<{ id: string }> };

/**
 * Approve, discard or change the plan's drafted structure (F08-T02):
 * `{ proposalId, action: "approve" | "discard" }`, or
 * `{ proposalId, action: "edit", goals, milestones, objectives }` with the
 * whole structure as the tutor left it. The id says which draft
 * the tutor looked at: a newer one is never approved by mistake, and
 * approving the same one twice changes nothing the second time.
 */
export async function POST(request: Request, { params }: Params) {
  const found = await planFor((await params).id);
  if (!found || !(await planEngineOpenTo(found.session.id))) {
    return NextResponse.json({ error: "No such plan." }, { status: 404 });
  }
  const body = await readJson<{ proposalId?: unknown; action?: unknown; goals?: unknown; milestones?: unknown; objectives?: unknown }>(
    request,
    LIMIT.medium,
  );
  if (body instanceof Response) return body;
  if (typeof body.proposalId !== "string" || !body.proposalId) {
    return NextResponse.json({ error: "Say which draft." }, { status: 400 });
  }
  if (body.action === "discard") {
    const r = await discardProposal(found.plan.id, body.proposalId);
    if (r.error) return NextResponse.json({ error: r.error }, { status: 409 });
    return NextResponse.json(r.plan);
  }
  if (body.action === "edit") {
    if (!isOpenPlan(found.plan)) {
      return NextResponse.json({ error: "This plan is closed. Restore it first." }, { status: 409 });
    }
    const r = await editProposal(found.plan.id, body.proposalId, body);
    if (r.error) return NextResponse.json({ error: r.error, problems: r.problems }, { status: r.problems ? 400 : 409 });
    return NextResponse.json(r.plan);
  }
  if (body.action !== "approve") return NextResponse.json({ error: "Approve or discard." }, { status: 400 });
  if (!isOpenPlan(found.plan)) {
    return NextResponse.json({ error: "This plan is closed. Restore it first." }, { status: 409 });
  }
  const r = await approveProposal(found.plan.id, body.proposalId);
  if (r.error) return NextResponse.json({ error: r.error }, { status: 409 });
  return NextResponse.json(r.plan);
}
