import { NextResponse } from "next/server";
import { readForm } from "@/lib/http";
import { planFor } from "@/lib/plans";
import { resourceTutor, viewOf, viewsOf } from "@/lib/resourceAccess";
import { UPLOAD_CEILING } from "@/lib/resourceFiles";
import {
  addMetadataResource,
  addResource,
  checkScope,
  cleanBookMeta,
  cleanMeta,
  cleanVideoMeta,
  offeredFor,
  visibleLibraryOf,
  type ResourceMeta,
} from "@/lib/resources";
import { readResourceText } from "@/lib/store";

/**
 * The tutor's resource library (F09).
 * - GET                      every resource of the tutor's, newest first, plus
 *                            what their agency shares with them (F17-T04).
 * - GET ?planId=&cardId=     what may be attached on that plan's card.
 * - POST (multipart)         upload: file, title, kind, edition, unit, source,
 *                            scopeKind, scopeId, rights=yes, replaces (a new revision).
 */
export async function GET(request: Request) {
  const session = await resourceTutor();
  if (!session) return NextResponse.json({ error: "Not found." }, { status: 404 });
  const url = new URL(request.url);
  const planId = url.searchParams.get("planId");
  if (!planId) return NextResponse.json({ resources: await viewsOf(await visibleLibraryOf(session.id), session.id) });

  const found = await planFor(planId);
  if (!found) return NextResponse.json({ error: "No such plan." }, { status: 404 });
  const card = found.plan.cards.find((c) => c.id === url.searchParams.get("cardId"));
  const attached = card?.resources?.map((a) => a.id) ?? [];
  return NextResponse.json({ resources: await viewsOf(await offeredFor(found.plan, attached), session.id) });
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
  const field = (k: string) => {
    const v = form.get(k);
    return typeof v === "string" ? v : undefined;
  };

  // A book or video held as metadata only (F09-T06): no file to read.
  const sourceKind = field("sourceKind");
  if (sourceKind === "book" || sourceKind === "video") {
    const meta = cleanMeta({ title: field("title"), kind: field("kind") || "other" });
    if (!meta?.title) return NextResponse.json({ error: "Add a title." }, { status: 400 });
    const scope = await checkScope(session.id, { kind: field("scopeKind") || "tutor", id: field("scopeId") });
    if (!scope) return NextResponse.json({ error: "Choose who this resource is for." }, { status: 400 });
    const book = sourceKind === "book" ? cleanBookMeta({ author: field("author"), isbn: field("isbn"), range: field("range"), publisherUrl: field("publisherUrl") }) : null;
    if (sourceKind === "book" && !book) return NextResponse.json({ error: "Check the book's details." }, { status: 400 });
    const video = sourceKind === "video" ? cleanVideoMeta({ url: field("url"), platform: field("platform"), range: field("range") }) : null;
    if (sourceKind === "video" && !video) return NextResponse.json({ error: "Add a working video link." }, { status: 400 });
    const result = await addMetadataResource({
      tutorId: session.id,
      sourceKind,
      meta: meta as ResourceMeta,
      ...(book && { book }),
      ...(video && { video }),
      ...(field("resourceNotes") && { resourceNotes: field("resourceNotes") }),
      scope,
      rightsConfirmed: field("rights") === "yes",
    });
    if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });
    return NextResponse.json(
      { resource: viewOf(result.resource, await readResourceText(result.resource.id), session.id), duplicate: result.duplicate },
      { status: result.duplicate ? 200 : 201 },
    );
  }

  const file = form.get("file");
  if (!(file instanceof File)) return NextResponse.json({ error: "Choose a file to upload." }, { status: 400 });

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
    { resource: viewOf(result.resource, await readResourceText(result.resource.id), session.id), duplicate: result.duplicate },
    { status: result.duplicate ? 200 : 201 },
  );
}
