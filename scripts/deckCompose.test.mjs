/**
 * How a deck is composed (F04 v1.1 stage 0, deckCompose.ts): each slide's
 * composition is picked from what it holds, neighbours differ, the tutor's
 * own choice wins, nothing is random, and a lesson's art direction is the
 * same every time it is drawn. Fictional lessons only. Run with `npm test`.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { ART_CHOICES, artFor, composeDeck, drawnLayout, fittingVariants, validArt, variantsFor } from "../src/lib/deckCompose.ts";
import { ART_PALETTES } from "../src/lib/deckTheme.ts";
import { DECK_THEMES, SLIDE_VARIANTS } from "../src/lib/types.ts";

const fixture = (name) => JSON.parse(readFileSync(new URL(`./fixtures/${name}`, import.meta.url), "utf8"));
const VARIANTS = fixture("deck-variants.json");
const LAYOUTS = fixture("deck-layouts.json");
/** The fixture as a lesson comes from the planner: nobody has chosen a composition. */
const plain = (slides) => slides.map(({ variant, ...s }) => s);

const slide = (id, more) => ({ id, part: "words", title: "A title", ...more });
const best = (s, theme = "teen") => fittingVariants(s, drawnLayout(s), theme)[0];

test("the same slides always get the same compositions, and a lesson the same art", () => {
  for (const theme of DECK_THEMES) {
    const a = variantsFor(plain(VARIANTS.slides), theme);
    const b = variantsFor(structuredClone(plain(VARIANTS.slides)), theme);
    assert.deepEqual(a, b);
    assert.deepEqual(artFor(VARIANTS.card, theme), artFor({ ...VARIANTS.card }, theme));
    assert.deepEqual(composeDeck(VARIANTS.slides, VARIANTS.card, theme), composeDeck(VARIANTS.slides, VARIANTS.card, theme));
  }
});

test("every composition is one its layout has", () => {
  for (const theme of [undefined, ...DECK_THEMES]) {
    for (const deck of [VARIANTS, LAYOUTS]) {
      const v = variantsFor(plain(deck.slides), theme);
      deck.slides.forEach((s, k) => assert.ok(SLIDE_VARIANTS[drawnLayout(s)].includes(v[k]), `${s.id}: ${v[k]}`));
    }
  }
});

test("content decides: steps, cards, a rule, or a list", () => {
  const steps = slide("s", { layout: "concept", points: ["First, open the map.", "Then, find the station.", "Finally, buy a ticket."] });
  assert.equal(best(steps), "steps");
  const cards = slide("c", { layout: "concept", points: ["The library is quiet.", "The market is busy.", "The park is green."] });
  assert.equal(best(cards), "cards");
  const rule = slide("r", {
    layout: "concept",
    points: ["Use next to when two things are side by side.", "The bank is next to the shop.", "My desk is next to the window."],
  });
  assert.equal(best(rule), "rule");
  const long = slide("l", { layout: "concept", points: Array.from({ length: 6 }, (_, k) => `A longer point number ${k} that goes on for a while`) });
  assert.equal(best(long), "list");
  // Steps only when the points are a sequence: four facts are not steps.
  assert.ok(!fittingVariants(cards, "concept", "teen").includes("steps"));
});

test("content decides: words in a spotlight, rows, or a grid", () => {
  const terms = (n, meaning) => Array.from({ length: n }, (_, k) => ({ word: `word${k}`, meaning }));
  assert.equal(best(slide("v", { layout: "vocab", terms: terms(2, "short") })), "spotlight");
  assert.equal(best(slide("v", { layout: "vocab", terms: terms(5, "a meaning that is long enough to need a whole line") })), "rows");
  assert.equal(best(slide("v", { layout: "vocab", terms: terms(6, "short") })), "grid");
  // The youngest never get a glossary of rows.
  const youngRows = fittingVariants(slide("v", { layout: "vocab", terms: terms(5, "a meaning that is long enough to need a whole line") }), "vocab", "young");
  assert.ok(!youngRows.includes("rows"));
});

test("content decides: a lead question, cards, or a list of prompts", () => {
  assert.equal(best(slide("q", { layout: "discussion", points: ["What would you build in your town?"] })), "lead");
  assert.equal(best(slide("q", { layout: "discussion", points: ["One?", "Two?", "Three?"] })), "cards");
  assert.equal(best(slide("q", { layout: "discussion", points: ["1?", "2?", "3?", "4?", "5?", "6?"] })), "list");
});

test("content decides: a picture splits the slide, a short line is a statement, otherwise a hero", () => {
  assert.equal(best(slide("f", { image: "x.png", text: "Buses and trains" })), "split");
  assert.equal(best(slide("f", { icon: "bus", text: "Buses and trains" })), "split");
  assert.equal(best(slide("f", { title: "Let's go!" })), "statement");
  assert.equal(best(slide("f", { title: "Let's go!", text: "A line under it" })), "hero");
  assert.equal(best(slide("f", { title: "Let's go!", emoji: "🚌", text: "A line" })), "hero");
  // An icon the bundled set does not have is no picture.
  assert.equal(best(slide("f", { icon: "no-such-icon", text: "A line" })), "hero");
});

test("content decides: a recap is a checklist, a two-column table a versus, a play for teens", () => {
  assert.equal(best(slide("w", { layout: "recap", points: ["One", "Two"] })), "checklist");
  const two = slide("t", { layout: "compare", table: { head: ["City", "Country"], rows: [["busy", "quiet"], ["tall", "low"]] } });
  assert.equal(best(two), "versus");
  const three = slide("t", { layout: "compare", table: { head: ["A", "B", "C"], rows: [["1", "2", "3"]] } });
  assert.equal(best(three), "table");
  const many = slide("t", { layout: "compare", table: { head: ["A", "B"], rows: Array.from({ length: 6 }, () => ["x", "y"]) } });
  assert.equal(best(many), "table");
  const lines = [{ who: "Ana", line: "Hi" }, { who: "Ben", line: "Hello" }];
  assert.equal(best(slide("d", { layout: "dialogue", lines }), "young"), "chat");
  assert.equal(best(slide("d", { layout: "dialogue", lines }), "adult"), "script");
  assert.equal(best(slide("d", { layout: "dialogue", lines: [...lines, { who: "Cy", line: "Hey" }] }), "primary"), "script");
});

test("two neighbours never share a composition when another one fits", () => {
  const pts = (k) => [`The library is quiet ${k}.`, `The market is busy ${k}.`, `The park is green ${k}.`];
  const slides = [0, 1, 2, 3].map((k) => slide(`c${k}`, { layout: "concept", points: pts(k) }));
  const v = variantsFor(slides, "teen");
  for (let k = 1; k < v.length; k++) assert.notEqual(v[k], v[k - 1], `${k}: ${v.join(",")}`);
  // Across a whole lesson too.
  for (const theme of DECK_THEMES) {
    const deck = plain(VARIANTS.slides);
    const out = variantsFor(deck, theme);
    for (let k = 1; k < deck.length; k++) {
      const L = drawnLayout(deck[k]);
      if (L !== drawnLayout(deck[k - 1]) || out[k] !== out[k - 1]) continue;
      assert.equal(fittingVariants(deck[k], L, theme).length, 1, `${theme} ${deck[k].id}: ${out[k]} twice, though another fits`);
    }
  }
  // A slide the tutor fixed counts as a neighbour too.
  const fixed = [slide("a", { layout: "concept", points: pts(0) }), { ...slide("b", { layout: "concept", points: pts(1) }), variant: "cards" }];
  assert.notEqual(variantsFor(fixed, "teen")[0], "cards");
});

test("the tutor's choice wins when the layout has it, and is ignored when it does not", () => {
  const s = slide("x", { layout: "concept", points: ["One long point that is not a step at all.", "Another one."], variant: "steps" });
  assert.equal(variantsFor([s], "adult")[0], "steps", "a valid choice wins even where the deck would pick another");
  assert.equal(variantsFor([s])[0], "steps", "and in a deck without a look");
  const bad = { ...s, variant: "versus" };
  assert.notEqual(variantsFor([bad], "adult")[0], "versus");
  assert.equal(variantsFor([{ ...s, variant: "<b>x</b>" }], "adult")[0], variantsFor([{ ...s, variant: undefined }], "adult")[0]);
  // A layout without its content is a plain slide, and its variants are the plain slide's.
  assert.equal(drawnLayout(slide("e", { layout: "vocab", terms: [] })), "focus");
  assert.equal(variantsFor([slide("e", { layout: "vocab", terms: [], variant: "grid" })], "teen")[0] === "grid", false);
});

test("without a look, every slide keeps its layout's first composition", () => {
  const v = variantsFor(plain(VARIANTS.slides));
  VARIANTS.slides.forEach((s, k) => assert.equal(v[k], SLIDE_VARIANTS[drawnLayout(s)][0], s.id));
});

test("art: one lesson always the same, lessons not all alike, none without a look", () => {
  for (const theme of DECK_THEMES) {
    const a = artFor({ id: "card-1", topic: "At the zoo" }, theme);
    assert.deepEqual(a, artFor({ id: "card-1", topic: "At the zoo" }, theme));
    assert.ok(Object.keys(ART_PALETTES[theme]).includes(a.palette), `${theme}: its own palette`);
    assert.ok(ART_CHOICES[theme].shape.includes(a.shape) && ART_CHOICES[theme].accent.includes(a.accent) && ART_CHOICES[theme].type.includes(a.type));
    const seen = new Set();
    for (let k = 0; k < 40; k++) seen.add(JSON.stringify(artFor({ id: `card-${k}`, topic: `Topic ${k}` }, theme)));
    assert.ok(seen.size >= 4, `${theme}: ${seen.size} different arts for 40 lessons`);
  }
  assert.equal(artFor({ id: "card-1", topic: "At the zoo" }), undefined);
  assert.equal(artFor({ id: "card-1", topic: "At the zoo" }, "poster"), undefined);
  assert.equal(composeDeck([], { id: "c" }).art, undefined);
});

test("an art direction from outside is used only when the look has all of it", () => {
  assert.deepEqual(validArt({ palette: "slate", shape: "soft", accent: "bar", type: "serif-head" }, "adult"), {
    palette: "slate",
    shape: "soft",
    accent: "bar",
    type: "serif-head",
  });
  assert.equal(validArt({ palette: "sunny", shape: "soft", accent: "bar", type: "sans" }, "adult"), undefined, "a palette of another look");
  assert.equal(validArt({ palette: "slate", shape: "blob", accent: "bar", type: "sans" }, "adult"), undefined);
  assert.equal(validArt({ palette: "slate", shape: "soft", accent: "bar", type: "sans" }), undefined);
  assert.equal(validArt("slate", "adult"), undefined);
});
