import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { applyCopilotProposal, decideCopilotProposal } from "@/lib/copilot/approval";
import { LIMIT, readJson } from "@/lib/http";
import { copilotOpenTo } from "@/lib/tutorList";

export const dynamic = "force-dynamic";

/**
 * Apply or put away a stored copilot proposal (F07-T05).
 *
 * Nothing is applied by the turn that prepared it: this route is the tutor's
 * decision, and the decision is re-checked in approval.ts - the signed-in
 * tutor's ownership of the plan and its student, both pilots, the registered
 * action, the base revision the preview was read from, and one apply per
 * proposal. A stale proposal is a 409 with nothing written; the body's
 * `state` tells the card to offer a fresh preview instead of overwriting.
 *
 * There is no send, publish or delete here: those kinds are registered as
 * refused and have no execution path.
 */
export async function POST(request: Request) {
  const session = await getSession();
  if (session?.role !== "tutor") {
    return NextResponse.json({ error: "Not found." }, { status: 404 });
  }
  if (!(await copilotOpenTo(session.id))) {
    return NextResponse.json({ error: "Not found." }, { status: 404 });
  }

  const body = await readJson<{
    action?: unknown;
    planId?: unknown;
    proposalId?: unknown;
    draftId?: unknown;
    idempotencyKey?: unknown;
  }>(request, LIMIT.small);
  if (body instanceof Response) return body;
  const planId = typeof body.planId === "string" ? body.planId.trim() : "";
  // draftId is the F07-T03 name for the same stored proposal.
  const proposalId =
    typeof body.proposalId === "string"
      ? body.proposalId.trim()
      : typeof body.draftId === "string"
        ? body.draftId.trim()
        : "";
  const idempotencyKey = typeof body.idempotencyKey === "string" ? body.idempotencyKey.trim() : undefined;
  if (!planId || !proposalId) return NextResponse.json({ error: "Say which proposal." }, { status: 400 });

  if (body.action === "apply" || body.action === "keep") {
    const applied = await applyCopilotProposal({
      tutorId: session.id,
      planId,
      proposalId,
      ...(idempotencyKey && { idempotencyKey }),
    });
    if (!applied.ok) {
      return NextResponse.json(
        { error: applied.error, ...(applied.state && { state: applied.state }) },
        { status: applied.status },
      );
    }
    return NextResponse.json({
      ok: true,
      planId,
      ...(applied.cardId && { cardId: applied.cardId }),
      ...(applied.already && { already: true }),
    });
  }
  if (body.action === "discard" || body.action === "reject") {
    const decided = await decideCopilotProposal({
      tutorId: session.id,
      planId,
      proposalId,
      decision: body.action === "reject" ? "reject" : "discard",
    });
    if (!decided.ok) {
      return NextResponse.json(
        { error: decided.error, ...(decided.state && { state: decided.state }) },
        { status: decided.status },
      );
    }
    return NextResponse.json({ ok: true });
  }
  return NextResponse.json({ error: "Apply or discard." }, { status: 400 });
}
