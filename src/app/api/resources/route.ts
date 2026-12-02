import { NextResponse } from "next/server";
import { readForm } from "@/lib/http";
import { planFor } from "@/lib/plans";
import { resourceTutor, viewOf, viewsOf } from "@/lib/resourceAccess";
import { UPLOAD_CEILING } from "@/lib/resourceFiles";
import { addResource, checkScope, cleanMeta, libraryOf, offeredFor, type ResourceMeta } from "@/lib/resources";
import { readResourceText } from "@/lib/store";

/**
 * The tutor's resource library (F09).
 * - GET                      every resource of the tutor's, newest first.
 * - GET ?planId=&cardId=     what may be attached on that plan's card.
 * - POST (multipart)         upload: file, title, kind, edition, unit, source,
 *                            scopeKind, scopeId, rights=yes, replaces (a new revision).
 */
export async function GET(request: Request) {
  const session = await resourceTutor();
  if (!session) return NextResponse.json({ error: "Not found." }, { status: 404 });
  const url = new URL(request.url);
  const planId = url.searchParams.get("planId");
  if (!planId) return NextResponse.json({ resources: await viewsOf(await libraryOf(session.id)) });

  const found = await planFor(planId);
  if (!found) return NextResponse.json({ error: "No such plan." }, { status: 404 });
  const card = found.plan.cards.find((c) => c.id === url.searchParams.get("cardId"));
  const attached = card?.resources?.map((a) => a.id) ?? [];
  return NextResponse.json({ resources: await viewsOf(await offeredFor(found.plan, attached)) });
}

export async function POST(request: Request) {
  const session = await resourceTutor();
  if (!session) return NextResponse.json({ error: "Not found." }, { status: 404 });

  // Read with a ceiling: a larger body is refused while it arrives, not after.
  const form = await readForm(request, UPLOAD_CEILING);
  if (form instanceof Response) {
    return form.status === 413
      ? NextResponse.json({ error: "That file is too large. The limit is 25 MB for a PDF; upload only the units you need." }, { status: 413 })
      : form;
  }
  const file = form.get("file");
  if (!(file instanceof File)) return NextResponse.json({ error: "Choose a file to upload." }, { status: 400 });

  const field = (k: string) => {
    const v = form.get(k);
    return typeof v === "string" ? v : undefined;
  };
  const meta = cleanMeta({
    title: field("title") || file.name.replace(/\.[a-z0-9]{1,8}$/i, ""),
    kind: field("kind") || "other",
    edition: field("edition"),
    unit: field("unit"),
    source: field("source"),
  });
  if (!meta) return NextResponse.json({ error: "Check the title and the kind of resource." }, { status: 400 });
  const scope = await checkScope(session.id, { kind: field("scopeKind") || "tutor", id: field("scopeId") });
  if (!scope) return NextResponse.json({ error: "Choose who this resource is for." }, { status: 400 });

  const result = await addResource({
    tutorId: session.id,
    bytes: new Uint8Array(await file.arrayBuffer()),
    name: file.name,
    meta: meta as ResourceMeta,
    scope,
    rightsConfirmed: field("rights") === "yes",
    replaces: field("replaces") || undefined,
  });
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });
  return NextResponse.json(
    { resource: viewOf(result.resource, await readResourceText(result.resource.id)), duplicate: result.duplicate },
    { status: result.duplicate ? 200 : 201 },
  );
}
