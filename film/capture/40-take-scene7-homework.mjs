// Scene 7 take: build games (real wait), tip, theme chip, preview, send.
import { readFileSync, writeFileSync } from "node:fs";
import { take } from "./recorder.mjs";
import { tutorSession } from "./session.mjs";
const { lessonId } = JSON.parse(readFileSync(new URL("../notes/alex-lesson.json", import.meta.url), "utf8"));
const tutor = await tutorSession();
const before = (await tutor(`/api/lessons/${lessonId}`)).body;
if (before.homework?.exercises?.length) throw new Error("games already built - this take must start from none");
const t = await take("scene7-homework-take1", { cookies: tutor.cookies() });
const tutorPage = t.page;
const p = tutorPage;
await p.goto(`http://localhost:3000/lesson/${lessonId}/review`, { waitUntil: "networkidle" });
t.mark("page-loaded");
const hw = p.locator("section#homework");
await t.smoothScrollTo(hw, "homework", { offset: 110, ms: 1800 });
await t.sleep(2500);
await t.markRect("rect:homework-panel", hw);
await t.still("00-homework-before");
const build = p.getByRole("button", { name: /Build games from Alex's mistakes/ });
await t.click(build, "build-games", { hold: 900, after: 0 });
const started = Date.now();
const err = p.locator("section#homework p.note-warn");
const done = p.getByRole("button", { name: "Build different ones" });
await t.sleep(3000); await t.still("01-reading-the-lesson");
const outcome = await Promise.race([
  done.waitFor({ timeout: 12 * 60000 }).then(() => "built"),
  err.waitFor({ timeout: 12 * 60000 }).then(() => "error"),
]);
const waitSeconds = (Date.now() - started) / 1000;
t.mark(`build-${outcome}`, { waitSeconds });
if (outcome === "error") {
  await t.markRect("rect:error", err, { text: await err.innerText() });
  await t.still("02-build-error"); await t.sleep(3000);
  await t.finish({ lessonId, outcome, waitSeconds });
  process.exit(2);
}
await t.sleep(3000);
await t.markRect("rect:games-list", hw.locator("ul").first());
await t.still("02-games-built");
// The tutor changes the tip into the child's own words (script's example).
const tip = hw.locator("label", { hasText: "Tip for Alex" }).locator("input");
await t.markRect("rect:tip", tip, { suggested: await tip.inputValue() });
await t.smoothScrollTo(tip, "tip", { block: "center", ms: 1500 });
await t.click(tip, "tip-field", { after: 300 });
await p.keyboard.press("Meta+A"); await t.sleep(250);
t.mark("type:tip", { rect: await t.rect(tip) });
await tip.pressSequentially("Tell me what you did yesterday: went, ate, saw, ran.", { delay: 50 });
await t.sleep(1200);
await t.still("03-tip-edited");
// Theme chip: the callback target. Shown closed; the theme list is never opened.
const chip = hw.locator("select").first();
await t.smoothScrollTo(chip, "theme-chip", { block: "center", ms: 1500 });
await t.markRect("rect:theme-chip", chip, { text: await chip.locator("option:checked").innerText() });
await t.still("04-theme-chip"); await t.sleep(2500);
// Preview in the student's screen (new tab). Nothing tapped there is saved.
const previewLink = hw.getByRole("link", { name: /Preview what Alex will see/ });
const popupPromise = p.context().waitForEvent("page");
await t.click(previewLink, "preview", { after: 0 });
const preview = await popupPromise;
await t.follow(preview, "student-preview");
await preview.waitForLoadState("networkidle");
await t.sleep(3000); await t.still("05-preview-intro");
await t.click(preview.locator("button.game-button").first(), "preview-start", { after: 2500 });
await t.markRect("rect:preview-panel", preview.locator(".game-panel").first());
await t.still("06-preview-first-question"); await t.sleep(4000);
await t.follow(tutorPage, "tutor");
await preview.close();
await tutorPage.bringToFront();
const send = hw.getByRole("button", { name: "Send to Alex" });
await t.smoothScrollTo(send, "send", { block: "center", ms: 1500 });
await t.sleep(1500);
await t.click(send, "send", { hold: 1000, after: 0 });
await hw.getByText("Sent · waiting").waitFor({ timeout: 30000 });
t.mark("sent");
await t.sleep(1000); await t.still("07-sent"); await t.sleep(3500);
const after = (await tutor(`/api/lessons/${lessonId}`)).body;
writeFileSync(new URL("../notes/alex-homework.json", import.meta.url), JSON.stringify(after.homework, null, 2));
await t.finish({ lessonId, outcome, waitSeconds, sentAt: after.homework?.sentAt });
console.log("build wait", waitSeconds, "s; exercises:", after.homework.exercises.map((e) => `${e.kind}:${e.title}:${e.rounds.length}`).join(" | "));
