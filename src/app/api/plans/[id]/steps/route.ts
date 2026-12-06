import { NextResponse } from "next/server";
import { LIMIT, readJson } from "@/lib/http";
import { planFor } from "@/lib/plans";
import { resourceTutor } from "@/lib/resourceAccess";
import { usableFor } from "@/lib/resources";
import { cleanSteps, stepViewsFor } from "@/lib/sourceSteps";
import { getResource, updatePlan } from "@/lib/store";

type Params = { params: Promise<{ id: string }> };

/** Only the plan's tutor, with resources open: anyone else gets "not found". */
async function stepsPlan(id: string) {
  const session = await resourceTutor();
  return session ? planFor(id) : null;
}

/** The plan's book and video steps (D33), in order, each with what the app holds of its source. */
export async function GET(_request: Request, { params }: Params) {
  const { id } = await params;
  const found = await stepsPlan(id);
  if (!found) return NextResponse.json({ error: "No such plan." }, { status: 404 });
  return NextResponse.json({ steps: await stepViewsFor(found.plan) });
}

/**
 * The whole list, in the tutor's order:
 * `{ steps: [{ id?, resourceId, part, note?, cardId?, coverage? }] }`.
 * A step keeps its id; a new one gets one. Every resource must be the
 * tutor's own, in this plan's scope and not archived. Answers the list as stored.
 */
export async function PUT(request: Request, { params }: Params) {
  const { id } = await params;
  const found = await stepsPlan(id);
  if (!found) return NextResponse.json({ error: "No such plan." }, { status: 404 });
  const body = await readJson<{ steps?: unknown }>(request, LIMIT.medium);
  if (body instanceof Response) return body;

  const steps = cleanSteps(body.steps, found.plan.sourceSteps ?? [], found.plan.cards.map((c) => c.id));
  if (!steps) return NextResponse.json({ error: "Check the steps: each needs a resource and which part of it." }, { status: 400 });
  // A step that is already there may keep pointing at a resource archived
  // since; a new one must be usable now.
  const had = new Set((found.plan.sourceSteps ?? []).map((s) => `${s.id}:${s.resourceId}`));
  for (const s of steps) {
    if (had.has(`${s.id}:${s.resourceId}`)) continue;
    if (!usableFor(await getResource(s.resourceId), found.plan)) {
      return NextResponse.json({ error: "One of the resources is not available for this plan." }, { status: 400 });
    }
  }
  const saved = await updatePlan(id, (current) =>
    current.tutorId === found.plan.tutorId ? { sourceSteps: steps.length ? steps : undefined } : null,
  );
  if (!saved) return NextResponse.json({ error: "No such plan." }, { status: 404 });
  return NextResponse.json({ steps: await stepViewsFor(saved) });
}
