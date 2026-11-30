// C3 New lesson and recording + C4 The debrief, one take on the live site.
import { take } from "./recorder.mjs";
import { installMic, say } from "./mic.mjs";
import { demoSession, LIVE } from "./prod.mjs";
import { writeFileSync } from "node:fs";

const name = process.argv[2] ?? "h-c3c4-take1";
const a = await demoSession();
const t = await take(name, {
  cookies: a.cookies(),
  args: ["--autoplay-policy=no-user-gesture-required"],
  setup: (ctx) => installMic(ctx),
});
const { page } = t;
try {
  await page.goto(LIVE + "/", { waitUntil: "networkidle" });
  t.mark("home");
  await t.sleep(1500);
  await t.click(page.getByRole("link", { name: "New lesson" }).first(), "New lesson");
  await page.waitForURL("**/lesson/new");
  await t.sleep(1200);
  t.mark("new-lesson-page");
  const student = page.locator("select").first();
  await t.click(student, "Student", { after: 300 });
  await student.selectOption({ label: "Alex" });
  await t.sleep(900);
  await t.type(page.getByPlaceholder("Fractions - Tuesday"), "Past tense", "Lesson");
  await t.markRect("language", page.getByText("Language of the lesson"));
  await t.sleep(900);
  const online = page.getByText("Online lesson", { exact: true });
  await online.scrollIntoViewIfNeeded();
  await t.markRect("setting-online", online);
  await t.markRect("setting-classroom", page.getByText("Physical classroom", { exact: true }));
  await t.sleep(1500);
  await t.click(page.getByRole("button", { name: "Set up the mic" }), "Set up the mic", { after: 500 });
  await page.waitForURL(/\/lesson\/[^/]+$/, { timeout: 30000 });
  const lessonId = page.url().split("/").pop();
  t.mark("recorder-page", { lessonId });
  await page.getByText("Input level").waitFor();
  await t.sleep(1500);
  await t.markRect("mic-picker", page.locator("select").first());
  await t.markRect("level", page.getByLabel("Microphone input level"));
  await say(t, "check", 1000);
  const start = page.getByRole("button", { name: "Start lesson" });
  await start.waitFor();
  await page.waitForFunction(() => [...document.querySelectorAll("button")].some((b) => b.textContent.trim() === "Start lesson" && !b.disabled), null, { timeout: 15000 });
  await t.click(start, "Start lesson", { after: 1500 });
  // Guard: the lesson clock must keep real time, or the take is useless.
  const clock = async () => (await page.locator("span.font-mono").first().textContent()).trim().slice(0, 5);
  const c0 = Date.now();
  for (const l of ["L1", "L2", "L3", "L4", "L5", "L6"]) await say(t, l, 1600);
  await t.sleep(5000); // last clips come back
  const [m, sec] = (await clock()).split(":").map(Number);
  const wall = (Date.now() - c0) / 1000;
  t.mark("clock-check", { clock: m * 60 + sec, wall });
  if (m * 60 + sec < wall * 0.8) throw new Error(`lesson clock ${m * 60 + sec}s vs ${wall.toFixed(0)}s wall`);
  await t.still("c3-transcript", { fullPage: true });
  await t.click(page.getByRole("button", { name: "Finish & review" }), "Finish & review", { after: 900 });
  await t.click(page.getByRole("dialog").getByRole("button", { name: "Finish & review" }), "confirm Finish & review", { after: 500 });
  await page.waitForURL(/debrief/, { timeout: 60000 });
  t.mark("debrief-page");
  await t.sleep(2000);
  await t.still("c4-ready");
  await t.click(page.getByRole("button", { name: "Start debrief" }), "Start debrief", { after: 1200 });
  const answers = ["D1", "D2", "D3", "D4", "D5"];
  for (let i = 0; i < answers.length; i++) {
    t.mark(`prompt:${i + 1}`);
    await say(t, answers[i], 1500);
    const last = i === answers.length - 1;
    await t.click(page.getByRole("button", { name: last ? "Finish" : "Next prompt", exact: true }), last ? "Finish" : `Next prompt ${i + 1}`, { after: 800 });
  }
  const saveBtn = page.getByRole("button", { name: "Save debrief" });
  await saveBtn.waitFor({ timeout: 90000 });
  await page.waitForFunction(() => [...document.querySelectorAll("button")].some((b) => b.textContent.trim() === "Save debrief" && !b.disabled), null, { timeout: 90000 });
  await t.sleep(1500);
  // The recogniser writes the made-up word as "go ed"; the tutor puts it right,
  // as the page asks ("Fix anything the recogniser got wrong").
  const struggled = page.getByLabel("What did they struggle with?");
  const heard = await struggled.inputValue();
  t.mark("heard:struggled", { text: heard });
  if (!/goed/i.test(heard)) {
    await t.smoothScrollTo(struggled, "struggled answer", { block: "center" });
    await t.click(struggled, "field:struggled", { after: 300 });
    await struggled.selectText();
    t.mark("type:struggled fix", { rect: await t.rect(struggled), text: "Alex still says goed instead of went." });
    await struggled.pressSequentially("Alex still says goed instead of went.", { delay: 45 });
    await t.sleep(600);
  }
  await t.still("c4-answers", { fullPage: true });
  await t.click(saveBtn, "Save debrief", { after: 3000 });
  t.mark("after-save", { url: page.url() });
  await t.sleep(4000);
  writeFileSync(new URL("../notes/howto/c3-lesson.json", import.meta.url), JSON.stringify({ lessonId, take: name }, null, 2));
} catch (e) {
  console.error("TAKE FAILED:", e.message);
  await page.screenshot({ path: t.dir + "/stills/failure.png", fullPage: true }).catch(() => {});
}
await t.finish({ chapter: "C3+C4", site: LIVE });
