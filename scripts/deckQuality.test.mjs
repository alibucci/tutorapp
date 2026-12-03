/**
 * The checks on the finished slides (F04-T06 v1.1, deckQuality.ts): what a
 * composition really draws (counted from the deck's own page script, so the
 * table in deckQuality.ts cannot drift from deck.ts), the checks the tutor
 * reads, which slides may be shortened and when a shorter version may
 * replace a slide.
 *
 * Runs the deck's own page script in the stand-in browser (deckDom.mjs).
 * Fictional lessons only. Run with `npm test`.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { renderDeck } from "../src/lib/deck.ts";
import {
  FULL_FIT,
  MeasureIn,
  SHORTEN_MAX,
  SHOWS,
  crowded,
  currentMeasure,
  deckVersion,
  hiddenOn,
  shortenWish,
  shorterEnough,
  slideChecks,
  toShorten,
} from "../src/lib/deckQuality.ts";
import { checkLesson } from "../src/lib/lessonCheck.ts";
import { SLIDE_VARIANTS } from "../src/lib/types.ts";
import { deckInput, runDeck } from "./deckDom.mjs";

const many = (n, f) => Array.from({ length: n }, (_, k) => f(k));

/** A slide of `layout` holding more than any composition shows. */
function fullSlide(layout, variant) {
  const base = { id: `s-${layout}-${variant || "plain"}`, part: "activity", layout, title: `A ${layout} slide`, ...(variant && { variant }) };
  switch (layout) {
    case "concept":
      return { ...base, points: ["Use the past simple for finished actions.", ...many(13, (k) => `I walked ${k + 1} km`)] };
    case "discussion":
    case "recap":
      return { ...base, points: many(14, (k) => `Point number ${k + 1}`) };
    case "vocab":
      return { ...base, terms: many(14, (k) => ({ word: `word${k + 1}`, meaning: `meaning ${k + 1}` })) };
    case "reading":
      return { ...base, passage: "Tom went to the market. He bought apples and bread.", points: many(9, (k) => `Question ${k + 1}?`) };
    case "dialogue":
      return { ...base, lines: many(14, (k) => ({ who: k % 2 ? "Ana" : "Ben", line: `Line ${k + 1}` })) };
    case "compare":
      return { ...base, table: { head: ["Now", "Before", "Later"], rows: many(12, (k) => [`a${k}`, `b${k}`, `c${k}`]) } };
    default:
      throw new Error(layout);
  }
}

/** The data-el references drawn on the tutor's slide: one per item shown. */
function drawnItems(page) {
  const refs = [];
  const walk = (el) => {
    if (!el || !el.childNodes) return;
    const r = el.attrs?.["data-el"];
    if (r) refs.push(r);
    el.childNodes.forEach(walk);
  };
  walk(page.byId("cur"));
  return new Set(refs.map((r) => r.replace(/^(points|terms|lines|table\.rows)\.(\d+).*$/, "$1.$2"))).size;
}

function render(slide, theme) {
  const html = renderDeck(deckInput({ title: "Test", card: { id: "c1", topic: "Test", words: [], goal: "" }, slides: [slide] }, theme ? { theme } : {}));
  return runDeck(html);
}

test("the table of what each composition shows matches what the deck draws", () => {
  for (const [L, variants] of Object.entries(SHOWS.composed)) {
    for (const [variant, shows] of Object.entries(variants)) {
      assert.ok(SLIDE_VARIANTS[L].includes(variant), `${L}/${variant} is a real composition`);
      const s = fullSlide(L, variant);
      assert.equal(drawnItems(render(s, "teen")), shows.items, `${L}/${variant} draws ${shows.items}`);
      assert.equal(hiddenOn(s, variant, true).items, Math.max(0, (s.points ?? s.terms ?? s.lines ?? s.table.rows).length - shows.items));
    }
  }
  for (const [L, variants] of Object.entries(SHOWS.plain)) {
    const s = fullSlide(L, undefined);
    assert.equal(drawnItems(render(s, undefined)), variants[""].items, `${L} without a look draws ${variants[""].items}`);
  }
});

test("every composition of a counted layout is in the table", () => {
  for (const L of Object.keys(SHOWS.composed)) {
    assert.deepEqual(Object.keys(SHOWS.composed[L]).sort(), [...SLIDE_VARIANTS[L]].sort(), L);
  }
});

test("a versus shows two columns: a third is hidden", () => {
  const s = { ...fullSlide("compare", "versus"), table: { head: ["A", "B", "C"], rows: [["1", "2", "3"]] } };
  assert.deepEqual(hiddenOn(s, "versus", true), { items: 0, columns: 1 });
  assert.deepEqual(hiddenOn(s, "table", true), { items: 0, columns: 0 });
});

const slide = (id, fields = {}) => ({ id, part: "activity", title: `Title ${id}`, ...fields });

test("the checks: hidden items, a plain slide, a line twice", () => {
  const slides = [
    // The tutor chose cards for five points: one is left out.
    slide("a", { layout: "concept", variant: "cards", points: ["one", "two", "three", "four", "five"] }),
    // Meant as words, with none: drawn plain.
    slide("b", { layout: "vocab", terms: [] }),
    slide("c", { title: "Title b" }),
    slide("d", { layout: "recap", points: ["Same line", "same  line"] }),
  ];
  const items = slideChecks(slides, { theme: "teen" });
  const by = (code) => items.filter((i) => i.code === code).map((i) => i.text);
  assert.match(by("slide-hidden")[0], /^Slide 1 shows only part of what it holds: 1 point is left out as "\+ 1 more"/);
  assert.match(by("slide-plain")[0], /^Slide 2 shows as a plain slide/);
  // One title over two slides is normal; one line twice on a slide is not.
  assert.equal(by("slide-repeat").length, 1);
  assert.match(by("slide-repeat")[0], /^Slide 4 has the same line twice/);
  // Without a look the deck draws a list of eight: nothing is hidden.
  assert.equal(slideChecks(slides, {}).filter((i) => i.code === "slide-hidden").length, 0);
});

test("a measurement counts only for the slides it measured", () => {
  const slides = [slide("a", { layout: "concept", points: ["x", "y"] }), slide("b"), slide("q", { layout: "check" })];
  const version = deckVersion(slides);
  const rendered = {
    version,
    at: "2026-12-04T00:00:00Z",
    slides: [
      { id: "a", fit: 0.62, scrolls: false },
      { id: "b", fit: 1, scrolls: false },
      { id: "q", fit: 0.56, scrolls: true },
    ],
  };
  const full = slideChecks(slides, { rendered }).filter((i) => i.code === "slide-full");
  // The quiz is drawn by the live script in a lesson: not judged here.
  assert.equal(full.length, 1);
  assert.match(full[0].text, /^Slide 1 is too full for the screen/);
  // The slides changed since: the old measurement says nothing.
  const changed = [{ ...slides[0], title: "New" }, slides[1], slides[2]];
  assert.notEqual(deckVersion(changed), version);
  assert.equal(currentMeasure(rendered, changed), undefined);
  assert.equal(slideChecks(changed, { rendered }).filter((i) => i.code === "slide-full").length, 0);
});

test("crowded: turned down past the line, or still scrolling", () => {
  assert.equal(crowded({ fit: 1, scrolls: false }), false);
  assert.equal(crowded({ fit: FULL_FIT, scrolls: false }), false);
  assert.equal(crowded({ fit: FULL_FIT - 0.06, scrolls: false }), true);
  assert.equal(crowded({ fit: 1, scrolls: true }), true);
});

test("which slides may be shortened: the model's own, not a quiz, once each, a few at a time", () => {
  const slides = [
    slide("a", { layout: "concept", points: ["x"] }),
    slide("b", { layout: "concept", points: ["x"], editedAt: "2026-12-03T10:00:00Z" }),
    slide("c", { layout: "check" }),
    slide("d"),
    slide("e"),
    slide("f"),
    slide("g"),
  ];
  const rendered = { version: deckVersion(slides), at: "x", slides: slides.map((s) => ({ id: s.id, fit: 0.56, scrolls: true })) };
  assert.deepEqual(toShorten(slides, rendered, undefined), ["a", "d", "e"]);
  assert.equal(SHORTEN_MAX, 3);
  // Tried already: never again, whatever came of it.
  assert.deepEqual(toShorten(slides, rendered, { at: "x", tried: ["a", "d", "e"], shortened: ["d"] }), ["f", "g"]);
  // A stale measurement starts nothing.
  assert.deepEqual(toShorten(slides, { ...rendered, version: "old" }, undefined), []);
  // Fits: nothing to do.
  const fine = { ...rendered, slides: slides.map((s) => ({ id: s.id, fit: 0.9, scrolls: false })) };
  assert.deepEqual(toShorten(slides, fine, undefined), []);
});

test("a shorter version replaces the slide only when it keeps the layout and the words, and is shorter", () => {
  const before = slide("v", {
    layout: "vocab",
    title: "Words for the market today",
    terms: [
      { word: "apple", meaning: "a round red or green fruit that grows on trees" },
      { word: "bread", meaning: "a food made from flour, water and yeast, baked" },
    ],
  });
  const shorter = { ...before, terms: [{ word: "apple", meaning: "a fruit" }, { word: "bread", meaning: "baked food" }] };
  assert.equal(shorterEnough(before, shorter), undefined);
  assert.equal(shorterEnough(before, { ...shorter, terms: [shorter.terms[0]] }), "a word to learn was left out");
  assert.equal(shorterEnough(before, { ...before }), "it was not shorter");
  assert.equal(shorterEnough(before, { ...shorter, layout: "concept", points: ["apple"] }), "it came back in another layout");
  assert.equal(shorterEnough(slide("p", { title: "Long title here" }), slide("p", { title: "" })), "it came back empty");
});

test("the wish keeps what the slide teaches", () => {
  assert.match(shortenWish(slide("v", { layout: "vocab", terms: [{ word: "a" }] })), /every word on it/);
  assert.match(shortenWish(slide("r", { layout: "reading", passage: "Some text to read here." })), /same questions/);
  assert.match(shortenWish(slide("x")), /Add nothing new and change nothing the lesson teaches/);
});

test("what the editor sends is ids and numbers, and no more than a lesson has", () => {
  assert.ok(MeasureIn.safeParse({ version: "abc", slides: [{ id: "s1", fit: 0.74, scrolls: false }] }).success);
  assert.ok(!MeasureIn.safeParse({ version: "abc", slides: [{ id: "s1", fit: 3, scrolls: false }] }).success);
  assert.ok(!MeasureIn.safeParse({ version: "abc", slides: many(41, (k) => ({ id: `s${k}`, fit: 1, scrolls: false })) }).success);
});

test("the lesson checks carry the slide checks, for the look the deck is drawn in", () => {
  const slides = [slide("a", { layout: "concept", variant: "steps", points: ["First a", "Then b", "Next c", "Then d", "Finally e"], activityId: "a1" })];
  const card = {
    topic: "T",
    goal: "G",
    words: [],
    blueprint: {
      version: 1,
      madeAt: "2026-12-01T00:00:00Z",
      minutes: 10,
      approach: "",
      skills: [],
      prerequisites: [],
      objectives: [{ id: "o1", text: "Say it" }],
      activities: [{ id: "a1", type: "explanation", title: "Explain", minutes: 10, objectives: ["o1"], instructions: "Explain.", materials: [] }],
    },
    materials: { slides, sheets: [], videos: [], builtAt: "2026-12-02T00:00:00Z", blueprintVersion: 1 },
  };
  const withLook = checkLesson(card, { minutes: 10, theme: "adult" }).filter((i) => i.code === "slide-hidden");
  assert.equal(withLook.length, 1);
  assert.equal(checkLesson(card, { minutes: 10 }).filter((i) => i.code === "slide-hidden").length, 0);
});
