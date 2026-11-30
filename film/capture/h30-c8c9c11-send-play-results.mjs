// C8 Send and see results, C9 The student's side, C11 Home screen.
// Three takes in a row: tutor sends; Alex plays on their private link (a
// clean browser with no tutor sign-in, so it is real, not a preview); tutor
// sees the results and the home screen.
import { readFileSync } from "node:fs";
import { take } from "./recorder.mjs";
import { demoSession, LIVE } from "./prod.mjs";
import { playHomework } from "./player.mjs";

const suffix = process.argv[2] ?? "take1";
const ALEX = "90aefe24-c127-45a8-9cb6-a7879ea6f916";
const { lessonId } = JSON.parse(readFileSync(new URL("../notes/howto/c3-lesson.json", import.meta.url), "utf8"));
const a = await demoSession();
const alex = (await a(`/api/students/${ALEX}`)).body;
const lesson = (await a(`/api/lessons/${lessonId}`)).body;
const exercises = (lesson.lesson ?? lesson).homework?.exercises ?? [];
if (!exercises.length) throw new Error("No games built yet.");
const review = `${LIVE}/lesson/${lessonId}/review`;

async function run(name, fn, opts) {
  const t = await take(name, opts);
  try { await fn(t); } catch (e) {
    console.error(`TAKE ${name} FAILED:`, e.message);
    await t.page.screenshot({ path: t.dir + "/stills/failure.png", fullPage: true }).catch(() => {});
  }
  await t.finish({ site: LIVE, lessonId });
}

// --- C8a: send
await run(`h-c8-send-${suffix}`, async (t) => {
  const { page } = t;
  await page.goto(review, { waitUntil: "networkidle" });
  const send = page.getByRole("button", { name: "Send to Alex" });
  await t.smoothScrollTo(page.getByText("Homework", { exact: true }).first(), "Homework", { block: "start", offset: 90 });
  await t.sleep(1200);
  await t.markRect("status-before", page.getByText("Not sent", { exact: true }).first());
  await t.click(send, "Send to Alex", { after: 400 });
  await page.getByText(/Sent/).first().waitFor({ timeout: 30000 });
  await t.sleep(2500);
  await t.markRect("status-after", page.getByText(/^Sent/).first());
  await t.still("c8-sent");
}, { cookies: a.cookies() });

// --- C9: Alex plays, on the student link, signed out
await run(`h-c9-play-${suffix}`, async (t) => {
  const { page } = t;
  await page.goto(`${LIVE}/s/${alex.studentKey}/quest/${lessonId}`, { waitUntil: "networkidle" });
  t.mark("start-card");
  await t.sleep(2500);
  await t.still("c9-start");
  await playHomework(t, exercises, { slips: ["choose:1", "catch:2"] });
  await t.sleep(3000);
  await t.still("c9-end", { fullPage: true });
  t.mark("end-text", { text: (await page.locator("body").innerText()).slice(0, 500) });
});

// --- C8b + C11: results, then home
await run(`h-c8-results-c11-home-${suffix}`, async (t) => {
  const { page } = t;
  await page.goto(review, { waitUntil: "networkidle" });
  await t.smoothScrollTo(page.getByText("Homework", { exact: true }).first(), "Homework", { block: "start", offset: 90 });
  await t.sleep(1500);
  await t.markRect("handed-in", page.getByText(/Handed in/).first());
  await t.still("c8-results", { fullPage: true });
  const answers = page.getByText("See the answers").first();
  if (await answers.isVisible()) {
    await t.click(answers, "See the answers", { after: 2500 });
    await t.still("c8-answers", { fullPage: true });
  }
  await t.sleep(1500);
  await page.goto(LIVE + "/", { waitUntil: "networkidle" });
  t.mark("home");
  await t.sleep(2000);
  for (const txt of ["Needs you", "What the children have been doing", "Students"]) {
    await t.markRect(`home:${txt}`, page.getByText(txt, { exact: false }).first());
  }
  await t.still("c11-home", { fullPage: true });
  await t.smoothScrollTo(page.getByText("Students", { exact: true }).first(), "Students", { block: "start", offset: 40, ms: 2400 });
  await t.sleep(2500);
}, { cookies: a.cookies() });
