// Demo film (85 s) - extra read-only takes on the live demo account.
//   node capture/d-takes.mjs D3mia|D3leo [take-name]
// Opens a student's page, then the newest lesson's "Preview what X will see".
// Preview saves nothing (the app says so on screen); nothing is sent or changed.
import { take } from "./recorder.mjs";
import { demoSession, LIVE } from "./prod.mjs";
// same ids as a-takes.mjs (importing it would run a take)
const IDS = { leo: "0cfb772e-53b2-4618-bffa-a0db56b0c8d4", mia: "596ba295-180f-48b3-8752-55c65dae25b0" };

const ch = process.argv[2];
const name = process.argv[3] ?? `d-${ch.toLowerCase()}-take1`;
const who = { D3mia: "Mia", D3leo: "Leo" }[ch];
if (!who) throw new Error(`No take for ${ch}`);

const a = await demoSession();
const t = await take(name, { cookies: a.cookies(), origin: LIVE });
const { page } = t;

try {
  await page.goto(`${LIVE}/student/${IDS[who.toLowerCase()]}`, { waitUntil: "load", timeout: 90000 });
  await page.locator("textarea").first().waitFor({ timeout: 60000 });
  await t.sleep(1200);
  t.mark("student-page");
  await t.markRect("about", page.locator("textarea").first());
  await t.markRect("look", page.getByText(/^Look:/).locator(".."));
  await t.sleep(3500);
  await t.still(`d3-${who.toLowerCase()}-page`);

  const lesson = page.locator('a[href*="/lesson/"]:not([href="/lesson/new"])').first();
  await t.smoothScrollTo(lesson, "Lessons", { block: "center" });
  t.mark("lesson-link", { text: (await lesson.innerText()).slice(0, 120) });
  await t.click(lesson, "lesson", { after: 1200 });
  await page.waitForLoadState("load");
  if (!/\/review/.test(page.url())) {
    const id = page.url().match(/lesson\/([0-9a-f-]{36})/)?.[1];
    if (id) await page.goto(`${LIVE}/lesson/${id}/review`, { waitUntil: "load", timeout: 90000 });
  }
  t.mark("lesson-page", { url: page.url() });
  const preview = page.getByRole("button", { name: new RegExp(`Preview what ${who} will see`) })
    .or(page.getByRole("link", { name: new RegExp(`Preview what ${who} will see`) })).first();
  await t.smoothScrollTo(preview, "Preview", { block: "center" });
  await t.markRect("games", page.getByText(/Practice games/i).first().locator(".."));
  await t.sleep(1500);
  const before = page.url();
  const newTab = page.context().waitForEvent("page", { timeout: 90000 }).catch(() => null);
  await t.click(preview, "Preview", { after: 200 });
  const tab = await Promise.race([
    newTab,
    page.waitForURL((u) => u.toString() !== before, { timeout: 90000 }).then(() => page).catch(() => null),
  ]);
  if (!tab) throw new Error("preview did not open");
  t.mark("preview-opened", { url: tab.url(), sameTab: tab === page });
  await tab.waitForLoadState("load");
  await tab.locator("button").first().waitFor({ timeout: 60000 });
  if (tab !== page) await t.follow(tab, "preview");
  await t.sleep(2500);
  await t.still(`d3-${who.toLowerCase()}-preview`);
  const startBtn = tab.locator("button").first();
  t.mark("preview-start-label", { text: (await startBtn.innerText()).trim() });
  await t.click(startBtn, "preview start", { after: 3500 });
  await t.still(`d3-${who.toLowerCase()}-task`);
  t.mark("preview-text", { text: (await tab.locator("body").innerText()).slice(0, 600) });
  await t.sleep(1500);
} catch (e) {
  console.error("TAKE FAILED:", e.message);
  await t.page.screenshot({ path: t.dir + "/stills/failure.png", fullPage: true }).catch(() => {});
}
await t.finish({ chapter: ch, site: LIVE });
