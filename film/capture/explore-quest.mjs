// Off-camera walk through a student quest: prints the screen text and buttons at each step.
import { chromium } from "playwright";
import { LIVE } from "./prod.mjs";
import { installMic } from "./mic.mjs";
const [key, lesson, ...clicks] = process.argv.slice(2);
const b = await chromium.launch({ headless: true, args: ["--autoplay-policy=no-user-gesture-required"] });
const c = await b.newContext({ viewport: { width: 1600, height: 900 }, locale: "en-US" });
await installMic(c);
const p = await c.newPage();
await p.goto(`${LIVE}/s/${key}/quest/${lesson}`, { waitUntil: "networkidle" });
const dump = async (tag) => {
  await p.waitForTimeout(1500);
  const btns = await p.locator("button").allInnerTexts();
  console.log(`--- ${tag}\n`, (await p.locator("body").innerText()).replace(/\n+/g, " | ").slice(0, 700), "\n  buttons:", JSON.stringify(btns));
};
await dump("open");
for (const cl of clicks) {
  if (cl.startsWith("say:")) { await p.evaluate((n) => window.__say(n), cl.slice(4)); await p.waitForTimeout(3000); await dump(cl); continue; }
  await p.getByRole("button", { name: cl }).first().click();
  await dump(cl);
}
await p.screenshot({ path: new URL("../notes/howto/peek/quest.png", import.meta.url).pathname });
await b.close();
