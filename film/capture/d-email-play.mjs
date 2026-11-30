// Demo film Scene 9: Alex plays the "Past tense" homework on their own link
// (signed out), so the app sends its real "Alex finished the homework" email
// to the demo tutor's confirmed address. Same slips as the C9 take (15/18).
//   node capture/d-email-play.mjs [take-name]
import { readFileSync } from "node:fs";
import { take } from "./recorder.mjs";
import { demoSession, LIVE } from "./prod.mjs";
import { playHomework } from "./player.mjs";

const name = process.argv[2] ?? "d-email-play-take1";
const ALEX = "90aefe24-c127-45a8-9cb6-a7879ea6f916";
const { lessonId } = JSON.parse(readFileSync(new URL("../notes/howto/c3-lesson.json", import.meta.url), "utf8"));
const a = await demoSession();
const alex = (await a(`/api/students/${ALEX}`)).body;
const lesson = (await a(`/api/lessons/${lessonId}`)).body;
const l = lesson.lesson ?? lesson;
const exercises = l.homework?.exercises ?? [];
if (!exercises.length) throw new Error("No games built yet.");
console.log("lesson:", l.title, "| sent:", Boolean(l.homework?.sentAt), "| done before:", Boolean(l.homework?.answers?.submittedAt ?? l.homework?.doneAt));

const t = await take(name, {});
const { page } = t;
try {
  await page.goto(`${LIVE}/s/${alex.studentKey}/quest/${lessonId}`, { waitUntil: "load", timeout: 90000 });
  await page.locator("button").first().waitFor({ timeout: 60000 });
  t.mark("start-card");
  await t.sleep(2500);
  await playHomework(t, exercises, { slips: ["choose:1", "catch:2"] });
  await t.sleep(3000);
  await t.still("email-play-end", { fullPage: true });
  t.mark("end-text", { text: (await page.locator("body").innerText()).slice(0, 500) });
  console.log((await page.locator("body").innerText()).slice(0, 400));
} catch (e) {
  console.error("TAKE FAILED:", e.message);
  await t.page.screenshot({ path: t.dir + "/stills/failure.png", fullPage: true }).catch(() => {});
}
await t.finish({ site: LIVE, lessonId });
