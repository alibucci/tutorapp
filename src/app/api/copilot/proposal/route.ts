import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { discardCopilotDraft, keepCopilotDraft } from "@/lib/copilot/actions";
import { LIMIT, readJson } from "@/lib/http";
import { planFor } from "@/lib/plans";
import { copilotOpenTo } from "@/lib/tutorList";

export const dynamic = "force-dynamic";

/**
 * Keep or discard the lesson the copilot drafted (F07-T03).
 *
 * A draft is held on the plan record, not on the board: keeping it is the
 * plan's own save (the same one every card is added through), and discarding
 * it forgets a record that was never a lesson. There is no send, publish or
 * delete here. Behind the copilot pilot and the lesson-plan pilot, like every
 * other copilot action; a plan that is not the signed-in tutor's is "not
 * found".
 */
export async function POST(request: Request) {
  const session = await getSession();
  if (session?.role !== "tutor") {
    return NextResponse.json({ error: "Not found." }, { status: 404 });
  }
  if (!(await copilotOpenTo(session.id))) {
    return NextResponse.json({ error: "Not found." }, { status: 404 });
  }

  const body = await readJson<{ action?: unknown; planId?: unknown; draftId?: unknown }>(request, LIMIT.small);
  if (body instanceof Response) return body;
  const planId = typeof body.planId === "string" ? body.planId.trim() : "";
  const draftId = typeof body.draftId === "string" ? body.draftId.trim() : "";
  if (!planId || !draftId) return NextResponse.json({ error: "Say which draft." }, { status: 400 });

  // planFor is the lesson-plan pilot's own gate and ownership check.
  const found = await planFor(planId);
  if (!found || found.session.id !== session.id) {
    return NextResponse.json({ error: "Not found." }, { status: 404 });
  }

  if (body.action === "keep") {
    const kept = await keepCopilotDraft({ tutorId: session.id, planId, draftId });
    if (!kept.ok) return NextResponse.json({ error: kept.error }, { status: kept.status });
    return NextResponse.json({ ok: true, planId, cardId: kept.cardId, ...(kept.already && { already: true }) });
  }
  if (body.action === "discard") {
    const dropped = await discardCopilotDraft({ tutorId: session.id, planId, draftId });
    if (!dropped.ok) {
      return NextResponse.json({ error: dropped.error }, { status: dropped.status ?? 404 });
    }
    return NextResponse.json({ ok: true });
  }
  return NextResponse.json({ error: "Keep or discard." }, { status: 400 });
}
