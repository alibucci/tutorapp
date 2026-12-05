import { NextResponse } from "next/server";
import { deckFor, packFileName } from "@/lib/deckFor";
import { isDeckTheme } from "@/lib/deckTheme";
import { characterCardOpen, planFor, storyCardOpen, updateCard } from "@/lib/plans";
import { withVersion } from "@/lib/slideRevisions";
import { getCardRevisions } from "@/lib/store";

type Params = { params: Promise<{ id: string; cardId: string }> };

/**
 * The lesson's slides as one HTML document.
 * - plain GET: to show in the browser, pictures loaded from the server;
 * - `?pack=1`: the same document with every picture written into it, as a
 *   file to save - it opens with a double click and needs no internet;
 * - `?theme=teen` (young, primary, teen, adult): drawn in that look without
 *   saving it, so the tutor can see a look before choosing it.
 * - `?measure=1`: the copy the tutor's editor measures out of sight
 *   (deckQuality.ts): no live answers, no names.
 * - `?version=<id>`: a kept version of the lesson (F06-T04), for the
 *   editor's preview: always like `measure`, never a pack.
 * In the app the deck also carries where live answers go and the learners'
 * first names (deckFor.ts); a saved pack carries neither.
 */
export async function GET(request: Request, { params }: Params) {
  const { id, cardId } = await params;
  const found = await planFor(id);
  const card = found?.plan.cards.find((c) => c.id === cardId);
  if (!found || !card || !(await storyCardOpen(found.plan, card)) || !(await characterCardOpen(found.plan, card))) {
    return NextResponse.json({ error: "No such lesson." }, { status: 404 });
  }
  if (!card.materials?.slides.length) {
    return NextResponse.json({ error: "This lesson has no slides yet." }, { status: 409 });
  }
  const query = new URL(request.url).searchParams;
  const versionId = query.get("version");
  const version = versionId ? (await getCardRevisions(id, cardId))?.revisions.find((r) => r.id === versionId) : undefined;
  if (versionId && !version) return NextResponse.json({ error: "That version is no longer kept." }, { status: 404 });
  const pack = !version && query.get("pack") === "1";
  const theme = query.get("theme");
  const measure = Boolean(version) || (!pack && query.get("measure") === "1");
  const shown = version ? { ...card, materials: withVersion(card.materials, version) } : card;
  const html = await deckFor(found.plan, shown, pack, { theme: isDeckTheme(theme) ? theme : undefined, measure });
  // Saved: the board shows it ready offline until the lesson changes.
  if (pack) await updateCard(id, cardId, (c) => ({ packAt: new Date().toISOString(), updatedAt: c.updatedAt }));
  return new NextResponse(html, {
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
      ...(pack && { "Content-Disposition": `attachment; filename="${packFileName(card.topic)}"` }),
    },
  });
}
