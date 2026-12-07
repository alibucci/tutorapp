import { NextResponse } from "next/server";
import { LIMIT, readJson } from "@/lib/http";
import { resourceFor, resourceReaderFor, viewOf } from "@/lib/resourceAccess";
import { changeResource, checkScope, cleanMeta, deleteResource } from "@/lib/resources";
import { readResourceText } from "@/lib/store";

type Params = { params: Promise<{ id: string }> };

/** Not the tutor's, deleted, or never there: one answer for all three. */
const notFound = () => NextResponse.json({ error: "No such resource." }, { status: 404 });

/** The owner, or - while it is shared with their open agency - an agency tutor (F17-T04). */
export async function GET(_request: Request, { params }: Params) {
  const { id } = await params;
  const found = await resourceReaderFor(id);
  if (!found) return notFound();
  return NextResponse.json(viewOf(found.resource, await readResourceText(id), found.session.id));
}

/** Title, kind, edition, unit, source, who it is for, or `archived`. */
export async function PATCH(request: Request, { params }: Params) {
  const { id } = await params;
  const found = await resourceFor(id);
  if (!found) return notFound();
  const body = await readJson<Record<string, unknown>>(request, LIMIT.small);
  if (body instanceof Response) return body;
  const meta = cleanMeta(body, true);
  if (!meta) return NextResponse.json({ error: "Check the title and the kind of resource." }, { status: 400 });
  let scope;
  if (body.scope !== undefined) {
    const raw = body.scope && typeof body.scope === "object" ? (body.scope as { kind?: unknown; id?: unknown }) : {};
    scope = await checkScope(found.session.id, raw);
    if (!scope) return NextResponse.json({ error: "Choose who this resource is for." }, { status: 400 });
  }
  if (body.archived !== undefined && typeof body.archived !== "boolean") {
    return NextResponse.json({ error: "Check the request." }, { status: 400 });
  }
  const changed = await changeResource(found.session.id, id, {
    ...meta,
    ...(scope && { scope }),
    ...(typeof body.archived === "boolean" && { archived: body.archived }),
  });
  if (!changed) return notFound();
  return NextResponse.json(viewOf(changed, await readResourceText(id), found.session.id));
}

/** Delete for good: needs `{ confirm: true }`. Lessons that attached it are told it was deleted. */
export async function DELETE(request: Request, { params }: Params) {
  const { id } = await params;
  const found = await resourceFor(id);
  if (!found) return notFound();
  const body = await readJson<{ confirm?: unknown }>(request, LIMIT.small);
  if (body instanceof Response) return body;
  if (body.confirm !== true) return NextResponse.json({ error: "Confirm the deletion." }, { status: 400 });
  const done = await deleteResource(found.session.id, id);
  if (!done) return notFound();
  return NextResponse.json({ ok: true, cards: done.cards });
}
