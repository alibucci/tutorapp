/**
 * Pictures on slides (F04-T04, decision D46): drawn ones for children always
 * carry the service's visible AI label; teens and adults get a Pixabay photo
 * instead, never a drawing made for a child. No real service is called:
 * fetch is replaced here. Fictional lessons only. Run with `npm test`.
 */
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

process.chdir(mkdtempSync(path.join(tmpdir(), "aloudli-pictures-")));

const { photoPicturesFor, slidePicturesFor, wanted } = await import("../src/lib/planImages.ts");

const materials = {
  slides: [
    { id: "s1", title: "Farm", picture: "a cow in a field" },
    { id: "s2", title: "Done", picture: "a duck", image: "already.png" },
    { id: "s3", title: "Words" },
  ],
  sheets: [{ id: "c", kind: "coloring", title: "Colour", items: ["cow"], picture: "a cow" }],
  videos: [],
  builtAt: "",
};

test("slides are drawn for children, a Pixabay photo for teens/adults; the colouring page for anyone", () => {
  for (const theme of ["young", "primary"]) {
    assert.ok(slidePicturesFor(theme));
    assert.ok(!photoPicturesFor(theme));
    const w = wanted(materials, theme);
    assert.deepEqual(w.map((x) => x.id), ["c", "s1"], `${theme}: the colouring page, then the slide without one`);
    assert.equal(w[1].provider, "wan");
  }
  for (const theme of ["teen", "adult"]) {
    assert.ok(!slidePicturesFor(theme));
    assert.ok(photoPicturesFor(theme));
    const w = wanted(materials, theme);
    assert.deepEqual(w.map((x) => x.id), ["c", "s1"], `${theme}: the colouring page, then the slide to search a photo for`);
    assert.equal(w[1].provider, "pixabay");
    assert.equal(w[1].prompt, "a cow in a field", "the slide's own short scene is the search query as-is");
  }
  assert.ok(!slidePicturesFor(undefined) && !photoPicturesFor(undefined));
  assert.deepEqual(wanted(materials, undefined).map((x) => x.id), ["c"], "no look: no slide picture of either kind");
  assert.match(wanted(materials, "young")[1].prompt, /for children learning English/);
});

test("every picture asked of the service carries the AI label", async () => {
  process.env.HOMEWORK_PICTURE_AI = "on";
  process.env.DASHSCOPE_API_KEY = "test-only";
  const sent = [];
  const real = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    const u = String(url);
    if (init?.method === "POST") {
      sent.push(JSON.parse(init.body));
      return new Response(JSON.stringify({ output: { task_id: "t1" } }), { status: 200 });
    }
    if (u.includes("/tasks/")) {
      return new Response(JSON.stringify({ output: { task_status: "SUCCEEDED", results: [{ url: "https://img.example/x.png" }] } }), { status: 200 });
    }
    return new Response(new Uint8Array([137, 80, 78, 71]), { status: 200, headers: { "Content-Type": "image/png" } });
  };
  try {
    const { drawPictures } = await import("../src/lib/imageGen.ts");
    await drawPictures("a cow", 1).catch(() => {});
    assert.equal(sent.length, 1, "one drawing asked for");
    assert.equal(sent[0].parameters.watermark, true, "the service's visible AI label is on");
  } finally {
    globalThis.fetch = real;
    delete process.env.HOMEWORK_PICTURE_AI;
    delete process.env.DASHSCOPE_API_KEY;
  }
});
