/**
 * The lesson deck (F04-T02/T04): every slide component draws, a slide made
 * before components draws exactly as it did, the tutor's notes and answers
 * never reach the class's screen, the look is picked by a fixed rule, and
 * nothing a model or a tutor wrote is ever read as HTML.
 *
 * The deck's slides are drawn by its own page script, so these tests run
 * that script against a small stand-in for a browser (deckDom.mjs) and read
 * what it drew. Fictional lessons only. Run with `npm test`.
 */
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { renderDeck } from "../src/lib/deck.ts";
import { bandOf, deckPalette, themeFor, themeForAges } from "../src/lib/deckTheme.ts";
import { contrast, GAME_STYLES, PLAIN_STYLE } from "../src/lib/gameStyles.ts";
import { SLIDE_LAYOUTS } from "../src/lib/types.ts";
import { deckInput, runDeck, serialize, walkDeck } from "./deckDom.mjs";

const fixture = (name) => JSON.parse(readFileSync(new URL(`./fixtures/${name}`, import.meta.url), "utf8"));
const FOCUS = fixture("deck-focus.json");
const LAYOUTS = fixture("deck-layouts.json");

/** Open a deck and go to slide `k` (0-based) in the tutor's window. */
function at(html, k, opts) {
  const page = runDeck(html, opts);
  for (let n = 0; n < k; n++) page.click("next");
  return page;
}
const slideOf = (box) => box.childNodes[0];

// --- older slides --------------------------------------------------------------

test("a slide without a layout is drawn exactly as before F04, in both windows and both modes", () => {
  const before = readFileSync(new URL("./fixtures/deck-focus-before.txt", import.meta.url), "utf8");
  const html = renderDeck(deckInput(FOCUS));
  assert.equal(walkDeck(html, "room") + "\n" + walkDeck(html, "online") + "\n", before);
});

test("a layout the renderer does not know, or one without its content, is drawn as a plain slide", () => {
  const slides = [
    { id: "a", part: "words", title: "Odd", text: "One line", layout: "poster" },
    { id: "b", part: "words", title: "Empty words", text: "No terms", layout: "vocab", terms: [] },
    { id: "c", part: "words", title: "Empty table", layout: "compare", table: { head: ["A"], rows: [] } },
  ];
  const html = renderDeck(deckInput({ ...FOCUS, slides }));
  for (let k = 0; k < slides.length; k++) {
    const el = slideOf(at(html, k).byId("cur"));
    assert.equal(el.className, "slide room");
    assert.equal(el.childNodes[1].className, "t");
  }
});

// --- every component ----------------------------------------------------------

test("every slide layout draws with its own content", () => {
  const seen = new Set(LAYOUTS.slides.map((s) => s.layout ?? "focus"));
  for (const l of SLIDE_LAYOUTS) assert.ok(seen.has(l), `the fixture has a ${l} slide`);
  const html = renderDeck(deckInput(LAYOUTS));
  LAYOUTS.slides.forEach((s, k) => {
    const el = slideOf(at(html, k).byId("cur"));
    const layout = s.layout ?? "focus";
    assert.match(el.className, layout === "focus" ? /^slide room$/ : new RegExp(`\\blay L-${layout}\\b`), s.id);
    const shown = el.textContent;
    assert.ok(shown.includes(s.title), `${s.id}: title`);
    const expected = [
      ...(s.points ?? []),
      ...(s.terms ?? []).flatMap((t) => [t.word, t.meaning]),
      ...(s.passage ? [s.passage] : []),
      ...(s.lines ?? []).flatMap((l) => [l.who, l.line]),
      ...(s.table ? [...s.table.head, ...s.table.rows.flat()] : []),
      ...(s.check ? s.check.exercise.rounds.flatMap((r) => [r.sentence, ...r.options]) : []),
    ];
    for (const t of expected) assert.ok(shown.includes(t), `${s.id}: shows "${t}"`);
  });
});

test("too much for one slide is cut with '+ N more', and the slide is marked denser", () => {
  const terms = Array.from({ length: 14 }, (_, k) => ({ word: `word${k}`, meaning: "m" }));
  const rows = Array.from({ length: 11 }, (_, k) => [`r${k}`, "x"]);
  const lines = Array.from({ length: 12 }, (_, k) => ({ who: k % 2 ? "Ann" : "Bo", line: `line ${k}` }));
  const slides = [
    { id: "v", part: "words", title: "Words", layout: "vocab", terms },
    { id: "t", part: "words", title: "Table", layout: "compare", table: { head: ["A", "B"], rows } },
    { id: "d", part: "speaking", title: "Chat", layout: "dialogue", lines },
  ];
  const html = renderDeck(deckInput({ ...FOCUS, slides }));
  const v = serialize(slideOf(at(html, 0).byId("cur")));
  assert.match(v, /class="terms denser"/);
  assert.match(v, /\+ 2 more/);
  assert.ok(!v.includes("word12"));
  const t = serialize(slideOf(at(html, 1).byId("cur")));
  assert.match(t, /class="cmp dense"/);
  assert.match(t, /\+ 3 more/);
  const d = serialize(slideOf(at(html, 2).byId("cur")));
  assert.match(d, /class="chat dense"/);
  assert.match(d, /\+ 2 more/);
});

// --- the tutor's layer ---------------------------------------------------------

test("notes and answers are in the tutor's notes panel and never on the class's screens", () => {
  const html = renderDeck(deckInput(LAYOUTS));
  LAYOUTS.slides.forEach((s, k) => {
    const page = at(html, k);
    const childScreen = page.openChild();
    page.click("full");
    const screens = [page.byId("cur"), page.byId("nextf"), page.byId("here"), childScreen].map((b) => b.textContent);
    // An answer that is also on the slide (an option to pick) is not a leak.
    const onSlide = JSON.stringify({ ...s, notes: undefined, answers: undefined });
    for (const shown of screens) {
      if (s.notes) assert.ok(!shown.includes(s.notes), `${s.id}: notes on a slide`);
      assert.ok(!shown.includes("Answers"), `${s.id}: the answers list on a slide`);
      for (const a of s.answers ?? []) if (!onSlide.includes(a)) assert.ok(!shown.includes(a), `${s.id}: answer "${a}" on a slide`);
      for (const r of s.check?.exercise.rounds ?? []) assert.ok(!shown.includes(r.why), `${s.id}: why`);
    }
    const notes = page.byId("notes").textContent;
    if (s.notes) assert.ok(notes.includes(s.notes));
    for (const a of s.answers ?? []) assert.ok(notes.includes(a), `${s.id}: the tutor sees answer ${a}`);
  });
});

test("a check slide without the live script shows the task, never the answer's order", () => {
  const build = { kind: "build", title: "Build", topic: "t", rounds: [{ answer: ["I", "played", "chess", "yesterday"], why: "" }] };
  const order = { kind: "order", title: "Order", topic: "t", rounds: [{ events: ["woke up", "ate", "went out"], why: "" }] };
  const catchEx = { kind: "catch", title: "Catch", topic: "t", rule: "past tense words", rounds: [{ word: "played", keep: true }, { word: "go", keep: false }] };
  const slides = [build, order, catchEx].map((exercise, k) => ({
    id: `k${k}`,
    part: "activity",
    title: exercise.title,
    layout: "check",
    check: { id: `c${k}`, version: 1, mode: "check", exercise },
  }));
  const html = renderDeck(deckInput({ ...FOCUS, slides }));
  const chips = (k) => {
    const out = [];
    const walk = (el) => {
      if (el.className === "opts") out.push(el.childNodes.map((c) => c.textContent));
      for (const c of el.childNodes ?? []) walk(c);
    };
    walk(at(html, k).openChild());
    return out[0];
  };
  const b = chips(0);
  assert.deepEqual([...b].sort(), [...build.rounds[0].answer].sort());
  assert.notDeepEqual(b, build.rounds[0].answer);
  const o = chips(1);
  assert.notDeepEqual(o, order.rounds[0].events);
  const c = at(html, 2).openChild().textContent;
  assert.ok(c.includes("past tense words") && c.includes("played") && c.includes("go"));
  assert.ok(!/true|false/.test(c));
});

test("check slides are handed to the live script with the right role, and it is told when the slide changes", () => {
  const calls = [];
  let left = 0;
  const AloudliLive = {
    draw(doc, box, s, role) {
      calls.push({ id: s.id, role, empty: box.childNodes.length === 0, cls: box.className });
      box.appendChild(doc.createElement("div"));
    },
    leave() {
      left++;
    },
  };
  const html = renderDeck(deckInput(LAYOUTS));
  const k = LAYOUTS.slides.findIndex((s) => s.layout === "check");
  const page = at(html, k, { extra: { AloudliLive } });
  assert.ok(left >= k, "leave() on every slide change");
  const before = left;
  assert.deepEqual(
    calls.map((c) => c.role),
    ["tutor"],
  );
  assert.ok(calls[0].empty && /\bL-check\b/.test(calls[0].cls));
  // The tutor's controls get a taller box than the 16:9 slide.
  assert.match(page.byId("cur").className, /\btall\b/);
  assert.doesNotMatch(at(html, k).byId("cur").className, /\btall\b/, "not without the live script");
  // The next slide's small preview never runs a check: the slide before it shows the plain task.
  page.openChild();
  assert.deepEqual(
    calls.slice(1).map((c) => c.role).sort(),
    ["child", "tutor"],
  );
  page.click("full");
  assert.ok(calls.slice(3).some((c) => c.role === "child"));
  assert.equal(typeof page.window.AloudliDeck.redraw, "function");
  const n = calls.length;
  page.window.AloudliDeck.redraw();
  assert.ok(calls.length > n);
  page.click("next");
  assert.equal(left, before + 1);
});

test("a live script that fails leaves the plain task on the slide", () => {
  const AloudliLive = {
    draw() {
      throw new Error("broken");
    },
  };
  const html = renderDeck(deckInput(LAYOUTS));
  const k = LAYOUTS.slides.findIndex((s) => s.layout === "check");
  const el = slideOf(at(html, k, { extra: { AloudliLive } }).byId("cur"));
  assert.match(el.className, /lay L-check/);
  assert.ok(el.textContent.includes("Yesterday I ___ football."));
});

test("where live answers go is in the tutor's page only when given, and cannot break out of its script", () => {
  const live = { endpoint: "/api/plans/p1/cards/c1/live", learners: [{ id: "s1", name: "Pip</script><b>x" }] };
  const plain = renderDeck(deckInput(LAYOUTS));
  // The live script itself names ALOUDLI_LIVE; what must be absent is the setting.
  assert.ok(!plain.includes("window.ALOUDLI_LIVE="));
  const html = renderDeck(deckInput(LAYOUTS, { live }));
  assert.ok(!html.includes("Pip</script>"));
  const page = runDeck(html);
  assert.deepEqual(page.window.ALOUDLI_LIVE, live);
  // The child's window is written from the style alone: nothing of the page's data goes into it.
  page.openChild();
  assert.ok(!page.child.document.written.includes("Pip"));
  assert.ok(!page.child.document.written.includes("ALOUDLI_LIVE"));
});

// --- escaping --------------------------------------------------------------------

test("every new field is text, never markup, in the page and on the slide", () => {
  const bad = `</script><img src=x onerror=alert(1)>"'&`;
  const slides = [
    { id: bad, part: "words", layout: "concept", title: bad, text: bad, points: [bad], notes: bad, answers: [bad], emoji: bad, say: bad },
    { id: "v", part: "words", layout: "vocab", title: bad, terms: [{ word: bad, meaning: bad, emoji: bad, say: bad }] },
    { id: "r", part: "words", layout: "reading", title: bad, passage: bad, points: [bad] },
    { id: "d", part: "words", layout: "dialogue", title: bad, lines: [{ who: bad, line: bad }] },
    { id: "t", part: "words", layout: "compare", title: bad, table: { head: [bad], rows: [[bad]] } },
    { id: "q", part: "words", layout: "discussion", title: bad, points: [bad] },
    { id: "w", part: "words", layout: "recap", title: bad, points: [bad] },
    {
      id: "k",
      part: "words",
      layout: "check",
      title: bad,
      check: { id: bad, version: 1, mode: "check", exercise: { kind: "choose", title: bad, topic: bad, rounds: [{ sentence: bad, options: [bad], answer: 0, why: bad }] } },
    },
  ];
  const html = renderDeck(deckInput({ ...LAYOUTS, title: bad, slides }, { theme: `teen"><script>alert(1)</script>` }));
  assert.ok(!html.includes("<img src=x"), "no raw markup anywhere in the page");
  assert.ok(!html.includes("<script>alert(1)"), "an unknown theme is dropped, not written");
  assert.match(html, /<div class="sheets">/);
  assert.ok(!html.includes('"theme"'), "nor put in the page's data");
  slides.forEach((s, k) => {
    const page = at(html, k);
    const out = serialize(slideOf(page.byId("cur")));
    assert.ok(!out.includes("<img src=x"), `${s.layout}: drawn as text`);
    assert.ok(page.byId("cur").textContent.includes(bad), `${s.layout}: the text is all there`);
  });
});

// --- looks ---------------------------------------------------------------------------

test("the look follows the ages: under 8, 8-12, 13-17, 18 and over", () => {
  assert.deepEqual([5, 7, 8, 13, 14, 17, 18, 40].map(bandOf), ["young", "young", "primary", "primary", "teen", "teen", "adult", "adult"]);
  assert.equal(themeForAges([]), undefined);
  assert.equal(themeForAges([NaN, -1, 400]), undefined);
  assert.equal(themeForAges([9]), "primary");
  assert.equal(themeForAges([9, 11, 12]), "primary");
});

test("a mixed group gets the youngest band next door, and no look when the bands are far apart", () => {
  assert.equal(themeForAges([7, 8, 9]), "young");
  assert.equal(themeForAges([12, 13]), "primary");
  assert.equal(themeForAges([16, 19]), "teen");
  assert.equal(themeForAges([6, 15]), undefined);
  assert.equal(themeForAges([10, 35]), undefined);
});

test("the tutor's choice wins over the ages; a card without ages goes by the learners'", () => {
  assert.equal(themeFor({ theme: "adult", audience: { ages: [6] } }), "adult");
  assert.equal(themeFor({ theme: "poster", audience: { ages: [6] } }), "young");
  assert.equal(themeFor({ audience: { ages: [15] } }, [6]), "teen");
  assert.equal(themeFor({}, [15]), "teen");
  assert.equal(themeFor({}), undefined);
});

test("a look is a class on every slide, and on the printed sheets", () => {
  for (const theme of ["young", "primary", "teen", "adult"]) {
    const html = renderDeck(deckInput(LAYOUTS, { theme, sheets: [{ kind: "wordcards", title: "Words", items: ["cow"] }] }));
    assert.match(html, new RegExp(`<div class="sheets th-${theme}\\b[^"]*">`));
    assert.match(html, /@page\{size:A4;margin:14mm\}/);
    LAYOUTS.slides.forEach((s, k) => {
      const page = at(html, k);
      assert.match(slideOf(page.byId("cur")).className, new RegExp(`\\bth-${theme}\\b`));
      assert.match(slideOf(page.openChild()).className, new RegExp(`\\bth-${theme}\\b`));
    });
  }
  const none = renderDeck(deckInput(LAYOUTS));
  assert.match(none, /<div class="sheets">/);
});

test("text on the slide reads at 4.5:1 in every palette, on the panel, the accent and the card tint", () => {
  for (const style of [...GAME_STYLES, PLAIN_STYLE, { palette: { ground: "#000000", panel: "#fafafa", ink: "#dddddd", accent: "#ffee00", accentInk: "#ffffff" } }]) {
    const p = deckPalette(style.palette);
    assert.ok(contrast(p.ink, p.panel) >= 4.5, `${style.name}: ink on panel`);
    assert.ok(contrast(p.ink, p.soft) >= 4.5, `${style.name}: ink on the card tint`);
    assert.ok(contrast(p.accentInk, p.accent) >= 4.5, `${style.name}: text on the accent`);
  }
});

// --- with the real live script (deckLive.ts) -------------------------------------

test("with the real live script, a check slide plays in both windows and the class never sees the answer", () => {
  const live = { endpoint: "/api/plans/p1/cards/c1/live", learners: [{ id: "s1", name: "Pip" }] };
  const html = renderDeck(deckInput(LAYOUTS, { live }));
  const k = LAYOUTS.slides.findIndex((s) => s.layout === "check");
  const check = LAYOUTS.slides[k].check;
  const page = runDeck(html, { withLive: true });
  for (let n = 0; n < k; n++) page.click("next");
  assert.ok(page.window.AloudliLive, "the live script is loaded");
  const tutor = serialize(page.byId("cur"));
  assert.match(tutor, /al-live/, "the tutor's slide is drawn by the live script");
  const screen = page.openChild();
  const shown = serialize(screen);
  assert.match(shown, /al-live/, "the class's slide is drawn by the live script");
  assert.ok(!shown.includes("Pip"), "no name on the class's screen");
  const round = check.exercise.rounds[0];
  if (typeof round.answer === "number" && round.why) {
    assert.ok(!shown.includes(round.why), "no explanation on the class's screen before the tutor shows it");
  }
});

// --- printed sheets for young children (CheerPlay, 8 Dec) ---------------------

const FARM = {
  title: "Farm animals",
  card: { topic: "Farm animals", words: ["cow", "pig", "duck", "sheep"], goal: "Name farm animals" },
  slides: [{ id: "s1", title: "Farm animals", points: ["cow"] }],
  wordPictures: { cow: "🐄", pig: "🐖", duck: "🦆", sheep: "🐑" },
};
const FARM_SHEETS = [
  { id: "c", kind: "wordcards", title: "Farm animals: word cards", items: ["cow", "pig", "Tractor"] },
  { id: "w", kind: "worksheet", title: "Farm animals: fill the gaps", items: ["The ___ says moo.", "The ___ says quack."], answers: ["cow", "duck"] },
  {
    id: "r",
    kind: "reading",
    title: "Farm animals: read and answer",
    text: "The cow says moo. The duck says quack.",
    items: ["Which animal says moo?", "Which animal says quack?"],
    answers: ["cow", "duck"],
  },
];
const sheetsOf = (html) => html.slice(html.indexOf('<div class="sheets'));

test("young children's sheets: pictures on word cards, circles instead of writing", () => {
  const html = sheetsOf(renderDeck(deckInput(FARM, { theme: "young", sheets: FARM_SHEETS })));
  assert.match(html, /<div class="wcard"><span>🐄<\/span><b>cow<\/b><\/div>/, "a word card shows the word's picture");
  assert.match(html, /<div class="wcard"><b>Tractor<\/b><\/div>/, "a word without a picture is the word alone");
  assert.match(html, /Circle the right word\./);
  const line = html.slice(html.indexOf("says moo."), html.indexOf("says quack."));
  const options = [...line.matchAll(/<span>(?:<i>[^<]*<\/i>)?([^<]+)<\/span>/g)].map((m) => m[1]);
  assert.equal(options.length, 3, "the answer and two other lesson words");
  assert.ok(options.includes("cow"), "the answer is among them");
  assert.equal(new Set(options).size, 3, "no word twice");
  assert.match(html, /Circle the answer\./, "a reading answer that is a lesson word gets choices from the lesson's own words");
  assert.ok(!html.includes('<div class="write"></div>'), "no line to write on");
  assert.match(html, /For the tutor: 1\. cow/, "the tutor's answers stay");
  assert.equal(sheetsOf(renderDeck(deckInput(FARM, { theme: "young", sheets: FARM_SHEETS }))), html, "the same page every time");
});

test("older children and adults print as before; primary gets pictures on word cards only", () => {
  const primary = sheetsOf(renderDeck(deckInput(FARM, { theme: "primary", sheets: FARM_SHEETS })));
  assert.match(primary, /<span>🐄<\/span><b>cow<\/b>/);
  assert.ok(!primary.includes("Circle the"), "primary children still write");
  for (const theme of ["teen", "adult", undefined]) {
    const html = sheetsOf(renderDeck(deckInput(FARM, { theme, sheets: FARM_SHEETS })));
    assert.ok(!html.includes("🐄"), `no emoji on ${theme ?? "unthemed"} word cards`);
    assert.ok(!html.includes("Circle the"), `${theme ?? "unthemed"} learners write their answers`);
  }
});

test("a young child's page writes when there is nothing to choose between", () => {
  const same = [{ ...FARM_SHEETS[2], answers: ["big", "big"] }];
  const html = sheetsOf(renderDeck(deckInput(FARM, { theme: "young", sheets: same })));
  assert.ok(!html.includes("Circle the answer"), "one answer for every question is no choice");
  const alone = [{ ...FARM_SHEETS[1] }];
  const lonely = sheetsOf(renderDeck(deckInput({ ...FARM, card: { ...FARM.card, words: ["cow"] } }, { theme: "young", sheets: alone })));
  assert.ok(!lonely.includes("Circle the right word"), "a one-word lesson has no other words to offer");
});

test("a reading page never circles another question's unrelated answer (H308)", () => {
  // Two questions about unrelated facts, neither answer a lesson word: "big"
  // is not a plausible wrong answer for "does the sheep have wool?", and
  // "wool" is not a plausible wrong answer for "is the cow big or small?".
  const mixed = [
    {
      id: "r2",
      kind: "reading",
      title: "Farm animals: read and answer",
      text: "The cow is big. The sheep has wool.",
      items: ["Is the cow big or small?", "Does the sheep have wool or feathers?"],
      answers: ["big", "wool"],
    },
  ];
  const html = sheetsOf(renderDeck(deckInput(FARM, { theme: "young", sheets: mixed })));
  assert.ok(!html.includes('<p class="pick">'), "no circle options for either question");
  assert.ok(!html.includes("Circle the answer"), "with no relevant distractor, both questions fall back to writing");
  const writes = [...html.matchAll(/<div class="write"><\/div>/g)];
  assert.equal(writes.length, 2, "one write line per question");
  assert.match(html, /For the tutor: 1\. big &nbsp; 2\. wool/, "the tutor's answer key stays exact");
});

test("in the app, a young lesson's word cards take their pictures from the match list, printed or not", async () => {
  process.chdir(mkdtempSync(path.join(tmpdir(), "aloudli-sheets-")));
  const store = await import("../src/lib/store.ts");
  const { deckFor } = await import("../src/lib/deckFor.ts");
  const plan = await store.createPlan({ tutorId: "tutor-sheets", studentId: "stu-pip", durationMinutes: 30 });
  const match = { id: "m", kind: "match", title: "Farm animals: match", items: ["cow", "pig"], pairs: [{ word: "Cow", emoji: "🐄" }, { word: "pig", emoji: "🐖" }] };
  const card = {
    id: "card-1", topic: "Farm animals", goal: "", words: ["cow", "pig"], updatedAt: new Date(0).toISOString(),
    materials: { slides: FARM.slides, sheets: [FARM_SHEETS[0], match], videos: [], builtAt: new Date(0).toISOString() },
  };
  const young = sheetsOf(await deckFor(plan, card, false, { theme: "young" }));
  assert.match(young, /<span>🐄<\/span><b>cow<\/b>/, "the word card has the match list's picture");
  assert.match(young, /Farm animals: match/, "and the match page prints by default for young children");
  const ticked = sheetsOf(await deckFor(plan, { ...card, sheetKinds: ["wordcards"] }, false, { theme: "young" }));
  assert.match(ticked, /<span>🐖<\/span><b>pig<\/b>/, "the picture is there with the match page unticked");
  assert.ok(!ticked.includes("Farm animals: match"));
});

// --- Pixabay photo credit (F04-T04 stage 1, D46) -------------------------------

test("a slide with a Pixabay photo shows its credit; a drawn one shows none", () => {
  const slides = [
    { id: "p1", part: "words", title: "At the market", image: "pix.jpg", imageCredit: { name: "SomePhotographer", sourceUrl: "https://pixabay.com/x" } },
    { id: "p2", part: "words", title: "At the farm", image: "farm.png" },
  ];
  const html = renderDeck(deckInput({ ...FOCUS, slides }));
  const withCredit = slideOf(at(html, 0).byId("cur"));
  assert.match(withCredit.textContent, /Photo: SomePhotographer/);
  const noCredit = slideOf(at(html, 1).byId("cur"));
  assert.ok(!noCredit.textContent.includes("Photo:"), "a drawn picture never carries a Pixabay credit");
});

test("a Pixabay photo's credit shows on a laid-out slide too (teen/adult look)", () => {
  const slides = [
    { id: "p1", part: "words", title: "At the market", layout: "concept", points: ["Fruit", "Vegetables"], image: "pix.jpg", imageCredit: { name: "Someone", sourceUrl: "https://pixabay.com/x" } },
  ];
  const plain = slideOf(at(renderDeck(deckInput({ ...FOCUS, slides })), 0).byId("cur"));
  assert.match(plain.textContent, /Photo: Someone/, "no look (layEl)");
  const composed = slideOf(at(renderDeck(deckInput({ ...FOCUS, slides }, { theme: "teen" })), 0).byId("cur"));
  assert.match(composed.textContent, /Photo: Someone/, "a teen's look (artEl/COMPOSE)");
});
