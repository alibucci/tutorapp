import { avatarPhotoFor } from "@/lib/avatars";

type Params = { params: Promise<{ kind: string; id: string }> };

/**
 * One profile photo, to who may see it (avatarPhotoFor) - never a public
 * address. Everyone else gets the same 404 as for no photo at all.
 */
export async function GET(_request: Request, { params }: Params) {
  const { kind, id } = await params;
  const bytes = kind === "tutor" || kind === "student" ? await avatarPhotoFor(kind, id) : null;
  if (!bytes) return new Response("Not found.", { status: 404 });
  return new Response(new Uint8Array(bytes), {
    headers: {
      "content-type": "image/jpeg",
      // Private to this browser; the address changes with every new photo.
      "cache-control": "private, max-age=86400",
      "x-content-type-options": "nosniff",
      "content-security-policy": "sandbox; default-src 'none'",
    },
  });
}
