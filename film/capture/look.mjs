// Off-camera look at live pages: full-page screenshots at 1600 wide, for planning a take.
// node capture/look.mjs <name> <path> [<name> <path> ...]
import { chromium } from "playwright";
import { demoSession, LIVE } from "./prod.mjs";
const a = await demoSession();
const b = await chromium.launch({ headless: true });
const c = await b.newContext({ viewport: { width: 1600, height: 900 }, deviceScaleFactor: 1, locale: "en-US" });
await c.addCookies(a.cookies());
const p = await c.newPage();
const out = new URL("../notes/howto/peek/", import.meta.url).pathname;
const args = process.argv.slice(2);
for (let i = 0; i < args.length; i += 2) {
  await p.goto(LIVE + args[i + 1], { waitUntil: "networkidle" });
  await p.waitForTimeout(800);
  await p.screenshot({ path: out + args[i] + ".png", fullPage: true });
  console.log(args[i], (await p.locator("body").innerText().catch(() => "")).replace(/\n+/g, " | ").slice(0, 1500));
}
await b.close();
