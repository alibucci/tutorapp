import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { deleteCopilotConversation, manageCopilotConversation } from "@/lib/copilot/conversations";
import { LIMIT, readJson } from "@/lib/http";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

/**
 * One of the tutor's own Copilot chats (UI/UX V2): rename it, archive or
 * restore it, or delete it. The same "not found" for signed out, an admin,
 * another tutor's chat and a tutor without the Copilot.
 */
export async function PATCH(request: Request, { params }: Params) {
  const session = await getSession();
  if (session?.role !== "tutor") return NextResponse.json({ error: "Not found." }, { status: 404 });
  const body = await readJson<Record<string, unknown>>(request, LIMIT.small);
  if (body instanceof Response) return body;
  const { id } = await params;
  const reply = await manageCopilotConversation(session.id, id, body);
  return NextResponse.json(reply.body, { status: reply.status });
}

export async function DELETE(_request: Request, { params }: Params) {
  const session = await getSession();
  if (session?.role !== "tutor") return NextResponse.json({ error: "Not found." }, { status: 404 });
  const { id } = await params;
  const reply = await deleteCopilotConversation(session.id, id);
  return NextResponse.json(reply.body, { status: reply.status });
}
