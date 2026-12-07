import { NextResponse } from "next/server";
import { LIMIT, readJson } from "@/lib/http";
import { decideAdaptation, isOpenPlan, planFor, proposeAdaptation } from "@/lib/plans";
import { planEngineOpenTo } from "@/lib/tutorList";

type Params = { params: Promise<{ id: string }> };

/**
 * A suggested change to a live plan, read from the plan checks its lessons
 * already recorded (F08-T04):
 * `{ action: "propose" }` saves a suggestion (nothing else changes; asking
 * again adds no second one), and `{ action: "approve" | "reject",
 * proposalId }` records the tutor's decision. Only approval applies a
 * consequential change, and only to the plan the suggestion was read from -
 * a plan that moved on refuses it as stale. Never a model call.
 */
export async function POST(request: Request, { params }: Params) {
  const found = await planFor((await params).id);
  if (!found || !(await planEngineOpenTo(found.session.id))) {
    return NextResponse.json({ error: "No such plan." }, { status: 404 });
  }
  const body = await readJson<{ action?: unknown; proposalId?: unknown }>(request, LIMIT.small);
  if (body instanceof Response) return body;

  if (body.action === "propose") {
    if (!isOpenPlan(found.plan)) {
      return NextResponse.json({ error: "This plan is closed. Restore it first." }, { status: 409 });
    }
    const r = await proposeAdaptation(found.plan.id);
    if (!r.plan) return NextResponse.json({ error: "No such plan." }, { status: 404 });
    // Nothing to suggest, or the same one already waits: both are a no-op.
    return NextResponse.json({ plan: r.plan, proposal: r.proposal ?? r.existing, existing: Boolean(r.existing) });
  }

  if (body.action !== "approve" && body.action !== "reject") {
    return NextResponse.json({ error: "Propose, approve or reject." }, { status: 400 });
  }
  if (typeof body.proposalId !== "string" || !body.proposalId) {
    return NextResponse.json({ error: "Say which suggestion." }, { status: 400 });
  }
  const r = await decideAdaptation(found.plan.id, body.proposalId, body.action);
  if (r.error) return NextResponse.json({ error: r.error }, { status: 409 });
  return NextResponse.json(r.plan);
}
