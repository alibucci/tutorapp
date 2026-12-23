/**
 * Pixabay photo search (F04-T04 stage 1, decision D46): teen/adult slides
 * only, never hotlinked, cached 24h per Pixabay's own API rule, and graceful
 * on a missing result, a rate limit, or an unreachable service - a slide with
 * no photo just keeps its emoji. No real service is called: fetch is
 * replaced here. Fictional lessons only. Run with `npm test`.
 */
import assert from "node:assert/strict";
import { test } from "node:test";

process.env.PIXABAY_PHOTOS = "on";
process.env.PIXABAY_API_KEY = "test-only-key";

const { canUsePixabay, searchPhoto } = await import("../src/lib/pixabaySearch.ts");

const PNG = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);

function stub(hits, { imageStatus = 200 } = {}) {
  const calls = [];
  const real = globalThis.fetch;
  globalThis.fetch = async (url) => {
    const u = String(url);
    calls.push(u);
    if (u.includes("pixabay.com/api/")) {
      return new Response(JSON.stringify({ hits }), { status: 200 });
    }
    return new Response(PNG, { status: imageStatus, headers: { "Content-Type": "image/png" } });
  };
  return { calls, restore: () => { globalThis.fetch = real; } };
}

test("off by default: no flag or key, no call made", async () => {
  delete process.env.PIXABAY_PHOTOS;
  try {
    assert.ok(!canUsePixabay());
    assert.equal(await searchPhoto("a busy market"), undefined);
  } finally {
    process.env.PIXABAY_PHOTOS = "on";
  }
});

test("a found photo is downloaded, never left as a pixabay.com URL, with its credit", async () => {
  const { calls, restore } = stub([{ id: 1, pageURL: "https://pixabay.com/photos/1", webformatURL: "https://pixabay.com/x/1.jpg", user: "Jane" }]);
  try {
    const photo = await searchPhoto("a busy market, query A");
    assert.ok(photo);
    assert.equal(photo.ext, "png");
    assert.deepEqual(photo.credit, { name: "Jane", sourceUrl: "https://pixabay.com/photos/1" });
    assert.ok(calls.some((u) => u.includes("pixabay.com/api/")), "the search API was called");
    assert.ok(calls.some((u) => u.includes("/x/1.jpg")), "the chosen photo's bytes were fetched");
  } finally {
    restore();
  }
});

test("no safe/relevant result: undefined, no broken slide", async () => {
  const { restore } = stub([]);
  try {
    assert.equal(await searchPhoto("nothing relevant, query B"), undefined);
  } finally {
    restore();
  }
});

test("repeat query within 24h reuses the cached search, no second search request", async () => {
  const { calls, restore } = stub([{ id: 2, pageURL: "https://pixabay.com/photos/2", webformatURL: "https://pixabay.com/x/2.jpg", user: "Max" }]);
  try {
    const first = await searchPhoto("a classroom, query C");
    const searchesBefore = calls.filter((u) => u.includes("pixabay.com/api/")).length;
    const second = await searchPhoto("A Classroom, Query C");
    const searchesAfter = calls.filter((u) => u.includes("pixabay.com/api/")).length;
    assert.equal(searchesAfter, searchesBefore, "no new search request for the same topic, case/spacing aside");
    // One hit on offer both times: the download (not the search) is repeated.
    assert.deepEqual(second, first);
  } finally {
    restore();
  }
});

test("a second call for the same query, with several hits on offer, gives a different one - a redraw must not repeat the same photo (H331 #6)", async () => {
  const { calls, restore } = stub([
    { id: 10, pageURL: "https://pixabay.com/photos/10", webformatURL: "https://pixabay.com/x/10.jpg", user: "A" },
    { id: 11, pageURL: "https://pixabay.com/photos/11", webformatURL: "https://pixabay.com/x/11.jpg", user: "B" },
    { id: 12, pageURL: "https://pixabay.com/photos/12", webformatURL: "https://pixabay.com/x/12.jpg", user: "C" },
  ]);
  try {
    const first = await searchPhoto("a farm, query F");
    const second = await searchPhoto("a farm, query F");
    const third = await searchPhoto("a farm, query F");
    const fourth = await searchPhoto("a farm, query F");
    assert.notDeepEqual(first.credit, second.credit);
    assert.notDeepEqual(second.credit, third.credit);
    assert.deepEqual(fourth.credit, first.credit, "wraps back to the first hit after the last");
    assert.equal(calls.filter((u) => u.includes("pixabay.com/api/")).length, 1, "still only one search request for all four calls");
  } finally {
    restore();
  }
});

test("a query over 100 characters is cut at a word, not mid-word or silently dropped", async () => {
  const long = "a ".repeat(60) + "classroom scene";
  assert.ok(long.length > 100);
  const { calls, restore } = stub([{ id: 20, pageURL: "https://pixabay.com/photos/20", webformatURL: "https://pixabay.com/x/20.jpg", user: "Q" }]);
  try {
    const photo = await searchPhoto(long);
    assert.ok(photo, "a long scene still returns a photo, not silent failure");
    const searchUrl = calls.find((u) => u.includes("pixabay.com/api/"));
    const q = decodeURIComponent(new URL(searchUrl).searchParams.get("q") ?? "");
    assert.ok(q.length <= 100, `query sent was ${q.length} chars`);
    assert.ok(!/\s$/.test(q) && long.startsWith(q.trimEnd()), "cut at a word boundary, not mid-word");
  } finally {
    restore();
  }
});

test("a transient failure (rate limit, server error, bad download) is not cached as 'no result' for 24h (H331 #2)", async () => {
  const real = globalThis.fetch;
  let searchStatus = 500;
  globalThis.fetch = async (url) =>
    String(url).includes("pixabay.com/api/") ? new Response("", { status: searchStatus }) : new Response(PNG, { status: 200 });
  try {
    assert.equal(await searchPhoto("server error, query G"), undefined);
    searchStatus = 200;
    const { restore } = stub([{ id: 30, pageURL: "https://pixabay.com/photos/30", webformatURL: "https://pixabay.com/x/30.jpg", user: "R" }]);
    try {
      const photo = await searchPhoto("server error, query G");
      assert.ok(photo, "retried instead of being stuck with the cached failure");
    } finally {
      restore();
    }
  } finally {
    globalThis.fetch = real;
  }
});

test("a genuine empty answer (no hits) is cached - a second call makes no new search request", async () => {
  const { calls, restore } = stub([]);
  try {
    assert.equal(await searchPhoto("nothing relevant, query H"), undefined);
    const before = calls.filter((u) => u.includes("pixabay.com/api/")).length;
    assert.equal(await searchPhoto("nothing relevant, query H"), undefined);
    assert.equal(calls.filter((u) => u.includes("pixabay.com/api/")).length, before, "a real empty answer is cached too");
  } finally {
    restore();
  }
});

test("a 429 stands every query down for a while, not just the one that hit it", async () => {
  const real = globalThis.fetch;
  globalThis.fetch = async (url) => (String(url).includes("pixabay.com/api/") ? new Response("", { status: 429 }) : new Response(PNG, { status: 200 }));
  try {
    assert.equal(await searchPhoto("rate limited topic, query D"), undefined);
    let called = false;
    globalThis.fetch = async () => { called = true; return new Response(JSON.stringify({ hits: [] }), { status: 200 }); };
    assert.equal(await searchPhoto("a different topic entirely, query E"), undefined);
    assert.ok(!called, "the cooldown skipped the request rather than hitting Pixabay again");
  } finally {
    globalThis.fetch = real;
  }
});
