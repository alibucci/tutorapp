// C10 Message to the parent, on its own: repair any earlier edit off camera,
// then the real edit (one word at the end), translate, and copy for WeChat.
import { readFileSync } from "node:fs";
import { take } from "./recorder.mjs";
import { demoSession, LIVE } from "./prod.mjs";

const name = process.argv[2] ?? "hd-c10-take1";
const { lessonId } = JSON.parse(readFileSync(new URL("../notes/howto/c3-lesson.json", import.meta.url), "utf8"));
const a = await demoSession();
const t = await take(name, { cookies: a.cookies(), permissions: ["clipboard-read", "clipboard-write"], origin: LIVE });
const { page } = t;
const btn = (label) => page.getByRole("button", { name: label, exact: true });
const tabEn = () => page.getByRole("button", { name: /English · edit/ }).or(page.getByRole("tab", { name: /English/ })).first();
const tabZh = () => page.getByRole("button", { name: /中文/ }).or(page.getByRole("tab", { name: /中文/ })).first();
const waitTranslated = () => page.waitForFunction(() => ![...document.querySelectorAll("button")].some((b) => /Translating/.test(b.textContent)), null, { timeout: 120000 });
try {
  await page.goto(`${LIVE}/lesson/${lessonId}/review`, { waitUntil: "networkidle" });
  const head = page.getByText("Message to the parent", { exact: true });
  await head.scrollIntoViewIfNeeded();
  // --- repair, off camera (cut in the edit)
  await tabEn().click(); await t.sleep(600);
  await btn("Edit").click(); await t.sleep(400);
  const box = page.locator("textarea").last();
  const before = await box.inputValue();
  const clean = before.replace(/\s*Thank you!/g, "").replace(/\s+/g, " ").trim();
  t.mark("repair", { changed: before !== clean });
  if (before !== clean) {
    await box.fill(clean);
    await btn("Save and translate").click(); await t.sleep(500); await waitTranslated();
  } else {
    await btn("Cancel").click();
  }
  await page.goto(`${LIVE}/lesson/${lessonId}/review`, { waitUntil: "networkidle" });
  t.mark("filmed-start");
  await t.sleep(1000);
  // --- C10 as filmed
  await t.smoothScrollTo(page.getByText("Message to the parent", { exact: true }), "Message to the parent", { block: "start", offset: 90 });
  await t.markRect("parent-card", page.getByText("Message to the parent", { exact: true }).locator(".."));
  await t.sleep(1800);
  await t.click(tabEn(), "English · edit", { after: 1400 });
  await t.click(btn("Edit"), "Edit", { after: 700 });
  const area = page.locator("textarea").last();
  await t.click(area, "field:parent message", { after: 200 });
  await area.evaluate((el) => { el.setSelectionRange(el.value.length, el.value.length); el.scrollTop = el.scrollHeight; });
  t.mark("type:parent edit", { rect: await t.rect(area), text: " Thank you!" });
  await area.pressSequentially(" Thank you!", { delay: 80 });
  await t.sleep(800);
  await t.click(btn("Save and translate"), "Save and translate", { after: 300 });
  await t.sleep(500); await waitTranslated();
  t.mark("translated");
  await t.sleep(1500);
  await t.click(tabZh(), "中文 · WeChat", { after: 1500 });
  await t.click(page.getByRole("button", { name: /Copy for WeChat/ }), "Copy for WeChat", { after: 2500 });
  await t.still("c10-parent", { fullPage: true });
  t.mark("after-copy", { text: (await page.locator("body").innerText()).match(/Copied[^\n]*|Could not copy[^\n]*/)?.[0] ?? null });
} catch (e) {
  console.error("TAKE FAILED:", e.message);
  await page.screenshot({ path: t.dir + "/stills/failure.png", fullPage: true }).catch(() => {});
}
await t.finish({ chapter: "C10", site: LIVE, lessonId });
