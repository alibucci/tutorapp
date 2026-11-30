// Plays the real homework as the child would: reads the screen, finds the
// round in the lesson's own exercises, and taps the answer. `slips` lists
// "kind:index" rounds answered wrongly on purpose, so the score is a real one.
export async function playHomework(t, exercises, { slips = [], pace = 900 } = {}) {
  const page = t.page;
  const seen = { choose: 0, build: 0, catch: 0, words: 0 };
  const norm = (s) => s.replace(/\s+/g, " ").trim().toLowerCase();
  for (let guard = 0; guard < 200; guard++) {
    await t.sleep(pace);
    const btnText = async (b) => norm(await b.innerText().catch(() => ""));
    // Round over: Next / Finish.
    const next = page.locator("button.game-button", { hasText: /^(Next|Finish)$/ });
    if (await next.count()) { await t.click(next.last(), "round next", { hold: 300, after: 600 }); continue; }
    // Choose / words: option buttons.
    const opts = page.locator("button.game-option:not([disabled])");
    if (await opts.count()) {
      const texts = (await opts.allInnerTexts()).map(norm);
      const round = exercises.flatMap((e) => (e.kind === "choose" || e.kind === "words") ? e.rounds.map((r) => ({ kind: e.kind, r })) : [])
        .find(({ r }) => r.options.length === texts.length && r.options.every((o) => texts.includes(norm(o))));
      const kind = round?.kind ?? "choose";
      const slip = slips.includes(`${kind}:${seen[kind]}`);
      seen[kind]++;
      let pick = round ? texts.indexOf(norm(round.r.options[round.r.answer])) : 0;
      if (slip) pick = (pick + 1) % texts.length;
      await t.click(opts.nth(pick), `${kind} pick${slip ? " (slip)" : ""}`, { hold: 500, after: 900 });
      continue;
    }
    // Build: tiles in order, then the submit button.
    const tiles = page.locator("button.game-tile:not(.game-tile-used)");
    if (await tiles.count()) {
      const texts = (await tiles.allInnerTexts()).map(norm);
      const round = exercises.filter((e) => e.kind === "build").flatMap((e) => e.rounds)
        .find((r) => r.answer.length === texts.length && [...r.answer].map(norm).sort().join("|") === [...texts].sort().join("|"));
      const order = round ? round.answer.map(norm) : texts;
      const slip = slips.includes(`build:${seen.build}`);
      seen.build++;
      if (slip && order.length > 2) [order[0], order[1]] = [order[1], order[0]];
      for (const w of order) {
        const tile = page.locator("button.game-tile:not(.game-tile-used)").filter({ hasText: new RegExp(`^\\s*${w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*$`, "i") }).first();
        await t.click(tile, `tile ${w}`, { hold: 200, after: 250 });
      }
      const submit = page.locator("button.game-button.mt-4:not([disabled])").first();
      await t.click(submit, "build submit", { hold: 400, after: 900 });
      continue;
    }
    // Catch: Keep it / Send away.
    const keep = page.locator("button.game-button:not([disabled])", { hasText: /^Keep it$/ });
    if (await keep.count()) {
      const word = norm(await page.locator(".game-panel").first().innerText());
      const round = exercises.filter((e) => e.kind === "catch").flatMap((e) => e.rounds).find((r) => word.includes(norm(r.word)));
      const slip = slips.includes(`catch:${seen.catch}`);
      seen.catch++;
      const yes = (round ? round.keep : true) !== slip;
      const b = yes ? keep : page.locator("button.game-button", { hasText: /^Send away$/ });
      await t.click(b.first(), `catch ${yes ? "keep" : "send away"}${slip ? " (slip)" : ""}`, { hold: 400, after: 900 });
      continue;
    }
    // Anything else that moves on (start card, between games).
    const go = page.locator("button.game-button:not([disabled]):not(.game-button-no):not(.game-button-small)");
    if (await go.count()) {
      const label = await btnText(go.first());
      if (/again/.test(label)) break;
      await t.click(go.first(), `go: ${label}`, { hold: 500, after: 1200 });
      continue;
    }
    break; // nothing left to press: the end screen.
  }
  t.mark("played", { seen });
}
