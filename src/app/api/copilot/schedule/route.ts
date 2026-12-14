import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { decideScheduleProposal } from "@/lib/copilot/schedule";
import { LIMIT, readJson } from "@/lib/http";

export const dynamic = "force-dynamic";

/**
 * Confirm or discard a schedule change the copilot prepared (FF-001).
 * Body: { conversationId, proposalId, decision: "apply" | "discard" }.
 * The change applied is the one stored on the tutor's own chat, re-checked
 * against the schedule as it is now; nothing in the body is a schedule.
 */
export async function POST(request: Request) {
  const session = await getSession();
  if (session?.role !== "tutor") {
    return NextResponse.json({ error: "Not found." }, { status: 404 });
  }
  const body = await readJson<Record<string, unknown>>(request, LIMIT.small);
  if (body instanceof Response) return body;
  const conversationId = typeof body.conversationId === "string" ? body.conversationId.trim() : "";
  const proposalId = typeof body.proposalId === "string" ? body.proposalId.trim() : "";
  const decision = body.decision === "apply" || body.decision === "discard" ? body.decision : null;
  if (!conversationId || !proposalId || !decision) {
    return NextResponse.json({ error: "Say which change, and whether to apply or discard it." }, { status: 400 });
  }
  const reply = await decideScheduleProposal(session.id, conversationId, proposalId, decision);
  return NextResponse.json(reply.body, { status: reply.status });
}
