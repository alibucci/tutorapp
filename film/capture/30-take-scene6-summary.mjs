// Scene 6 take: first visit to the review page; the summary starts on its own.
// The real "Writing…" wait is recorded in full and only shortened in the edit.
import { readFileSync } from "node:fs";
import { take } from "./recorder.mjs";
import { tutorSession } from "./session.mjs";
const { lessonId } = JSON.parse(readFileSync(new URL("../notes/alex-lesson.json", import.meta.url), "utf8"));
const tutor = await tutorSession();
if ((await tutor(`/api/lessons/${lessonId}`)).body.summary) throw new Error("summary already exists - this take must be the first visit");
const t = await take("scene6-summary-take1", { cookies: tutor.cookies() });
const p = t.page;
await p.goto(`http://localhost:3000/lesson/${lessonId}/review`, { waitUntil: "domcontentloaded" });
t.mark("page-loaded");
const heading = p.getByRole("heading", { name: "Summary", exact: true });
await heading.waitFor();
await t.sleep(1500);
await t.still("00-page-top");
await t.smoothScrollTo(heading, "summary-heading", { offset: 96, ms: 1800 });
const writing = p.getByRole("button", { name: /Writing…/ });
await writing.waitFor({ timeout: 15000 }).then(() => t.markRect("writing-visible", writing)).catch(() => t.mark("writing-not-seen"));
await t.still("01-writing");
const started = Date.now();
const matters = p.getByText("What matters", { exact: true });
await matters.waitFor({ timeout: 8 * 60000 });
t.mark("summary-appeared", { waitSeconds: (Date.now() - started) / 1000 });
await t.sleep(2500);
const block = (title) => p.locator("section").filter({ has: p.locator("h3", { hasText: title }) }).first();
const mattersBox = p.locator("div").filter({ has: matters }).filter({ hasText: /./ }).nth(-2);
await t.markRect("rect:what-matters", p.locator("div.bg-accent-soft").filter({ has: matters }).first());
for (const title of ["Covered", "Struggled", "Next lesson"]) {
  const b = block(title);
  if (await b.count()) await t.markRect(`rect:${title}`, b); else t.mark(`missing:${title}`);
}
await t.still("02-summary-top");
await t.still("03-summary-full", { fullPage: true });
// Slow read: Struggled with its quote, then Next lesson.
await t.smoothScrollTo(block("Struggled"), "struggled", { block: "center", ms: 2200 });
await t.markRect("rect:Struggled-centered", block("Struggled"));
const quote = block("Struggled").locator("span.italic").first();
if (await quote.count()) await t.markRect("rect:struggled-quote", quote, { text: await quote.innerText() });
await t.still("04-struggled"); await t.sleep(4000);
await t.smoothScrollTo(block("Next lesson"), "next-lesson", { block: "center", ms: 2200 });
await t.markRect("rect:Next lesson-centered", block("Next lesson"));
await t.still("05-next-lesson"); await t.sleep(4000);
const lesson = (await tutor(`/api/lessons/${lessonId}`)).body;
await t.finish({ lessonId, summary: lesson.summary });
console.log(JSON.stringify(lesson.summary, null, 1));
