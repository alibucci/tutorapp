import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { handleCopilotTurn } from "@/lib/copilot/answer";
import { LIMIT, readJson } from "@/lib/http";

export const dynamic = "force-dynamic";

/**
 * Ask the copilot about one of your own students (F07-T02).
 *
 * Read-only: the answer comes back here and the turn is appended to the
 * conversation. Nothing else happens. Who may use it, which student, and the
 * model failures are all decided in handleCopilotTurn so they stay testable.
 */
export async function POST(request: Request) {
  const session = await getSession();
  // The same "not found" for signed out, an admin, and a tutor not on the
  // pilot list: the route says nothing about whether the feature exists.
  if (session?.role !== "tutor") {
    return NextResponse.json({ error: "Not found." }, { status: 404 });
  }

  const body = await readJson<Record<string, unknown>>(request, LIMIT.small);
  if (body instanceof Response) return body;

  const reply = await handleCopilotTurn(session.id, body);
  return NextResponse.json(reply.body, { status: reply.status });
}
