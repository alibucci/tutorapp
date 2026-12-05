import { NextResponse } from "next/server";
import { LIMIT, readJson } from "@/lib/http";
import { characterCardOpen, isBuilding, planFor, storyCardOpen, updateCard } from "@/lib/plans";
import { keepVersion, restoredMaterials, summaries } from "@/lib/slideRevisions";
import { getCardRevisions } from "@/lib/store";
import type { LessonMaterials } from "@/lib/types";

type Params = { params: Promise<{ id: string; cardId: string }> };

async function cardOf(id: string, cardId: string) {
  const found = await planFor(id);
  const card = found?.plan.cards.find((c) => c.id === cardId);
  if (!found || !card || !(await storyCardOpen(found.plan, card)) || !(await characterCardOpen(found.plan, card))) return null;
  return { plan: found.plan, card };
}

/**
 * The lesson's kept versions (F06-T04), newest first: when and why each was
 * kept, how many slides and their first titles. The preview draws a version
 * through the deck route (`?version=`). Only the plan's own tutor, on the
 * release list (planFor), can reach it.
 */
export async function GET(_request: Request, { params }: Params) {
  const { id, cardId } = await params;
  const found = await cardOf(id, cardId);
  if (!found) return NextResponse.json({ error: "No such lesson." }, { status: 404 });
  const kept = await getCardRevisions(id, cardId);
  return NextResponse.json({ versions: summaries(kept?.revisions ?? [], found.card.materials) }, { headers: { "Cache-Control": "no-store" } });
}

/**
 * `{ restore: versionId, stamp }`: put an earlier version back. The lesson as
 * it is now is kept as a version first ("before-restore"), so a restore can
 * itself be undone. `stamp` is the card's updatedAt as the tutor's editor
 * last had it; a lesson changed since is not written over (F06 safeguard D).
 * Refused while the lesson is being written.
 */
export async function POST(request: Request, { params }: Params) {
  const { id, cardId } = await params;
  const found = await cardOf(id, cardId);
  if (!found) return NextResponse.json({ error: "No such lesson." }, { status: 404 });
  const body = await readJson<{ restore?: unknown; stamp?: unknown }>(request, LIMIT.small);
  if (body instanceof Response) return body;
  if (typeof body.restore !== "string" || typeof body.stamp !== "string") {
    return NextResponse.json({ error: "Say which version to put back." }, { status: 400 });
  }
  const version = (await getCardRevisions(id, cardId))?.revisions.find((r) => r.id === body.restore);
  if (!version) return NextResponse.json({ error: "That version is no longer kept." }, { status: 404 });

  let failure: { error: string; status: number } | undefined;
  let before: LessonMaterials | undefined;
  const done = await updateCard(id, cardId, (now) => {
    if (!now.materials) {
      failure = { error: "This lesson has no slides yet.", status: 409 };
      return null;
    }
    if (isBuilding(now)) {
      failure = { error: "The lesson is being written. Put the version back when it is done.", status: 409 };
      return null;
    }
    if (now.updatedAt !== body.stamp) {
      failure = { error: "The lesson changed since you opened the versions. Look at them again.", status: 409 };
      return null;
    }
    before = now.materials;
    return {
      materials: restoredMaterials(now.materials, version, new Date().toISOString()),
      // Other slides now: measured afresh. What was tried shorter stays tried.
      rendered: undefined,
    };
    // The version's quizzes are what their numbers say: they keep them.
  }, { knownChecks: version.slides.flatMap((s) => (s.check ? [s.check] : [])) });
  if (failure) return NextResponse.json({ error: failure.error }, { status: failure.status });
  if (!done) return NextResponse.json({ error: "No such lesson." }, { status: 404 });
  await keepVersion({ tutorId: found.plan.tutorId, planId: id, cardId }, before, "before-restore");
  return NextResponse.json({ updatedAt: done.card.updatedAt, slides: done.card.materials?.slides ?? [] });
}
