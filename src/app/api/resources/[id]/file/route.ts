import { NextResponse } from "next/server";
import { resourceFor } from "@/lib/resourceAccess";
import { readResourceFile } from "@/lib/store";

type Params = { params: Promise<{ id: string }> };

/**
 * The uploaded file, for its owner. Always as a download with the type we
 * found in its bytes, and never sniffed by the browser: an uploaded file is
 * not a page of ours and must not run as one.
 */
export async function GET(_request: Request, { params }: Params) {
  const { id } = await params;
  const found = await resourceFor(id);
  if (!found) return NextResponse.json({ error: "No such resource." }, { status: 404 });
  const data = await readResourceFile(found.resource.fileName);
  if (!data) return NextResponse.json({ error: "No such resource." }, { status: 404 });
  const ext = found.resource.fileName.split(".").pop();
  const name = `${found.resource.title.replace(/[^\p{L}\p{N} ._-]/gu, "").trim().slice(0, 80) || "resource"}.${ext}`;
  return new NextResponse(new Uint8Array(data), {
    headers: {
      "Content-Type": found.resource.mime,
      "Content-Disposition": `attachment; filename="resource.${ext}"; filename*=UTF-8''${encodeURIComponent(name)}`,
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'; sandbox",
      "Cache-Control": "private, no-store",
    },
  });
}
