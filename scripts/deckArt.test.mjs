/**
 * The composed deck (F04 v1.1 stage 0): with a look, every composition of
 * every layout draws its content, the lesson's art direction is on every
 * slide, drawn icons come only from the bundled set, the tutor's notes,
 * answers and layout notes stay off the class's screen, every named palette
 * reads, and nothing anyone wrote is read as markup. A deck without a look
 * has none of it (its snapshot is in deck.test.mjs).
 *
 * Runs the deck's own page script in the stand-in browser (deckDom.mjs).
 * Fictional lessons only. Run with `npm test`.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { renderDeck } from "../src/lib/deck.ts";
import { artFor } from "../src/lib/deckCompose.ts";
import { ART_PALETTES, artPairs } from "../src/lib/deckTheme.ts";
import { contrast } from "../src/lib/gameStyles.ts";
import { ICON_NAMES, ICON_PATHS } from "../src/lib/icons.ts";
import { DECK_THEMES, SLIDE_LAYOUTS, SLIDE_VARIANTS } from "../src/lib/types.ts";
import { deckInput, runDeck, serialize } from "./deckDom.mjs";

const fixture = (name) => JSON.parse(readFileSync(new URL(`./fixtures/${name}`, import.meta.url), "utf8"));
const VARIANTS = fixture("deck-variants.json");
const LAYOUTS = fixture("deck-layouts.json");
const QUALITY = "The text on this slide had to be made smaller to fit";

function at(html, k, opts) {
  const page = runDeck(html, opts);
  for (let n = 0; n < k; n++) page.click("next");
  return page;
}
const slideOf = (box) => box.childNodes[0];
const dataOf = (html) => JSON.parse(html.match(/<script type="application\/json" id="deck">([\s\S]*?)<\/script>/)[1]);

/** What a slide must show, whatever its composition: the content its composition has room for. */
function expected(s, variant) {
  const out = [s.title];
  const cap = { steps: 4, cards: 4, spotlight: 3, versus: 4 }[variant];
  const pts = (s.points ?? []).slice(0, cap ?? 99);
  out.push(...pts);
  for (const t of (s.terms ?? []).slice(0, cap ?? 99)) out.push(t.word, t.meaning);
  if (s.passage) out.push(s.passage);
  for (const l of s.lines ?? []) out.push(l.who, l.line);
  if (s.table) {
    const cols = variant === "versus" ? 2 : 4;
    out.push(...s.table.head.slice(0, cols), ...s.table.rows.slice(0, cap ?? 99).flatMap((r) => r.slice(0, cols)));
  }
  for (const r of s.check?.exercise.rounds ?? []) out.push(r.sentence, ...r.options);
  return out.filter(Boolean);
}

test("the fixture has every composition of every layout", () => {
  for (const L of SLIDE_LAYOUTS)
    for (const v of SLIDE_VARIANTS[L]) {
      const has = VARIANTS.slides.some((s) => (s.layout ?? "focus") === L && (s.variant ?? (L === "check" ? "live" : "")) === v);
      assert.ok(has, `${L}/${v}`);
    }
});

test("with a look, every composition draws its content, in the lesson's art direction", () => {
  for (const theme of DECK_THEMES) {
    const html = renderDeck(deckInput(VARIANTS, { theme }));
    const art = artFor(VARIANTS.card, theme);
    VARIANTS.slides.forEach((s, k) => {
      const page = at(html, k);
      const variant = s.variant ?? "live";
      for (const box of [page.byId("cur"), page.openChild()]) {
        const el = slideOf(box);
        assert.match(el.className, new RegExp(`\\bth-${theme} art sh-${art.shape} ac-${art.accent} ty-${art.type} L-${s.layout ?? "focus"} V-${variant}\\b`), `${theme} ${s.id}`);
        const shown = box.textContent;
        for (const t of expected(s, variant)) assert.ok(shown.includes(t), `${theme} ${s.id}: shows "${t}"`);
      }
    });
  }
});

test("the art direction's palette is the deck's colours, and the art is in the page data", () => {
  for (const theme of DECK_THEMES) {
    const html = renderDeck(deckInput(VARIANTS, { theme }));
    const art = artFor(VARIANTS.card, theme);
    const p = ART_PALETTES[theme][art.palette];
    assert.ok(html.includes(`--panel:${p.panel};--ink:${p.ink};--accent:${p.accent};--accent-ink:${p.accentInk};`));
    assert.ok(html.includes(`--deep:${p.deep};--deep-ink:${p.deepInk};`));
    assert.deepEqual(dataOf(html).art, art);
  }
  // Another art for the look, for a preview.
  const other = { palette: "graphite", shape: "sharp", accent: "band", type: "sans" };
  const html = renderDeck(deckInput(VARIANTS, { theme: "adult", art: other }));
  assert.deepEqual(dataOf(html).art, other);
  assert.match(slideOf(at(html, 0).byId("cur")).className, /\bart sh-sharp ac-band ty-sans\b/);
  // One the look does not have is not used.
  const wrong = renderDeck(deckInput(VARIANTS, { theme: "adult", art: { ...other, palette: "sunny" } }));
  assert.deepEqual(dataOf(wrong).art, artFor(VARIANTS.card, "adult"));
});

test("a deck without a look has no art, no compositions and no icons in it", () => {
  const html = renderDeck(deckInput(VARIANTS));
  const d = dataOf(html);
  assert.equal(d.art, undefined);
  assert.equal(d.icons, undefined);
  for (const s of d.slides) {
    assert.equal(s.variant, undefined);
    assert.equal(s.icon, undefined);
  }
  assert.ok(!html.includes(ICON_PATHS["volume-2"]), "no icon drawings in the page");
  assert.ok(!html.includes(".slide.art"));
  for (let k = 0; k < VARIANTS.slides.length; k++) assert.doesNotMatch(slideOf(at(html, k).byId("cur")).className, /\bart\b|\bV-/);
});

test("drawn icons: teens and adults instead of the emoji, children only without one, and only from the bundled set", () => {
  const slides = [
    { id: "a", part: "words", title: "School", text: "A line", emoji: "🏫", icon: "school" },
    { id: "b", part: "words", title: "No emoji", text: "A line", icon: "school" },
    { id: "c", part: "words", title: "Unknown", text: "A line", emoji: "🦄", icon: "unicorn-rainbow" },
    { id: "d", part: "words", title: "Markup", text: "A line", emoji: "🦄", icon: `"><img src=x onerror=alert(1)>` },
  ];
  const school = ICON_PATHS.school;
  for (const theme of DECK_THEMES) {
    const html = renderDeck(deckInput({ ...VARIANTS, slides }, { theme }));
    const d = dataOf(html);
    for (const name of Object.keys(d.icons)) assert.ok(ICON_NAMES.includes(name), `${name} is bundled`);
    assert.deepEqual(Object.keys(d.icons).sort(), ["school", "volume-2"]);
    assert.ok(!html.includes("unicorn-rainbow") || !JSON.stringify(d.icons).includes("unicorn"));
    assert.ok(!html.includes("<img src=x"));
    const drawn = (k) => serialize(slideOf(at(html, k).byId("cur")));
    const plain = theme === "teen" || theme === "adult";
    assert.equal(drawn(0).includes(school), plain, `${theme}: the icon on a slide with an emoji`);
    assert.equal(drawn(0).includes("🏫"), !plain, `${theme}: the emoji`);
    assert.ok(drawn(1).includes(school), `${theme}: the icon when there is no emoji`);
    assert.ok(drawn(2).includes("🦄") && !drawn(2).includes("unicorn-rainbow"), `${theme}: an unknown icon is ignored`);
    assert.ok(drawn(3).includes("🦄") && !drawn(3).includes("<img"), `${theme}: markup as an icon name is ignored`);
    // Every <svg> on a slide is ours: the viewBox of the set, and paths from ICON_PATHS.
    for (let k = 0; k < slides.length; k++) {
      for (const m of drawn(k).matchAll(/<svg [^>]*>([\s\S]*?)<\/svg>/g)) assert.ok(Object.values(ICON_PATHS).includes(m[1]), `${theme} ${k}: an svg not from the set`);
    }
  }
});

test("notes, answers and layout notes are the tutor's only, in a composed deck too", () => {
  // Every slide too full: the text is turned all the way down and still scrolls.
  const full = (el) => (/\bslide\b/.test(el.className) ? { clientHeight: 100, clientWidth: 100, scrollHeight: 300, scrollWidth: 100 } : undefined);
  for (const theme of DECK_THEMES) {
    for (const deck of [VARIANTS, LAYOUTS]) {
      const html = renderDeck(deckInput(deck, { theme }));
      deck.slides.forEach((s, k) => {
        const page = at(html, k, { measure: full });
        const childScreen = page.openChild();
        page.click("full");
        const onSlide = JSON.stringify({ ...s, notes: undefined, answers: undefined });
        for (const box of [page.byId("cur"), page.byId("nextf"), page.byId("here"), childScreen]) {
          const shown = box.textContent;
          if (s.notes) assert.ok(!shown.includes(s.notes), `${theme} ${s.id}: notes on a slide`);
          assert.ok(!shown.includes("Answers"), `${theme} ${s.id}: the answers list on a slide`);
          for (const a of s.answers ?? []) if (!onSlide.includes(a)) assert.ok(!shown.includes(a), `${theme} ${s.id}: answer "${a}"`);
          assert.ok(!shown.includes(QUALITY), `${theme} ${s.id}: the layout note on a slide`);
        }
        const notes = page.byId("notes").textContent;
        for (const a of s.answers ?? []) assert.ok(notes.includes(a));
        assert.ok(notes.includes(QUALITY), `${theme} ${s.id}: the tutor is told the slide is too full`);
        assert.ok(!page.child.document.written.includes(QUALITY));
      });
    }
  }
});

test("the layout note only when the text had to shrink a long way, and quality() for every slide", () => {
  const html = renderDeck(deckInput(VARIANTS, { theme: "teen" }));
  // Fits as it is: no note, and every slide at full size.
  const fits = (el) => (/\bslide\b/.test(el.className) ? { clientHeight: 100, clientWidth: 100, scrollHeight: 100, scrollWidth: 100 } : undefined);
  const ok = runDeck(html, { measure: fits });
  assert.ok(!ok.byId("notes").textContent.includes(QUALITY));
  const q = ok.window.AloudliDeck.quality();
  assert.deepEqual(q.map((x) => x.id), VARIANTS.slides.map((s) => s.id));
  for (const x of q) assert.deepEqual([x.fit, x.scrolls], [1, false]);
  // Too full: every slide reported.
  const full = (el) => (/\bslide\b/.test(el.className) ? { clientHeight: 100, clientWidth: 100, scrollHeight: 300, scrollWidth: 100 } : undefined);
  const bad = runDeck(html, { measure: full }).window.AloudliDeck.quality();
  for (const x of bad) assert.ok(x.fit < 0.8 && x.scrolls, x.id);
  // A deck without a look has it too.
  assert.equal(typeof runDeck(renderDeck(deckInput(LAYOUTS))).window.AloudliDeck.quality, "function");
});

test("every named palette reads: 4.5:1 for text, 3:1 for the large numbers", () => {
  for (const theme of DECK_THEMES) {
    const names = Object.keys(ART_PALETTES[theme]);
    assert.ok(names.length >= 3 && names.length <= 4, `${theme}: three or four palettes`);
    for (const name of names) {
      const p = ART_PALETTES[theme][name];
      for (const c of Object.values(p)) assert.match(c, /^#[0-9a-f]{6}$/);
      for (const pair of artPairs(p)) assert.ok(contrast(pair.fg, pair.bg) >= pair.min, `${theme}/${name}: ${pair.name} ${contrast(pair.fg, pair.bg).toFixed(2)}`);
    }
  }
});

test("every field is text, never markup, in a composed deck", () => {
  const bad = `</script><img src=x onerror=alert(1)>"'&`;
  const slides = [];
  for (const L of SLIDE_LAYOUTS)
    for (const variant of SLIDE_VARIANTS[L]) {
      const s = { id: `${L}-${variant}`, part: "words", layout: L, variant, title: bad, text: bad, notes: bad, answers: [bad], emoji: bad, say: bad, icon: bad };
      if (["concept", "discussion", "recap", "reading"].includes(L)) s.points = [bad, bad, bad];
      if (L === "vocab") s.terms = [{ word: bad, meaning: bad, emoji: bad, say: bad }];
      if (L === "reading") s.passage = bad;
      if (L === "dialogue") s.lines = [{ who: bad, line: bad }, { who: "B", line: bad }];
      if (L === "compare") s.table = { head: [bad, bad], rows: [[bad, bad]] };
      if (L === "check")
        s.check = { id: bad, version: 1, mode: "check", exercise: { kind: "choose", title: bad, topic: bad, rounds: [{ sentence: bad, options: [bad], answer: 0, why: bad }] } };
      if (L === "focus") s.harder = { title: bad, text: bad, say: bad };
      slides.push(s);
    }
  for (const theme of DECK_THEMES) {
    const html = renderDeck(deckInput({ ...VARIANTS, title: bad, card: { ...VARIANTS.card, id: bad, topic: bad }, slides }, { theme }));
    assert.ok(!html.includes("<img src=x"), `${theme}: no raw markup anywhere in the page`);
    slides.forEach((s, k) => {
      const page = at(html, k);
      if (s.harder) page.click("up");
      const out = serialize(slideOf(page.byId("cur")));
      assert.ok(!out.includes("<img src=x"), `${theme} ${s.id}: drawn as text`);
      assert.ok(page.byId("cur").textContent.includes(bad), `${theme} ${s.id}: the text is all there`);
      for (const m of out.matchAll(/<svg [^>]*>([\s\S]*?)<\/svg>/g)) assert.ok(Object.values(ICON_PATHS).includes(m[1]));
    });
  }
});

test("two emoji on one slide stay on one line, drawn smaller, so they never run into the title", () => {
  const slides = [{ id: "p", part: "activity", title: "Put the frog on green!", emoji: "🐸🟢" }, { id: "s", part: "activity", title: "A frog", emoji: "🐸" }];
  const html = renderDeck(deckInput({ title: "Frogs", card: { id: "c-frog", topic: "Frogs", words: [], goal: "" }, slides }, { theme: "young" }));
  const drawnAt = (k) => { const page = runDeck(html); for (let n = 0; n < k; n++) page.click("next"); return serialize(page.byId("cur")); };
  assert.match(drawnAt(0), /emo2 pair/);
  assert.doesNotMatch(drawnAt(1), /emo2 pair/);
});
