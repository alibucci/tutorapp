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

test("repeat query within 24h reuses the cached result, no second request", async () => {
  const { calls, restore } = stub([{ id: 2, pageURL: "https://pixabay.com/photos/2", webformatURL: "https://pixabay.com/x/2.jpg", user: "Max" }]);
  try {
    const first = await searchPhoto("a classroom, query C");
    const before = calls.length;
    const second = await searchPhoto("A Classroom, Query C");
    assert.equal(calls.length, before, "no new request for the same topic, case/spacing aside");
    assert.deepEqual(second, first);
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
