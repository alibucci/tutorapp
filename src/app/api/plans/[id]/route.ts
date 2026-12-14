import { NextResponse } from "next/server";
import { LIMIT, readJson } from "@/lib/http";
import { DURATIONS, changePlanLifecycle, isOpenPlan, planFor } from "@/lib/plans";
import { restorePlanIfSlotFree, updatePlan } from "@/lib/store";
import type { LessonPlan } from "@/lib/types";

type Params = { params: Promise<{ id: string }> };

export async function GET(_request: Request, { params }: Params) {
  const found = await planFor((await params).id);
  if (!found) return NextResponse.json({ error: "No such plan." }, { status: 404 });
  return NextResponse.json(found.plan);
}

/**
 * Clearing an older parents' note, the lesson length, the order of the cards,
 * archive - or, on its own, `{ lifecycle: "pause" | "resume" | "complete" }`.
 */
export async function PATCH(request: Request, { params }: Params) {
  const { id } = await params;
  const found = await planFor(id);
  if (!found) return NextResponse.json({ error: "No such plan." }, { status: 404 });
  const body = await readJson<{
    parentWishes?: unknown;
    durationMinutes?: unknown;
    order?: unknown;
    archived?: unknown;
    lifecycle?: unknown;
  }>(request, LIMIT.small);
  if (body instanceof Response) return body;

  // A lifecycle change is its own request: checked against the plan as it is
  // now, logged with who made it (changePlanLifecycle).
  if (body.lifecycle !== undefined) {
    if (body.lifecycle !== "pause" && body.lifecycle !== "resume" && body.lifecycle !== "complete") {
      return NextResponse.json({ error: "Pause, resume or complete." }, { status: 400 });
    }
    if (Object.keys(body).some((k) => k !== "lifecycle")) {
      return NextResponse.json({ error: "Change the plan's state on its own." }, { status: 400 });
    }
    const changed = await changePlanLifecycle(id, body.lifecycle, found.session.id);
    if ("error" in changed) return NextResponse.json({ error: changed.error }, { status: changed.status });
    return NextResponse.json(changed.plan);
  }

  const patch: Partial<LessonPlan> = {};
  // What the parents require is kept on each child's profile now. A plan's
  // older note can only be cleared, so it never becomes a second place again.
  if (typeof body.parentWishes === "string") {
    if (body.parentWishes.trim()) {
      return NextResponse.json(
        { error: "What the parents require is kept on each child's page now, under Learning programme." },
        { status: 400 },
      );
    }
    patch.parentWishes = undefined;
  }
  if (body.durationMinutes !== undefined) {
    if (!DURATIONS.includes(body.durationMinutes as 30)) {
      return NextResponse.json({ error: "A lesson is 30, 45 or 60 minutes." }, { status: 400 });
    }
    patch.durationMinutes = body.durationMinutes as LessonPlan["durationMinutes"];
  }
  let order: string[] | null = null;
  if (body.order !== undefined) {
    if (!Array.isArray(body.order) || body.order.some((x) => typeof x !== "string")) {
      return NextResponse.json({ error: "Bad order." }, { status: 400 });
    }
    order = body.order as string[];
  }
  // Restoring is guarded separately (F08-T02): unconditional restore could
  // give the student/group a second open plan (archive A, create B, restore
  // A), or reopen a plan that is permanently closed (completed/superseded).
  // Archiving never creates that conflict, so it stays a plain patch. Run
  // this last, after every other field above is known to be valid, so a 400
  // never follows an already-applied restore.
  if (body.archived === false) {
    const { plan: restored, blockedBy, closed } = await restorePlanIfSlotFree(id, isOpenPlan);
    if (!restored) {
      if (closed) {
        return NextResponse.json(
          { error: "This plan is completed or superseded and cannot be reopened." },
          { status: 409 },
        );
      }
      return NextResponse.json(
        { error: "Another plan for this child or group is already open. Archive it first.", blockedBy },
        { status: 409 },
      );
    }
  } else if (body.archived === true) {
    patch.archivedAt = new Date().toISOString();
  }
  if (!Object.keys(patch).length && !order) {
    // Either nothing was asked, or only the already-applied restore was.
    if (body.archived !== false) return NextResponse.json({ error: "Nothing to change." }, { status: 400 });
    return NextResponse.json(await planFor(id).then((f) => f?.plan));
  }

  const plan = await updatePlan(id, (current) => {
    if (!order) return patch;
    // The order the tutor dragged, checked against the cards as they are now:
    // a card added meanwhile keeps its place at the end, never lost.
    const byId = new Map(current.cards.map((c) => [c.id, c]));
    const sorted = order.flatMap((cid) => (byId.has(cid) ? [byId.get(cid)!] : []));
    const rest = current.cards.filter((c) => !order!.includes(c.id));
    return { ...patch, cards: [...sorted, ...rest] };
  });
  return NextResponse.json(plan);
}
