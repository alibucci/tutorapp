// C1 Sign in and your account + C2 Add a student (form filled, not sent),
// then Alex's page. Live site, demo tutor. The password never reaches a log.
import { take } from "./recorder.mjs";
import { DEMO, env, LIVE } from "./prod.mjs";

const name = process.argv[2] ?? "h-c1c2-take1";
const t = await take(name);
const { page } = t;
const field = (label) => page.locator(`label:has(> span.label:text-is("${label}"))`).locator("input, select, textarea").first();
try {
  await page.goto(LIVE + "/login", { waitUntil: "networkidle" });
  t.mark("login-page");
  await t.sleep(1500);
  await t.type(page.getByLabel("Email or username"), DEMO.email, "Email or username");
  const pw = page.locator("input[type=password]");
  await t.click(pw, "field:Password", { after: 300 });
  t.mark("type:Password", { rect: await t.rect(pw) });
  await pw.pressSequentially(env().DEMO_PASSWORD, { delay: 70 });
  await t.sleep(500);
  const show = page.getByRole("button", { name: "Show" });
  await show.hover(); await t.markRect("hover:Show", show);
  await t.sleep(900);
  await t.click(page.getByRole("button", { name: "Sign in" }), "Sign in", { after: 500 });
  await page.waitForURL((u) => !u.pathname.startsWith("/login"), { timeout: 30000 });
  await page.waitForLoadState("networkidle");
  t.mark("after-sign-in", { url: page.url() });
  if (!page.url().endsWith("/account")) {
    const avatar = page.locator("header a[href='/account']").first();
    await t.click(avatar, "avatar", { after: 500 });
    await page.waitForURL("**/account");
    await page.waitForLoadState("networkidle");
  }
  t.mark("account");
  await t.sleep(1500);
  const pwHead = page.getByRole("heading", { name: "Change your password" });
  await t.markRect("pw-card", pwHead.locator("xpath=ancestor::*[self::section or self::form or contains(@class,'card')][1]"));
  await t.click(page.getByLabel("Current password"), "field:Current password", { after: 900 });
  await t.markRect("New password", page.getByLabel("New password"));
  await t.markRect("Change password button", page.getByRole("button", { name: "Change password" }));
  await t.sleep(1500);
  await t.still("c1-account", { fullPage: true });
  // Home: point at New lesson and the round avatar.
  await t.click(page.locator("header a[href='/']").first(), "logo home", { after: 500 });
  await page.waitForURL(LIVE + "/");
  await page.waitForLoadState("networkidle");
  t.mark("home");
  await t.sleep(1200);
  const nl = page.getByRole("link", { name: "New lesson" }).first();
  await page.mouse.move(...Object.values(await nl.boundingBox()).slice(0, 2).map((v, i) => v + (i ? 18 : 40)), { steps: 30 });
  await t.markRect("hover:New lesson", nl);
  await t.sleep(1200);
  const av = page.locator("header a[href='/account']").first();
  const ab = await av.boundingBox();
  await page.mouse.move(ab.x + ab.width / 2, ab.y + ab.height / 2, { steps: 30 });
  await t.markRect("hover:avatar", av);
  await t.sleep(1500);

  // C2: home -> Students -> Add student
  t.mark("c2-start");
  const tile = page.getByRole("link", { name: /Add student/ }).last();
  await t.smoothScrollTo(tile, "Students", { block: "center" });
  await t.click(tile, "Add student tile", { after: 500 });
  await page.waitForURL("**/student/new");
  await page.waitForLoadState("networkidle");
  t.mark("add-student-page");
  await t.sleep(1200);
  await t.type(field("Name"), "Alex", "Name");
  await t.type(field("Age"), "9", "Age");
  const level = field("English level");
  await t.click(level, "English level", { after: 300 });
  await level.selectOption({ label: "Elementary (A2)" }); t.mark("select:Elementary (A2)");
  await t.sleep(700);
  const goal = field("Goal");
  await t.click(goal, "Goal", { after: 300 });
  await goal.selectOption({ label: "School English" }); t.mark("select:School English");
  await t.sleep(700);
  const about = field("About them");
  await t.smoothScrollTo(about, "About them", { block: "center" });
  await t.type(about, "Loves the Avengers and superheroes. Likes drawing.", "About them", { delay: 45 });
  await t.markRect("Look", field("Look"));
  await t.markRect("Theme", field("Theme for homework"));
  await t.markRect("Add student button", page.getByRole("button", { name: "Add student" }));
  await t.sleep(2000);
  await t.still("c2-form", { fullPage: true });

  // Not sent: Alex already exists. His page instead.
  await page.goto(LIVE + "/student/90aefe24-c127-45a8-9cb6-a7879ea6f916", { waitUntil: "networkidle" });
  t.mark("alex-page");
  await t.sleep(1500);
  const look = page.getByText("Look:", { exact: false }).first();
  await t.smoothScrollTo(look, "Look line", { block: "center" });
  await t.markRect("look-line", look.locator("xpath=.."));
  await t.sleep(3000);
  await t.still("c2-alex", { fullPage: true });
} catch (e) {
  console.error("TAKE FAILED:", e.message);
  await page.screenshot({ path: t.dir + "/stills/failure.png", fullPage: true }).catch(() => {});
}
await t.finish({ chapter: "C1+C2", site: LIVE });
