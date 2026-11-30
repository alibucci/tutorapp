// Off camera: put the film lesson's homework back to "built, not sent", with
// the tip the app suggested (summary.homeworkFocus). Not filmed.
import { readFileSync } from "node:fs";
import { chromium } from "playwright";
import { demoSession, LIVE } from "./prod.mjs";
const { lessonId } = JSON.parse(readFileSync(new URL("../notes/howto/c3-lesson.json", import.meta.url), "utf8"));
const a = await demoSession();
const lesson = (await a(`/api/lessons/${lessonId}`)).body;
const L = lesson.lesson ?? lesson;
const tip = L.summary?.homeworkFocus;
console.log("state:", { sent: L.homework?.sentAt ?? null, results: Boolean(L.homework?.results), focus: L.homework?.focus?.slice(0, 80) }, "\nsuggested:", tip);
const b = await chromium.launch(); const c = await b.newContext({ viewport: { width: 1600, height: 900 } }); await c.addCookies(a.cookies());
const p = await c.newPage(); await p.goto(`${LIVE}/lesson/${lessonId}/review`, { waitUntil: "networkidle" });
const click = async (name) => { const el = p.getByRole("button", { name, exact: true }); if (await el.count()) { await el.first().click(); await p.waitForTimeout(1500); console.log("clicked", name); return true; } return false; };
if (await click("Let Alex do it again")) await click("Clear and hand back");
await click("Take back");
const dlg = p.getByRole("dialog"); if (await dlg.count()) { const btns = await dlg.getByRole("button").allInnerTexts(); console.log("dialog", btns); await dlg.getByRole("button").last().click(); await p.waitForTimeout(1500); }
const field = p.getByLabel("Tip for Alex");
await field.fill(tip); await field.blur(); await p.waitForTimeout(2000);
await p.reload({ waitUntil: "networkidle" });
console.log("tip now:", await p.getByLabel("Tip for Alex").inputValue());
console.log("status:", (await p.locator("body").innerText()).match(/Not sent|Sent[^\n]*|Handed in/)?.[0]);
await b.close();
