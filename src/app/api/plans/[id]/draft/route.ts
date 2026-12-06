import { NextResponse } from "next/server";
import { LIMIT, readJson } from "@/lib/http";
import { cleanBrief } from "@/lib/planEngine";
import { isOpenPlan, planFor, startDraft } from "@/lib/plans";
import { planEngineOpenTo } from "@/lib/tutorList";

type Params = { params: Promise<{ id: string }> };

/**
 * Draft goals, milestones and objectives for this plan (F08-T02):
 * `{ path: "auto" | "tutor", goal?, steps?, lessonsPerWeek?, until?, weeksOff? }`.
 * Answers at once; the draft lands on the plan as `proposal` and changes
 * nothing until the tutor approves it. Asking again while one is being
 * drafted starts nothing new.
 */
export async function POST(request: Request, { params }: Params) {
  const found = await planFor((await params).id);
  if (!found || !(await planEngineOpenTo(found.session.id))) {
    return NextResponse.json({ error: "No such plan." }, { status: 404 });
  }
  if (!isOpenPlan(found.plan)) {
    return NextResponse.json({ error: "This plan is closed. Restore it first." }, { status: 409 });
  }
  const body = await readJson<unknown>(request, LIMIT.small);
  if (body instanceof Response) return body;
  const brief = cleanBrief(body, new Date().toISOString());
  if ("error" in brief) return NextResponse.json({ error: brief.error }, { status: 400 });
  const { plan, started } = await startDraft(found.plan, brief);
  return NextResponse.json({ plan, started }, { status: 202 });
}
