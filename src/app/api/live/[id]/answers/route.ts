import { NextResponse } from "next/server";
import { LIMIT, readJson } from "@/lib/http";
import { SessionAnswerIn, submitAnswer } from "@/lib/liveSessions";

type Params = { params: Promise<{ id: string }> };

/**
 * One answer from one child's device (F05-T03). The link key authorises the
 * child and the session's current check is the only one that can be
 * answered. The page sends no studentId and no verdict: both are worked out
 * on the server (recordAnswer/markRound). The result id made by the browser
 * is the idempotency key - a resend gets the first verdict, saved once.
 */
export async function POST(request: Request, { params }: Params) {
  const { id } = await params;
  const body = await readJson<{ key?: unknown; result?: unknown }>(request, LIMIT.small);
  if (body instanceof Response) return body;
  if (typeof body.key !== "string") {
    return NextResponse.json({ error: "Open this page from your own link." }, { status: 400 });
  }
  const parsed = SessionAnswerIn.safeParse(body.result);
  if (!parsed.success) {
    return NextResponse.json({ error: "That answer could not be read.", saved: false }, { status: 400 });
  }

  const saved = await submitAnswer(id, body.key, parsed.data);
  if (!saved.ok) {
    return NextResponse.json({ error: saved.error, saved: false }, { status: saved.status });
  }
  return NextResponse.json(
    {
      saved: true,
      // A "check" hides the verdict until the tutor says (F05 safeguard A);
      // practice games may show it at once. The verdict never leaves the server
      // for a check, so the page cannot reveal what it was not told.
      ...(saved.reveal && { right: saved.result.right }),
      attempt: saved.result.attempt,
      ...(saved.duplicate && { duplicate: true }),
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
