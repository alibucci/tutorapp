import { NextResponse } from "next/server";
import { LIMIT, readJson } from "@/lib/http";
import { BRIEF_LIMITS, cleanBrief } from "@/lib/planEngine";
import { generationOpen, isOpenPlan, planFor, startDraft } from "@/lib/plans";
import { briefSources } from "@/lib/sourceSteps";
import { planEngineOpenTo } from "@/lib/tutorList";

type Params = { params: Promise<{ id: string }> };

/**
 * Draft goals, milestones and objectives for this plan (F08-T02):
 * `{ path: "auto" | "tutor" | "source", goal?, steps?, lessonsPerWeek?, until?, weeksOff? }`.
 * A source-led draft takes no steps from the client: they are the plan's own
 * ordered book and video steps (F09-T06). Answers at once; the draft lands on
 * the plan as `proposal` and changes nothing until the tutor approves it.
 * Asking again while one is being drafted starts nothing new.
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
  let planned = brief;
  if (brief.path === "source") {
    const sources = await briefSources(found.plan, BRIEF_LIMITS.steps);
    if ("error" in sources) return NextResponse.json({ error: sources.error }, { status: 400 });
    planned = { ...brief, sourceSteps: sources.sourceSteps };
  }
  // A paused plan drafts nothing; say so instead of answering with silence (F08-T06 finding).
  if (!generationOpen(found.plan)) return NextResponse.json({ error: "This plan is paused. Resume it to draft goals." }, { status: 409 });
  const { plan, started } = await startDraft(found.plan, planned);
  return NextResponse.json({ plan, started }, { status: 202 });
}
