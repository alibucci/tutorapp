// C5 Summary (Regenerate, the real wait), C6 Topics, C7 Build the homework +
// preview, C10 Message to the parent. One take on the C3 lesson's review page.
import { readFileSync } from "node:fs";
import { take } from "./recorder.mjs";
import { demoSession, LIVE } from "./prod.mjs";

const name = process.argv[2] ?? "h-review-take1";
const { lessonId } = JSON.parse(readFileSync(new URL("../notes/howto/c3-lesson.json", import.meta.url), "utf8"));
const BRANDS = /iron ?man|spider|avenger|marvel|hulk|thor\b|captain america|batman|superman|black widow|hawkeye|disney|pokemon|minecraft|frozen|elsa/i;
const a = await demoSession();
const t = await take(name, { cookies: a.cookies() });
const { page } = t;
const btn = (label) => page.getByRole("button", { name: label, exact: true });
try {
  await page.goto(`${LIVE}/lesson/${lessonId}/review`, { waitUntil: "networkidle" });
  t.mark("review-page");
  await t.sleep(1500);

  const parts = new Set((process.env.PARTS ?? "c5,c6,c7,c10").split(","));
  if (parts.has("c5")) {
  // --- C5: Regenerate shows the real wait, then the sections.
  await t.markRect("summary-step", page.getByText("1 Summary", { exact: true }));
  await t.click(btn("Regenerate"), "Regenerate", { after: 300 });
  t.mark("writing-start");
  await page.waitForFunction(() => ![...document.querySelectorAll("button")].some((b) => /^Writing…/.test(b.textContent.trim())), null, { timeout: 240000, polling: 500 });
  t.mark("writing-done");
  await t.sleep(1500);
  for (const [label, text] of [["what-matters", "What matters"], ["covered", "Covered"], ["struggled", "Struggled"], ["next-lesson", "Next lesson"], ["full-summary", "Full summary"]]) {
    const el = page.getByText(text, { exact: true }).first();
    await t.markRect(`sec:${label}`, el);
  }
  await t.markRect("summary-card", page.getByText("What matters", { exact: true }).first().locator("xpath=ancestor::div[contains(@class,'card')][1]"));
  await t.markRect("regenerate", btn("Regenerate"));
  await t.still("c5-summary", { fullPage: true });
  await t.sleep(2500);

  }
  if (parts.has("c6")) {
  // --- C6: Topics
  const suggest = btn("Suggest changes");
  const apply = page.getByRole("button", { name: /^Apply \d+ changes? to Alex$/ });
  if (await suggest.isVisible()) {
    await t.smoothScrollTo(suggest, "Topics", { block: "center" });
    await t.click(suggest, "Suggest changes", { after: 300 });
  } else {
    await t.smoothScrollTo(page.getByText("Topics", { exact: true }).first(), "Topics", { block: "start", offset: 90 });
  }
  await apply.waitFor({ timeout: 180000 });
  t.mark("topics-listed");
  await t.sleep(1800);
  const boxes = page.locator("input[type=checkbox]");
  const n = await boxes.count();
  t.mark("topic-boxes", { n });
  if (n > 1 && (await boxes.nth(n - 1).isChecked())) await t.click(boxes.nth(n - 1), "untick one", { after: 900 });
  await t.markRect("topics-card", apply.locator("xpath=ancestor::div[contains(@class,'card')][1]"));
  await t.click(apply, "Apply changes", { after: 500 });
  await page.getByText(/^Applied/).first().waitFor({ timeout: 30000 });
  t.mark("applied");
  await t.sleep(2000);
  await t.still("c6-topics", { fullPage: true });

  }
  if (parts.has("c7")) {
  // --- C7: build the games; rebuild if a film character is named.
  const build = page.getByRole("button", { name: /^(Build games from Alex|Build different ones)/ }).first();
  await t.smoothScrollTo(page.getByText("Homework", { exact: true }).first(), "Homework", { block: "start", offset: 90 });
  await t.click(build, "Build games", { after: 300 });
  t.mark("build-start");
  const panel = page.getByText("Tip for Alex").locator("xpath=ancestor::div[contains(@class,'card')][1]");
  for (let attempt = 1; attempt <= (process.env.REBUILD_ON_BRANDS ? 4 : 1); attempt++) {
    await btn("Build different ones").waitFor({ timeout: 300000 });
    t.mark(`build-done:${attempt}`);
    await t.sleep(1500);
    // What is on screen, not the theme drop-down's hidden option list.
    const text = await page.evaluate(() => { const c = document.body.cloneNode(true); c.querySelectorAll("select, option, script, style").forEach((n) => n.remove()); return c.innerText || c.textContent; });
    const hit = text.match(BRANDS);
    t.mark(`brand-check:${attempt}`, { hit: hit?.[0] ?? null });
    if (!hit || attempt === (process.env.REBUILD_ON_BRANDS ? 4 : 1)) break;
    await t.click(btn("Build different ones"), `Build different ones ${attempt}`, { after: 300 });
  }
  await t.markRect("homework-panel", panel);
  await t.still("c7-games", { fullPage: true });
  await t.sleep(2000);
  const tip = page.getByLabel("Tip for Alex");
  await t.smoothScrollTo(tip, "tip", { block: "center" });
  await t.click(tip, "field:Tip", { after: 200 });
  await tip.evaluate((el) => { el.setSelectionRange(el.value.length, el.value.length); el.scrollLeft = el.scrollWidth; });
  t.mark("tip-before", { text: await tip.inputValue() });
  t.mark("type:Tip edit", { rect: await t.rect(tip), text: " Have fun!" });
  await tip.pressSequentially(" Have fun!", { delay: 80 });
  await t.sleep(600);
  await page.keyboard.press("Tab");
  await t.sleep(2500);
  t.mark("tip-after", { text: await tip.inputValue() });
  const how = page.getByText("How Alex will see it", { exact: true });
  await t.smoothScrollTo(how, "How Alex will see it", { block: "center" });
  await t.markRect("how-alex", how.locator(".."));
  await t.sleep(1500);
  const preview = page.getByRole("link", { name: /Preview what Alex will see/ });
  const [tab] = await Promise.all([page.context().waitForEvent("page"), t.click(preview, "Preview", { after: 200 })]);
  await tab.waitForLoadState("networkidle");
  await t.follow(tab, "preview");
  await t.sleep(3000);
  await t.still("c7-preview");
  // Start the game on the preview so the first real question is on screen.
  const startBtn = tab.locator("button").first();
  t.mark("preview-start-label", { text: (await startBtn.innerText()).trim() });
  await t.click(startBtn, "preview start", { after: 2500 });
  await t.still("c7-preview-question");
  t.mark("preview-text", { text: (await tab.locator("body").innerText()).slice(0, 600) });
  await t.sleep(1500);
  await tab.close();
  await t.follow(page, "main");
  await t.sleep(800);

  }
  if (parts.has("c10")) {
  // --- C10: message to the parent
  const eng = page.getByRole("tab", { name: /English/ }).or(page.getByRole("button", { name: /English · edit/ })).first();
  const msgHead = page.getByText("Message to the parent", { exact: true });
  await t.smoothScrollTo(msgHead, "Message to the parent", { block: "start", offset: 90 });
  await t.markRect("parent-card", msgHead.locator(".."));
  await t.sleep(1500);
  await t.click(eng, "English · edit", { after: 1200 });
  await t.click(btn("Edit"), "Edit", { after: 600 });
  const box = page.locator("textarea").last();
  t.mark("parent-before", { text: await box.inputValue() });
  await box.click();
  await page.keyboard.press("End");
  await t.type(box, " Thank you!", "parent edit", { delay: 70 });
  await t.click(btn("Save and translate"), "Save and translate", { after: 300 });
  await t.sleep(500);
  await page.waitForFunction(() => ![...document.querySelectorAll("button")].some((b) => /Translating/.test(b.textContent)), null, { timeout: 120000 });
  t.mark("translated");
  await t.sleep(1500);
  const zh = page.getByRole("tab", { name: /中文/ }).or(page.getByRole("button", { name: /中文/ })).first();
  if (await zh.isVisible()) await t.click(zh, "中文 · WeChat", { after: 1200 });
  await t.click(page.getByRole("button", { name: /Copy for WeChat/ }), "Copy for WeChat", { after: 2000 });
  await t.still("c10-parent", { fullPage: true });
  }
} catch (e) {
  console.error("TAKE FAILED:", e.message);
  await t.page.screenshot({ path: t.dir + "/stills/failure.png", fullPage: true }).catch(() => {});
}
await t.finish({ chapter: "C5 C6 C7 C10", site: LIVE, lessonId });
