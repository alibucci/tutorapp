import { NextResponse } from "next/server";
import { z } from "zod";
import { studentFor } from "@/lib/access";
import { LIMIT, readJson } from "@/lib/http";
import { applyMemoryWrite, tutorActor, type WriteResult } from "@/lib/memoryPolicy";
import { updateStudent } from "@/lib/store";
import { reviewSuggestion } from "@/lib/suggestions";
import { learningCoreOpenTo } from "@/lib/tutorList";

type Params = { params: Promise<{ id: string }> };

const ReviewIn = z.object({
  suggestionId: z.string().min(1).max(80),
  action: z.enum(["accept", "dismiss", "reopen"]),
  /** The tutor's edited value, accept only. */
  value: z.string().trim().min(1).max(80).optional(),
  /** Why it was dismissed, dismiss only (F14-T03). */
  reason: z.string().trim().max(160).optional(),
});

/**
 * The tutor decides on one suggestion (suggestions.ts): accept it as it is,
 * accept an edited version, dismiss it, or bring a dismissed one back.
 * Accepting is the only one that changes the profile, and it goes through
 * the policy (memoryPolicy.ts) as the tutor's accepted suggestion. Same
 * audience as the memory itself: the owning tutor, learning on.
 */
export async function POST(request: Request, { params }: Params) {
  const found = await studentFor((await params).id);
  if (!found || found.student.archivedAt || !(await learningCoreOpenTo(found.student.tutorId))) {
    return NextResponse.json({ error: "No such student." }, { status: 404 });
  }
  const raw = await readJson<unknown>(request, LIMIT.small);
  if (raw instanceof Response) return raw;
  const parsed = ReviewIn.safeParse(raw);
  if (!parsed.success) return NextResponse.json({ error: "Check the suggestion." }, { status: 400 });
  const { suggestionId, action, value, reason } = parsed.data;

  if (action !== "accept") {
    let error: { error: string; status: number } | null = null;
    await updateStudent(found.student.id, (current) => {
      const r = reviewSuggestion(current, suggestionId, action, found.session.id, new Date().toISOString(), reason);
      if ("error" in r) {
        error = r;
        return null;
      }
      return { suggestions: r.suggestions };
    });
    const failed = error as { error: string; status: number } | null;
    if (failed) return NextResponse.json({ error: failed.error }, { status: failed.status });
    return NextResponse.json({ outcome: "applied" });
  }

  let result: WriteResult | null = null;
  await updateStudent(found.student.id, (current) => {
    const r = applyMemoryWrite(current, { kind: "suggestion", suggestionId, value }, tutorActor(found.session, "accepted"));
    result = r;
    return r.patch;
  });
  const done = result as WriteResult | null;
  if (!done) return NextResponse.json({ error: "No such student." }, { status: 404 });
  if (done.outcome === "refused") return NextResponse.json({ error: done.reason }, { status: 409 });
  return NextResponse.json({ outcome: done.outcome, ...(done.outcome === "ignored" && { reason: done.reason }) });
}
