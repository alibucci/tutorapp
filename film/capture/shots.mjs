// Quick full-page screenshots of live pages for planning (not footage).
import { chromium } from "playwright";
import { demoSession, LIVE } from "./prod.mjs";
const a = await demoSession();
const b = await chromium.launch(); const c = await b.newContext({ viewport: { width: 1600, height: 900 } });
await c.addCookies(a.cookies());
const p = await c.newPage();
for (const [name, path] of process.argv.slice(2).map((x) => x.split("="))) {
  await p.goto(LIVE + path, { waitUntil: "networkidle" });
  await p.screenshot({ path: `notes/howto/peek/${name}.png`, fullPage: true });
  console.log(name, p.url());
}
await b.close();
