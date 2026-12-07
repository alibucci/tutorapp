import { NextResponse } from "next/server";
import { LIMIT, readJson } from "@/lib/http";
import { planFor, updateCard } from "@/lib/plans";
import { resourceTutor } from "@/lib/resourceAccess";
import { agencySharedPool, blocksFor, cleanAttachments, sharedAttachment, usableByPlan } from "@/lib/resources";
import { getResource } from "@/lib/store";
import type { CardResource } from "@/lib/types";

type Params = { params: Promise<{ id: string; cardId: string }> };

/**
 * The resources attached to one lesson card, as a whole list:
 * `{ resources: [{ id, use: "mandatory" | "optional" | "supplement" | "excluded", pages?, blocks? }] }`.
 * `blocks` gives its role in single activities of the lesson outline, by
 * activity id (D32/D04); only activities the outline has now are kept.
 * Only the tutor's own in this plan's scope, and resources shared to their
 * open agency (F17-T04), not archived, are kept; the answer is the list as
 * stored. A shared resource is stored as a supplement only - never the basis
 * of the lesson or of an activity, whatever role was asked for. The next
 * build uses them.
 */
export async function PUT(request: Request, { params }: Params) {
  const { id, cardId } = await params;
  const session = await resourceTutor();
  const found = session ? await planFor(id) : null;
  const card = found?.plan.cards.find((c) => c.id === cardId);
  if (!found || !card || card.story) return NextResponse.json({ error: "No such lesson." }, { status: 404 });

  const body = await readJson<{ resources?: unknown }>(request, LIMIT.small);
  if (body instanceof Response) return body;
  const wanted = cleanAttachments(body.resources);
  if (!wanted) return NextResponse.json({ error: "Check the attached resources (at most 5)." }, { status: 400 });

  const shared = await agencySharedPool(found.plan.tutorId);
  const sharedIds = new Set(shared?.rows.map((r) => r.id) ?? []);
  const activityIds = card.blueprint?.activities.map((a) => a.id) ?? [];
  const kept: CardResource[] = [];
  for (const a of wanted) {
    const r = await getResource(a.id);
    if (!usableByPlan(r, found.plan, sharedIds)) continue;
    kept.push(blocksFor(r.tutorId === found.plan.tutorId ? a : sharedAttachment(a), activityIds));
  }
  // Not a change to the slides until the next build: the offline file stays fresh.
  const result = await updateCard(id, cardId, (c) => ({ resources: kept.length ? kept : undefined, updatedAt: c.updatedAt }));
  if (!result) return NextResponse.json({ error: "No such lesson." }, { status: 404 });
  return NextResponse.json({ resources: result.card.resources ?? [] });
}
