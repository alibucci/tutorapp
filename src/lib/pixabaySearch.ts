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
 * - "requests must be cached for 24 hours" - the search itself (which hits
 *   exist for a query) is kept in memory for 24h, one entry per distinct
 *   query, so a repeated topic costs no extra search request. Only a genuine
 *   answer is cached (a real hit list, or a confirmed empty one) - a
 *   rate-limit, a server error or a dropped connection is not, so the next
 *   call tries again instead of being stuck with "nothing" for a day (H331 #2).
 * - "permanent hotlinking ... is not allowed" - a hit's bytes are downloaded
 *   here and then kept as an ordinary plan picture (planImages.ts/store.ts),
 *   the same as a drawn one; a pixabay.com URL is never stored or served.
 * - no bulk/systematic downloading - one on-demand call per distinct topic,
 *   triggered only by an actual lesson build or a redraw, never pre-fetched.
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
/** Pixabay's own documented limit on `q`. */
const MAX_QUERY_CHARS = 100;

type PixabayHit = { pageURL: string; user?: string; webformatURL: string };
type CacheEntry = { expires: number; hits: PixabayHit[] | null; next: number };

/** Only the hit list (a few short strings each), never image bytes - so this never grows into a real memory cost (H331 #7). */
const cache = new Map<string, CacheEntry>();

/** A Pixabay rate-limit (429) stands down every query for a minute, not just the one that hit it. */
let cooldownUntil = 0;

function cacheKey(query: string): string {
  return query.trim().toLowerCase();
}

/** Pixabay's own 100-character limit on `q` (docs) - cut at a word, not mid-word. */
function toQuery(text: string): string {
  const q = text.trim();
  if (q.length <= MAX_QUERY_CHARS) return q;
  const cut = q.slice(0, MAX_QUERY_CHARS);
  const lastSpace = cut.lastIndexOf(" ");
  return (lastSpace > 0 ? cut.slice(0, lastSpace) : cut).trim();
}

/** Drops cache entries nobody will read again, so the map stays small over a long-running server. */
function pruneExpired(): void {
  const now = Date.now();
  for (const [k, v] of cache) if (v.expires <= now) cache.delete(k);
}

/** The search itself: which hits exist, or a confirmed empty answer. Not cacheable on a transient failure. */
async function fetchHits(query: string): Promise<{ hits: PixabayHit[] | null; cacheable: boolean }> {
  const url = `https://pixabay.com/api/?key=${encodeURIComponent(KEY())}&q=${encodeURIComponent(toQuery(query))}&image_type=photo&safesearch=true&per_page=3`;
  const res = await fetch(url, { signal: AbortSignal.timeout(15_000) });
  if (res.status === 429) {
    cooldownUntil = Date.now() + 60_000;
    return { hits: null, cacheable: false };
  }
  if (!res.ok) return { hits: null, cacheable: false };
  const body = (await res.json().catch(() => null)) as { hits?: { pageURL?: string; user?: string; webformatURL?: string }[] } | null;
  const hits = (body?.hits ?? []).filter((h): h is PixabayHit => Boolean(h.webformatURL && h.pageURL));
  return { hits: hits.length ? hits : null, cacheable: true };
}

/** One hit's bytes. Null (try the next hit) on anything that is this hit's own fault, not the network's. */
async function downloadPhoto(hit: PixabayHit): Promise<PixabayPhoto | null> {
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
 * its emoji instead; the lesson never waits or fails for this. Called again
 * for the same query within 24h (a redraw, or another slide with the same
 * scene) advances to the search's next hit, without a new search request
 * (H331 #6) - only downloading a hit is repeated, never the search itself.
 */
export async function searchPhoto(query: string): Promise<PixabayPhoto | undefined> {
  if (!canUsePixabay() || !query.trim()) return undefined;
  await assertPaidWorkAllowed();
  const key = cacheKey(query);
  let entry = cache.get(key);
  if (!entry || entry.expires <= Date.now()) {
    if (Date.now() < cooldownUntil) return undefined;
    let outcome: { hits: PixabayHit[] | null; cacheable: boolean };
    let ok = false;
    try {
      outcome = await fetchHits(query);
      ok = outcome.hits !== null;
    } catch (e) {
      console.warn("[pixabay]", e instanceof Error ? e.message : e);
      outcome = { hits: null, cacheable: false };
    } finally {
      recordUsage({ provider: "pixabay", model: "pixabay-api", meter: "images_free", units: 1, ok, purpose: "image" });
    }
    if (!outcome.cacheable) return undefined;
    pruneExpired();
    entry = { expires: Date.now() + CACHE_MS, hits: outcome.hits, next: 0 };
    cache.set(key, entry);
  }
  if (!entry.hits) return undefined;
  for (let tries = 0; tries < entry.hits.length; tries++) {
    const hit = entry.hits[entry.next % entry.hits.length];
    entry.next++;
    const photo = await downloadPhoto(hit);
    if (photo) return photo;
  }
  return undefined;
}
