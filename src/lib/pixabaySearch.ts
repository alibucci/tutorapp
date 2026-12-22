import { assertPaidWorkAllowed } from "./billingGuard";
import { recordUsage } from "./usage";

/**
 * Photographs for teen and adult slides (F04-T04 stage 1, decision D46):
 * Pixabay's free API, never the drawing model made for children (imageGen.ts,
 * untouched by this file). A slide's own `picture` field (a short, generic
 * scene, no student name or note - see types.ts) is sent as the search query;
 * nothing else about the student ever reaches Pixabay.
 *
 * Pixabay's own rules (https://pixabay.com/api/docs/,
 * https://pixabay.com/service/terms/), followed here:
 * - "requests must be cached for 24 hours" - kept in memory, one entry per
 *   distinct query, so a repeated topic costs no extra request.
 * - "permanent hotlinking ... is not allowed" - the chosen image's bytes are
 *   downloaded here and then kept as an ordinary plan picture
 *   (planImages.ts/store.ts), the same as a drawn one; a pixabay.com URL is
 *   never stored or served.
 * - no bulk/systematic downloading - one on-demand call per distinct topic,
 *   triggered only by an actual lesson build, never pre-fetched.
 *
 * Off by default, like Wan's HOMEWORK_PICTURE_AI: PIXABAY_PHOTOS=on and a key,
 * or nothing happens. No production key is set by this change.
 */

const KEY = () => process.env.PIXABAY_API_KEY ?? "";

export function canUsePixabay(): boolean {
  return process.env.PIXABAY_PHOTOS === "on" && KEY().length > 0;
}

export type PhotoCredit = { name: string; sourceUrl: string };
export type PixabayPhoto = { data: ArrayBuffer; ext: "jpg" | "png" | "webp"; credit: PhotoCredit };

/** Only real image bytes are kept, whatever the link claims to be. */
function sniff(data: ArrayBuffer): PixabayPhoto["ext"] | null {
  const b = new Uint8Array(data.slice(0, 12));
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return "png";
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "jpg";
  if (b[0] === 0x52 && b[1] === 0x49 && b[8] === 0x57 && b[9] === 0x45) return "webp";
  return null;
}

const MAX_IMAGE_BYTES = 15 * 1024 * 1024;
const CACHE_MS = 24 * 60 * 60 * 1000;

const cache = new Map<string, { expires: number; photo: PixabayPhoto | null }>();

/** A Pixabay rate-limit (429) stands down every query for a minute, not just the one that hit it. */
let cooldownUntil = 0;

function cacheKey(query: string): string {
  return query.trim().toLowerCase();
}

type PixabayHit = { pageURL?: string; user?: string; webformatURL?: string };

async function fetchPhoto(query: string): Promise<PixabayPhoto | null> {
  const url = `https://pixabay.com/api/?key=${encodeURIComponent(KEY())}&q=${encodeURIComponent(query)}&image_type=photo&safesearch=true&per_page=3`;
  const res = await fetch(url, { signal: AbortSignal.timeout(15_000) });
  if (res.status === 429) {
    cooldownUntil = Date.now() + 60_000;
    return null;
  }
  if (!res.ok) return null;
  const body = (await res.json().catch(() => null)) as { hits?: PixabayHit[] } | null;
  const hit = body?.hits?.[0];
  if (!hit?.webformatURL || !hit.pageURL) return null;
  const imgRes = await fetch(hit.webformatURL, { signal: AbortSignal.timeout(20_000) });
  if (!imgRes.ok) return null;
  const data = await imgRes.arrayBuffer();
  if (data.byteLength > MAX_IMAGE_BYTES) return null;
  const ext = sniff(data);
  if (!ext) return null;
  return { data, ext, credit: { name: hit.user ?? "Pixabay", sourceUrl: hit.pageURL } };
}

/**
 * One photo for `query`, or undefined when Pixabay has nothing safe and
 * relevant, is rate-limited, or is unreachable - a slide with no photo shows
 * its emoji instead; the lesson never waits or fails for this.
 */
export async function searchPhoto(query: string): Promise<PixabayPhoto | undefined> {
  if (!canUsePixabay() || !query.trim()) return undefined;
  await assertPaidWorkAllowed();
  const key = cacheKey(query);
  const hit = cache.get(key);
  if (hit && hit.expires > Date.now()) return hit.photo ?? undefined;
  if (Date.now() < cooldownUntil) return undefined;
  let photo: PixabayPhoto | null = null;
  let ok = false;
  try {
    photo = await fetchPhoto(query);
    ok = photo !== null;
  } catch (e) {
    console.warn("[pixabay]", e instanceof Error ? e.message : e);
  } finally {
    recordUsage({ provider: "pixabay", model: "pixabay-api", meter: "images_free", units: 1, ok, purpose: "image" });
  }
  cache.set(key, { expires: Date.now() + CACHE_MS, photo });
  return photo ?? undefined;
}
