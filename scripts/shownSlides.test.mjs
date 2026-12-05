/**
 * Which slides were shown during a lesson (F10-T02, shownSlides.ts and the
 * deck's page script): a slide is reported once it has stayed on screen a few
 * seconds, on the class's screen or only the tutor's; flicking past reports
 * nothing; the server keeps it only on a lesson running from these slides,
 * once per slide, and never as "taught". A saved offline file, the editor's
 * measured copy and a print report nothing.
 *
 * Fictional lessons only; no server, no model. Run with `npm test`.
 */
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { renderDeck } from "../src/lib/deck.ts";
import { END_SLACK_MS, LATE_MS, notRunning, OPEN_MS, SHOWN_MAX, ShownIn, withShown } from "../src/lib/shownSlides.ts";
import { deckInput, runDeck } from "./deckDom.mjs";

const FOCUS = JSON.parse(readFileSync(new URL("./fixtures/deck-focus.json", import.meta.url), "utf8"));
const SHOWN = { endpoint: "/api/plans/p1/cards/c1/shown", dwellMs: 5000 };
const REF = { planId: "p1", cardId: "c1" };
const T0 = Date.parse("2026-12-05T10:00:00.000Z");
const iso = (ms) => new Date(ms).toISOString();

// --- the server's rules ------------------------------------------------------

test("a report is slide ids and screens only, and not too many", () => {
  assert.ok(ShownIn.safeParse({ slides: [{ id: "s1", screen: "class" }] }).success);
  assert.ok(!ShownIn.safeParse({ slides: [] }).success);
  assert.ok(!ShownIn.safeParse({ slides: [{ id: "s1", screen: "projector" }] }).success);
  assert.ok(!ShownIn.safeParse({ slides: [{ id: "x".repeat(81), screen: "tutor" }] }).success);
  assert.ok(!ShownIn.safeParse({ slides: Array.from({ length: 51 }, (_, n) => ({ id: `s${n}`, screen: "tutor" })) }).success);
  // Anything else in it is dropped, never kept.
  const parsed = ShownIn.parse({ slides: [{ id: "s1", screen: "class", said: "a child's words" }], name: "Ana" });
  assert.deepEqual(parsed, { slides: [{ id: "s1", screen: "class", ago: 0 }] });
});

test("kept only on the lesson running from these slides", () => {
  const running = { planCard: REF, createdAt: iso(T0), endedAt: undefined };
  assert.equal(notRunning(running, REF, T0 + 60_000), null);
  assert.ok(notRunning(null, REF, T0), "no lesson linked");
  assert.ok(notRunning({ ...running, planCard: undefined }, REF, T0), "a lesson without a plan");
  assert.ok(notRunning({ ...running, planCard: { planId: "p1", cardId: "other" } }, REF, T0), "another card's lesson");
  assert.ok(notRunning(running, REF, T0 + OPEN_MS + 1), "never ended, long ago: the tutor looking through the slides later");
  const ended = { ...running, endedAt: iso(T0 + 30 * 60_000) };
  assert.equal(notRunning(ended, REF, T0 + 30 * 60_000 + 60_000), null, "the last reports on their way");
  assert.ok(notRunning(ended, REF, T0 + 30 * 60_000 + LATE_MS + 1), "ended: the evening after, nothing is kept");
});

test("each slide once, at the first time; the class's screen once it was there", () => {
  const ids = new Set(["s1", "s2", "s3"]);
  const one = withShown(undefined, [{ id: "s1", screen: "tutor", ago: 0 }, { id: "gone", screen: "class", ago: 0 }], ids, T0);
  assert.deepEqual(one, [{ id: "s1", at: iso(T0), screen: "tutor" }], "a slide the lesson no longer has is not kept");
  assert.equal(withShown(one, [{ id: "s1", screen: "tutor", ago: 0 }], ids, T0 + 1000), null, "nothing new");
  const two = withShown(one, [{ id: "s1", screen: "class", ago: 0 }, { id: "s2", screen: "class", ago: 0 }], ids, T0 + 2000);
  assert.deepEqual(two, [
    { id: "s1", at: iso(T0), screen: "class" },
    { id: "s2", at: iso(T0 + 2000), screen: "class" },
  ]);
  assert.equal(withShown(two, [{ id: "s1", screen: "tutor", ago: 0 }], ids, T0 + 3000), null, "never back to the tutor's alone");
  // Sent again later, it says when it was shown.
  const late = withShown(undefined, [{ id: "s3", screen: "tutor", ago: 30_000 }], ids, T0 + 60_000);
  assert.equal(late[0].at, iso(T0 + 30_000));
  const full = Array.from({ length: SHOWN_MAX }, (_, n) => ({ id: `x${n}`, at: iso(T0), screen: "tutor" }));
  assert.equal(withShown(full, [{ id: "s3", screen: "class", ago: 0 }], ids, T0), null, "capped");
});

test("a slide that finished its wait after the lesson ended is not kept; one before it is, even reported late", () => {
  const ids = new Set(["s1", "s2", "s3"]);
  const ended = iso(T0);
  const after = withShown(undefined, [{ id: "s1", screen: "tutor", ago: 0 }], ids, T0 + END_SLACK_MS + 1, ended);
  assert.equal(after, null, "its five seconds ran out after the end");
  const before = withShown(undefined, [{ id: "s2", screen: "class", ago: 4 * 60_000 }], ids, T0 + 3 * 60_000, ended);
  assert.deepEqual(before, [{ id: "s2", at: iso(T0 - 60_000), screen: "class" }], "sent again after a dropped connection");
  assert.ok(!ShownIn.safeParse({ slides: [{ id: "s1", screen: "tutor", ago: LATE_MS + 1 }] }).success);
  assert.equal(ShownIn.parse({ slides: [{ id: "s1", screen: "tutor" }] }).slides[0].ago, 0);
});

// --- the deck's page script -----------------------------------------------------

/** A clock and a server for the deck: timers run when the test says, posts answer as it says. */
function harness(status = () => 200) {
  let now = 0;
  let seq = 0;
  const timers = new Map();
  const posts = [];
  const fetch = (url, init) => {
    posts.push({ url, ...JSON.parse(init.body), keepalive: init.keepalive });
    return Promise.resolve({ status: status(posts.length) });
  };
  return {
    posts,
    opts: {
      extra: { fetch },
      setTimeout: (fn, ms) => {
        timers.set(++seq, { fn, at: now + ms });
        return seq;
      },
      clearTimeout: (id) => timers.delete(id),
    },
    /** Let `ms` pass, running what falls due, and the posts' answers after. */
    async pass(ms) {
      const until = now + ms;
      for (;;) {
        const due = [...timers.entries()].filter(([, t]) => t.at <= until).sort((a, b) => a[1].at - b[1].at)[0];
        if (!due) break;
        timers.delete(due[0]);
        now = due[1].at;
        due[1].fn();
        for (let n = 0; n < 5; n++) await Promise.resolve();
      }
      now = until;
      for (let n = 0; n < 5; n++) await Promise.resolve();
    },
  };
}
const sent = (posts) => posts.flatMap((p) => p.slides.map((s) => `${s.id}:${s.screen}`));

test("a slide that stays reports once; one flicked past reports nothing", async () => {
  const h = harness();
  const page = runDeck(renderDeck(deckInput(FOCUS, { shown: SHOWN })), h.opts);
  await h.pass(4000);
  assert.deepEqual(h.posts, [], "not yet");
  await h.pass(1000);
  assert.deepEqual(sent(h.posts), ["s1:tutor"]);
  assert.equal(h.posts[0].url, SHOWN.endpoint);
  assert.equal(h.posts[0].keepalive, true);
  page.click("next");
  await h.pass(2000); // s2 flicked past
  page.click("next");
  await h.pass(6000);
  assert.deepEqual(sent(h.posts), ["s1:tutor", "s3:tutor"]);
  // Back on s1, and a redraw of the same slide: nothing again.
  page.click("prev");
  page.click("prev");
  page.window.AloudliDeck.redraw();
  await h.pass(10_000);
  assert.deepEqual(sent(h.posts), ["s1:tutor", "s3:tutor"]);
});

test("on the class's screen it is reported as the class's, once more if it was the tutor's alone", async () => {
  const h = harness();
  const page = runDeck(renderDeck(deckInput(FOCUS, { shown: SHOWN })), h.opts);
  await h.pass(6000);
  page.openChild();
  await h.pass(3000);
  page.window.AloudliDeck.redraw(); // a live answer redraws: the wait goes on
  await h.pass(2000);
  assert.deepEqual(sent(h.posts), ["s1:tutor", "s1:class"]);
  page.click("next");
  await h.pass(5000);
  assert.deepEqual(sent(h.posts), ["s1:tutor", "s1:class", "s2:class"]);
  // The child's window closes; back on s2 the tutor's screen adds nothing.
  page.child.closed = true;
  page.window.AloudliDeck.redraw();
  await h.pass(10_000);
  assert.equal(h.posts.length, 3);
});

test("no lesson running: nothing is kept, and the slide is reported again when shown again", async () => {
  let code = 409;
  const h = harness(() => code);
  const page = runDeck(renderDeck(deckInput(FOCUS, { shown: SHOWN })), h.opts);
  await h.pass(5000);
  code = 200;
  page.click("next");
  page.click("prev");
  await h.pass(5000);
  assert.deepEqual(sent(h.posts), ["s1:tutor", "s1:tutor"]);
});

test("the server out of reach: the report waits and goes again", async () => {
  const h = harness((n) => (n === 1 ? 503 : 200));
  runDeck(renderDeck(deckInput(FOCUS, { shown: SHOWN })), h.opts);
  await h.pass(5000);
  assert.equal(h.posts.length, 1);
  await h.pass(5000);
  assert.deepEqual(sent(h.posts), ["s1:tutor", "s1:tutor"]);
  await h.pass(60_000);
  assert.equal(h.posts.length, 2, "kept once it is through");
});

test("a deck without the address, or printed, reports nothing", async () => {
  for (const [html, search] of [
    [renderDeck(deckInput(FOCUS, { offline: true })), ""],
    [renderDeck(deckInput(FOCUS, { shown: SHOWN })), "?print=1"],
  ]) {
    const h = harness();
    runDeck(html, { ...h.opts, search, extra: { ...h.opts.extra, print() {} } });
    await h.pass(20_000);
    assert.deepEqual(h.posts, []);
  }
});

test("only the deck opened in the app has the address: not a saved file, the editor's measured copy or a kept version", async () => {
  process.chdir(mkdtempSync(path.join(tmpdir(), "aloudli-shown-")));
  const store = await import("../src/lib/store.ts");
  const { deckFor } = await import("../src/lib/deckFor.ts");
  const plan = await store.createPlan({ tutorId: "tutor-f10", studentId: "stu-ana", durationMinutes: 30 });
  const card = { id: "card-1", topic: "Weekend", goal: "", words: [], updatedAt: iso(T0), materials: { slides: FOCUS.slides, sheets: [], videos: [], builtAt: iso(T0) } };
  const has = (html) => html.includes("window.ALOUDLI_SHOWN=");
  const app = await deckFor(plan, card, false);
  assert.ok(has(app));
  assert.ok(app.includes(`/api/plans/${plan.id}/cards/card-1/shown`));
  assert.ok(!has(await deckFor(plan, card, true)), "a saved file");
  assert.ok(!has(await deckFor(plan, card, false, { measure: true })), "measured, or a kept version");
});
