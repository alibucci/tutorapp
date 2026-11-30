// Add-on chapters (A1-A15), one take each, on the live demo account.
//   node capture/a-takes.mjs A14 [take-name]
// Every take is a real session of the app; nothing is drawn into the footage.
import { take } from "./recorder.mjs";
import { demoSession, LIVE } from "./prod.mjs";
import { installMic, say } from "./mic.mjs";

export const IDS = {
  alex: "90aefe24-c127-45a8-9cb6-a7879ea6f916",
  leo: "0cfb772e-53b2-4618-bffa-a0db56b0c8d4",
  mia: "596ba295-180f-48b3-8752-55c65dae25b0",
  sam: "d951622a-a961-4d75-bcbd-a67f6c065ff9",
};
export const KEYS = { sam: "EGGeAA2PUNFkCVH598H5YQ" };
export const LESSONS = {
  miaFirst: "0ba71ef8-3795-42de-b9d1-dfca2dabaf6d",
  alexPast: "ad38e6fc-fc83-4070-8ac9-7365dc7d8091",
  samFirst: "18100683-6673-4c0e-b359-a8f90ac7476f",
};
const ch = process.argv[2];
const name = process.argv[3] ?? `a-${ch.toLowerCase()}-take1`;

const a = await demoSession();
const STUDENT_LINK = ["A6"].includes(ch); // played on the student's own link: no tutor session
const opts = { cookies: STUDENT_LINK ? [] : a.cookies(), permissions: ["clipboard-read", "clipboard-write"], origin: LIVE };
const mic = ["A1", "A6", "A13", "A13b", "A15", "A15b"].includes(ch);
if (mic) { opts.setup = (context) => installMic(context); opts.args = ["--autoplay-policy=no-user-gesture-required"]; }
const t = await take(name, opts);
const { page } = t;
const btn = (label, exact = true) => page.getByRole("button", { name: label, exact });
const go = async (path, label) => {
  await page.goto(LIVE + path, { waitUntil: "networkidle" });
  await t.sleep(400);
  t.mark(label);
};

const takes = {
  // ------------------------------------------------------------ A14 in the room
  async A14() {
    await go("/", "home");
    await t.sleep(1200);
    await t.click(page.getByRole("link", { name: "New lesson" }).first(), "New lesson", { after: 1800 });
    t.mark("new-lesson-page");
    const setting = page.getByText("Setting", { exact: true });
    await t.smoothScrollTo(setting, "Setting", { block: "start", offset: 200 });
    await t.markRect("setting", setting.locator(".."));
    await t.sleep(1200);
    const room = page.getByText("Physical classroom", { exact: true });
    await t.click(room, "Physical classroom", { after: 600 });
    await t.markRect("room-hint", page.getByText(/Only speech close to your phone/));
    await t.sleep(5000);
    await t.still("a14-room");
    await t.sleep(1500);
  },

  // ------------------------------------------------------------ A5 adults
  async A5() {
    await go(`/student/${IDS.sam}`, "sam-page");
    await t.sleep(1500);
    await t.markRect("profile", page.getByText("About Sam", { exact: true }).locator(".."));
    await t.markRect("age-goal", page.locator("input").first());
    await t.markRect("about", page.locator("textarea").first());
    await t.markRect("look", page.getByText(/^Look:/).locator(".."));
    await t.markRect("adult-line", page.getByText(/An adult: no parent message/));
    await t.sleep(5500);
    await t.still("a5-sam");
    const lesson = page.getByRole("link", { name: /First look/ }).first();
    await t.smoothScrollTo(lesson, "Lessons", { block: "center" });
    await t.click(lesson, "First look", { after: 1200 });
    await page.waitForLoadState("networkidle");
    t.mark("lesson-page");
    const preview = page.getByRole("button", { name: /Preview what Sam will see/ }).or(page.getByRole("link", { name: /Preview what Sam will see/ })).first();
    await t.smoothScrollTo(preview, "Preview", { block: "center" });
    await t.markRect("games", page.getByText("Practice games", { exact: false }).first().locator(".."));
    await t.sleep(1500);
    const [tab] = await Promise.all([page.context().waitForEvent("page"), t.click(preview, "Preview", { after: 200 })]);
    await tab.waitForLoadState("networkidle");
    await t.follow(tab, "preview");
    await t.sleep(2500);
    await t.still("a5-preview");
    const startBtn = tab.locator("button").first();
    t.mark("preview-start-label", { text: (await startBtn.innerText()).trim() });
    await t.click(startBtn, "preview start", { after: 3500 });
    await t.still("a5-preview-task");
    t.mark("preview-text", { text: (await tab.locator("body").innerText()).slice(0, 600) });
    await t.sleep(1500);
  },

  // ------------------------------------------------------------ A10 weekly note
  async A10() {
    await go(`/student/${IDS.alex}`, "alex-page");
    const head = page.getByRole("heading", { name: "Weekly note" });
    await t.smoothScrollTo(head, "Weekly note", { block: "start", offset: 120 });
    await t.sleep(1200);
    await t.click(btn("Draft this week"), "Draft this week", { after: 300 });
    await page.waitForFunction(() => ![...document.querySelectorAll("button")].some((b) => /Drafting/.test(b.textContent)), null, { timeout: 180000 });
    t.mark("drafted");
    await t.sleep(800);
    const card = page.getByText(/not yet visible to the parent/).locator("xpath=ancestor::div[contains(@class,'card')][1]");
    await t.markRect("note-card", card);
    await t.markRect("tag", page.getByText(/not yet visible to the parent/));
    await t.sleep(3000);
    const home = card.locator("label", { hasText: "At home" }).locator("textarea");
    await home.scrollIntoViewIfNeeded();
    await t.markRect("at-home", home);
    await t.click(home, "field:At home", { after: 200 });
    await home.evaluate((el) => { el.setSelectionRange(el.value.length, el.value.length); });
    t.mark("type:at home", { rect: await t.rect(home), text: "\nAsk Alex about the weekend: went, ate, saw." });
    await home.press("Enter");
    await home.pressSequentially("Ask Alex about the weekend: went, ate, saw.", { delay: 55 });
    await t.sleep(1000);
    const approve = btn("Approve");
    await t.click(approve, "Approve", { after: 300 });
    await page.getByText("visible to parent", { exact: true }).waitFor({ timeout: 30000 });
    t.mark("approved");
    await t.markRect("tag-after", page.getByText("visible to parent", { exact: true }));
    await t.sleep(1500);
    const unpub = btn("Unpublish");
    await unpub.scrollIntoViewIfNeeded();
    const r = await t.rect(unpub);
    await page.mouse.move((r.x + r.w / 2) * 2, (r.y + r.h / 2) * 2, { steps: 25 });
    t.mark("hover:Unpublish", { rect: r, x: r.x + r.w / 2, y: r.y + r.h / 2 });
    await t.sleep(2500);
    await t.still("a10-approved");
  },

  // A10, second half: the same note, edited and approved (take1 has the draft)
  async A10b() {
    await go(`/student/${IDS.alex}`, "alex-page-prep");
    const card = () => page.getByText(/visible to the parent|visible to parent/).first().locator("xpath=ancestor::div[contains(@class,'card')][1]");
    const home = () => card().locator("label", { hasText: "At home" }).locator("textarea");
    // off camera: undo take1's edit, then Unpublish (which also saves the text)
    const v = await home().inputValue();
    const clean = v.replace(/\s*Ask Alex about the weekend: went, ate, saw\./g, "").replace(/\s*Praise him when he gets it right\./g, "");
    if (clean !== v) await home().fill(clean);
    if (await btn("Unpublish").isVisible()) { await btn("Unpublish").click(); await page.getByText(/not yet visible to the parent/).waitFor(); }
    else if (clean !== v) throw new Error("note is not approved; cannot save the repair");
    await go(`/student/${IDS.alex}`, "alex-page");
    const head = page.getByRole("heading", { name: "Weekly note" });
    await t.smoothScrollTo(head, "Weekly note", { block: "start", offset: 120 });
    await t.markRect("note-card", card());
    await t.markRect("tag", page.getByText(/not yet visible to the parent/));
    await t.sleep(2000);
    const box = home();
    await box.scrollIntoViewIfNeeded();
    await t.markRect("at-home", box);
    await t.click(box, "field:At home", { after: 200 });
    await box.evaluate((el) => { el.setSelectionRange(el.value.length, el.value.length); el.scrollTop = el.scrollHeight; });
    t.mark("type:at home", { rect: await t.rect(box), text: " Praise him when he gets it right." });
    await box.pressSequentially(" Praise him when he gets it right.", { delay: 55 });
    await t.sleep(1000);
    await t.click(btn("Approve"), "Approve", { after: 300 });
    await page.getByText("visible to parent", { exact: true }).waitFor({ timeout: 30000 });
    t.mark("approved");
    await t.markRect("tag-after", page.getByText("visible to parent", { exact: true }));
    await t.sleep(1500);
    const unpub = btn("Unpublish");
    const r = await t.rect(unpub);
    await page.mouse.move((r.x + r.w / 2) * 2, (r.y + r.h / 2) * 2, { steps: 25 });
    t.mark("hover:Unpublish", { rect: r, x: r.x + r.w / 2, y: r.y + r.h / 2 });
    await t.sleep(2500);
    await t.still("a10b-approved", { fullPage: true });
  },

  // ------------------------------------------------------------ A4 profile options (Mia)
  async A4() {
    await go(`/student/${IDS.mia}`, "mia-page-prep");
    // off camera: Short tasks off, Look automatic, so the change can be shown
    const short = page.getByRole("checkbox", { name: /Short tasks/ });
    const look = page.locator("select").filter({ has: page.locator('option[value="plain"]') }).first();
    const about = page.locator("textarea").first();
    const base = "Loves animals and dancing.";
    let dirty = false;
    if (await short.isChecked()) { await short.uncheck(); dirty = true; }
    if ((await look.inputValue()) !== "") { await look.selectOption(""); dirty = true; }
    if ((await about.inputValue()) !== base) { await about.fill(base); dirty = true; }
    if (dirty) {
      await btn("Save").click();
      await page.waitForFunction(() => ![...document.querySelectorAll("button")].some((b) => /Saving/.test(b.textContent)), null, { timeout: 180000 });
    }
    await go(`/student/${IDS.mia}`, "mia-page");
    await t.sleep(1500);
    await t.markRect("profile", page.getByText("About Mia", { exact: true }).locator("xpath=ancestor::section[1]"));
    const area = page.locator("textarea").first();
    await t.click(area, "field:About them", { after: 200 });
    await area.evaluate((el) => el.setSelectionRange(el.value.length, el.value.length));
    t.mark("type:about", { rect: await t.rect(area), text: " Has a pet rabbit." });
    await area.pressSequentially(" Has a pet rabbit.", { delay: 60 });
    await t.sleep(700);
    await t.click(short, "Short tasks", { after: 900 });
    await t.markRect("tasks-line", page.getByText(/^Tasks:/).locator(".."));
    const lookSel = page.locator("select").filter({ has: page.locator('option[value="plain"]') }).first();
    await t.click(lookSel, "Look", { after: 300 });
    await page.keyboard.press("Escape").catch(() => {});
    await lookSel.selectOption("game");
    t.mark("look-game", { rect: await t.rect(lookSel) });
    await t.sleep(1200);
    await t.markRect("look-line", page.getByText(/^Look:/).locator(".."));
    await t.click(btn("Save"), "Save", { after: 300 });
    await page.waitForFunction(() => ![...document.querySelectorAll("button")].some((b) => /Saving/.test(b.textContent)), null, { timeout: 180000 });
    t.mark("saved");
    await t.sleep(1500);
    await t.markRect("saved-note", page.getByText(/Saved\. The next homework/));
    await t.sleep(1500);
    const theme = btn("Make a new theme");
    await t.click(theme, "Make a new theme", { after: 300 });
    await page.waitForFunction(() => ![...document.querySelectorAll("button")].some((b) => /Making a theme/.test(b.textContent)), null, { timeout: 180000 });
    t.mark("theme-done");
    await t.sleep(1200);
    await t.markRect("look-line-after", page.getByText(/^Look:/).locator(".."));
    t.mark("look-text", { text: await page.getByText(/^Look:/).locator("..").innerText() });
    await t.sleep(3000);
    await t.still("a4-mia");
  },

  // ------------------------------------------------------------ A9 family sign-in (Mia)
  async A9() {
    await go(`/student/${IDS.mia}`, "mia-page");
    const head = page.getByRole("heading", { name: "Family sign-in" });
    await t.smoothScrollTo(head, "Family sign-in", { block: "start", offset: 120 });
    await t.markRect("family-card", head.locator("xpath=ancestor::section[1]"));
    await t.sleep(2000);
    const user = head.locator("xpath=ancestor::section[1]").locator("input").first();
    await t.markRect("username", user);
    t.mark("username-value", { text: await user.inputValue() });
    await t.click(btn("Create sign-in"), "Create sign-in", { after: 300 });
    const pw = page.getByText("Password", { exact: false }).locator("xpath=following-sibling::dd[1]");
    await page.getByText(/Shown once/).waitFor({ timeout: 30000 });
    t.mark("issued");
    await t.markRect("password", page.locator("dd.font-mono").nth(1));
    await t.markRect("issued-card", page.getByText(/Shown once/).locator(".."));
    await t.sleep(2500);
    await t.click(btn("Copy sign-in message"), "Copy sign-in message", { after: 1600 });
    await t.click(btn("Done"), "Done", { after: 1200 });
    const reset = btn("Reset password"), remove = btn("Remove");
    for (const [b, l] of [[reset, "Reset password"], [remove, "Remove"]]) {
      const r = await t.rect(b);
      await page.mouse.move((r.x + r.w / 2) * 2, (r.y + r.h / 2) * 2, { steps: 25 });
      t.mark(`hover:${l}`, { rect: r, x: r.x + r.w / 2, y: r.y + r.h / 2 });
      await t.sleep(1000);
    }
    await this.A9links();
  },
  // A9, second half: the private links (take1 has the sign-in)
  async A9b() {
    await go(`/student/${IDS.mia}`, "mia-page");
    await t.sleep(1000);
    await this.A9links();
  },
  async A9links() {
    const links = page.locator("summary", { hasText: "Private links, no password" });
    await t.smoothScrollTo(links, "Private links", { block: "center" });
    await t.sleep(600);
    await t.click(links, "Show links", { after: 1200 });
    const box = page.locator("details", { has: links });
    await box.scrollIntoViewIfNeeded().catch(() => {});
    await t.markRect("links", box);
    await t.sleep(1500);
    await t.click(page.getByRole("button", { name: "Copy" }).first(), "Copy student link", { after: 1400 });
    const rep = btn("Replace both links");
    const r = await t.rect(rep);
    if (r) {
      await page.mouse.move((r.x + r.w / 2) * 2, (r.y + r.h / 2) * 2, { steps: 25 });
      t.mark("hover:Replace both links", { rect: r, x: r.x + r.w / 2, y: r.y + r.h / 2 });
    }
    await t.sleep(2500);
    await t.still("a9-links");
  },

  // ------------------------------------------------------------ A3 extra homework from your words (Alex)
  async A3() {
    await go(`/student/${IDS.alex}`, "alex-page");
    const head = page.getByText("Extra homework", { exact: true }).first();
    await t.smoothScrollTo(head, "Extra homework", { block: "start", offset: 120 });
    await t.markRect("extra-card", head.locator(".."));
    await t.sleep(1200);
    const box = head.locator("xpath=ancestor::*[.//textarea][1]").locator("textarea");
    await t.type(box, "adding and taking away up to 20", "extra", { delay: 70 });
    await t.click(btn("Make homework"), "Make homework", { after: 300 });
    await page.waitForURL(/\/lesson\/.+\/review/, { timeout: 240000 });
    await page.waitForLoadState("networkidle");
    t.mark("review-page", { url: page.url() });
    await t.sleep(1500);
    const hw = page.getByRole("heading", { name: "Homework" });
    await t.smoothScrollTo(hw, "Homework", { block: "start", offset: 100 });
    await t.markRect("games", page.getByText(/Practice games/i).first().locator(".."));
    t.mark("games-text", { text: (await page.getByText(/Practice games/i).first().locator("..").innerText()).slice(0, 500) });
    await t.sleep(3500);
    const preview = page.getByRole("button", { name: /Preview what Alex will see/ }).or(page.getByRole("link", { name: /Preview what Alex will see/ })).first();
    await t.smoothScrollTo(preview, "Preview", { block: "center" });
    await t.sleep(600);
    const [tab] = await Promise.all([page.context().waitForEvent("page"), t.click(preview, "Preview", { after: 200 })]);
    await tab.waitForLoadState("networkidle");
    await t.follow(tab, "preview");
    await t.sleep(2500);
    await t.still("a3-preview");
    await t.click(tab.locator("button").first(), "preview start", { after: 3000 });
    t.mark("preview-text", { text: (await tab.locator("body").innerText()).slice(0, 600) });
    await t.still("a3-preview-question");
    await t.sleep(1500);
    await tab.close();
    await t.follow(page, "main");
    await t.sleep(600);
    const send = page.getByRole("button", { name: /^Send to Alex/ });
    await t.smoothScrollTo(send, "Send", { block: "center" });
    await t.click(send, "Send to Alex", { after: 2500 });
    t.mark("sent");
    await t.still("a3-sent");
    await t.sleep(1000);
  },

  // ------------------------------------------------------------ A7 your own picture (Mia)
  async A7() {
    await go(`/lesson/${LESSONS.miaFirst}/review`, "mia-review");
    const hw = page.getByRole("heading", { name: "Homework" });
    await t.smoothScrollTo(hw, "Homework", { block: "start", offset: 100 });
    await t.sleep(1500);
    const up = page.locator("label", { hasText: "Upload my own" });
    await t.smoothScrollTo(up, "picture", { block: "center" });
    await t.markRect("picture", page.locator('img[alt="Homework picture"]'));
    await t.sleep(1200);
    const r = await t.rect(up);
    await page.mouse.move((r.x + r.w / 2) * 2, (r.y + r.h / 2) * 2, { steps: 30 });
    t.mark("hover:Upload my own", { rect: r, x: r.x + r.w / 2, y: r.y + r.h / 2 });
    await t.sleep(700);
    const [chooser] = await Promise.all([page.waitForEvent("filechooser"), (async () => {
      t.mark("click:Upload my own", { rect: r, x: r.x + r.w / 2, y: r.y + r.h / 2 });
      await page.mouse.click((r.x + r.w / 2) * 2, (r.y + r.h / 2) * 2);
    })()]);
    await t.sleep(900);
    await chooser.setFiles(new URL("../notes/howto/pics/Penguin.jpg", import.meta.url).pathname);
    t.mark("file-chosen");
    await page.waitForFunction(() => !/Uploading/.test(document.body.innerText), null, { timeout: 60000 });
    await page.waitForLoadState("networkidle");
    t.mark("uploaded");
    await t.sleep(1500);
    await t.markRect("picture-after", page.locator('img[alt="Homework picture"]'));
    const qs = page.getByText("With the picture", { exact: true }).locator("..");
    await t.smoothScrollTo(qs, "With the picture", { block: "center" });
    await t.markRect("questions", qs);
    await t.sleep(4000);
    await t.still("a7-picture", { fullPage: true });
  },

  // ------------------------------------------------------------ A8 manage homework (Mia, then Alex)
  async A8() {
    await go(`/lesson/${LESSONS.miaFirst}/review`, "mia-review");
    const hw = page.getByRole("heading", { name: "Homework" });
    await t.smoothScrollTo(hw, "Homework", { block: "start", offset: 100 });
    await t.markRect("games", page.getByText(/Practice games/i).first().locator(".."));
    t.mark("games-before", { text: (await page.getByText(/Practice games/i).first().locator("..").innerText()).slice(0, 400) });
    await t.sleep(1500);
    await t.click(btn("Build different ones"), "Build different ones", { after: 300 });
    await page.waitForFunction(() => !/Building|Making the games/.test(document.body.innerText), null, { timeout: 240000 });
    await page.waitForLoadState("networkidle");
    t.mark("rebuilt", { text: (await page.getByText(/Practice games/i).first().locator("..").innerText()).slice(0, 400) });
    await t.sleep(2500);
    const send = page.getByRole("button", { name: /^Send to Mia/ });
    await t.smoothScrollTo(send, "Send", { block: "center" });
    await t.click(send, "Send to Mia", { after: 2000 });
    await page.waitForLoadState("networkidle");
    t.mark("sent");
    const back = btn("Take back");
    await back.waitFor({ timeout: 20000 });
    await t.smoothScrollTo(back, "Take back", { block: "center" });
    await t.markRect("status-sent", page.getByText(/Sent · waiting/));
    await t.sleep(1200);
    await t.click(back, "Take back", { after: 600 });
    const confirm = page.getByRole("dialog").getByRole("button").filter({ hasText: /Take back/ });
    if (await confirm.count()) await t.click(confirm.first(), "confirm Take back", { after: 600 });
    await page.getByText("Not sent", { exact: true }).waitFor({ timeout: 20000 });
    t.mark("taken-back");
    await t.markRect("status-back", page.getByText("Not sent", { exact: true }));
    await t.sleep(2000);
    // Alex: handed in -> a second go
    await go(`/lesson/${LESSONS.alexPast}/review`, "alex-review");
    const hw2 = page.getByRole("heading", { name: "Homework" });
    await t.smoothScrollTo(hw2, "Homework", { block: "start", offset: 100 });
    await t.markRect("handed-in", page.getByText("Handed in", { exact: true }));
    await t.sleep(1500);
    const again = page.getByRole("button", { name: /do it again/ });
    await t.smoothScrollTo(again, "do it again", { block: "center" });
    await t.click(again, "Let Alex do it again", { after: 900 });
    await t.markRect("dialog", page.getByRole("dialog").first());
    await t.sleep(2200);
    await t.click(page.getByRole("button", { name: "Clear and hand back" }), "Clear and hand back", { after: 300 });
    await page.getByText(/Sent · waiting/).waitFor({ timeout: 20000 });
    t.mark("handed-back");
    await t.smoothScrollTo(page.getByRole("heading", { name: "Homework" }), "Homework after", { block: "start", offset: 100 });
    await t.markRect("status-again", page.getByText(/Sent · waiting/));
    await t.sleep(2500);
    await t.still("a8-alex");
  },

  // ------------------------------------------------------------ A13 first note about a new student (Leo)
  async A13() {
    await go(`/student/${IDS.leo}`, "leo-page");
    const card = page.getByText(/Tell the app about Leo/).locator("xpath=ancestor::div[contains(@class,'card')][1]");
    await t.smoothScrollTo(card, "Tell the app", { block: "center" });
    await t.markRect("intro-card", card);
    await t.sleep(2000);
    await t.click(btn("Record a note"), "Record a note", { after: 300 });
    await page.waitForURL(/debrief/, { timeout: 30000 });
    await page.waitForLoadState("networkidle");
    t.mark("debrief-page");
    await t.sleep(2000);
    await t.still("a13-ready", { fullPage: true });
    const startBtn = btn("Start");
    await startBtn.waitFor({ timeout: 15000 });
    await t.click(startBtn, "Start", { after: 1200 });
    const answers = ["I1", "I2", "I3", "I4", "I5"];
    for (let i = 0; i < answers.length; i++) {
      t.mark(`prompt:${i + 1}`);
      await say(t, answers[i], 1500);
      const last = i === answers.length - 1;
      await t.click(page.getByRole("button", { name: last ? "Finish" : "Next prompt", exact: true }), last ? "Finish" : `Next prompt ${i + 1}`, { after: 800 });
    }
    const save = btn("Save note");
    await page.waitForFunction(() => [...document.querySelectorAll("button")].some((b) => b.textContent.trim() === "Save note" && !b.disabled), null, { timeout: 90000 });
    t.mark("answers");
    await t.sleep(1500);
    await t.still("a13-answers", { fullPage: true });
    await this.A13save(save);
  },
  async A13b() {
    await go(`/lesson/${process.env.LESSON}/debrief`, "debrief-page");
    await t.sleep(1000);
    const again = btn("Record again");
    if (await again.isVisible()) {
      await again.click(); await t.sleep(800);
      const dlg = page.getByRole("dialog");
      if (await dlg.count()) await dlg.getByRole("button").last().click();
      await t.sleep(800);
    }
    await page.waitForLoadState("networkidle");
    await t.sleep(2500);
    await t.click(btn("Start"), "Start", { after: 1200 });
    await page.getByRole("button", { name: "Next prompt", exact: true }).waitFor({ timeout: 15000 });
    const answers = ["I1", "I2", "I3", "I4", "I5"];
    for (let i = 0; i < answers.length; i++) {
      t.mark(`prompt:${i + 1}`);
      await say(t, answers[i], 1500);
      const last = i === answers.length - 1;
      await t.click(page.getByRole("button", { name: last ? "Finish" : "Next prompt", exact: true }), last ? "Finish" : `Next prompt ${i + 1}`, { after: 800 });
    }
    const save = btn("Save note");
    await page.waitForFunction(() => [...document.querySelectorAll("button")].some((b) => b.textContent.trim() === "Save note" && !b.disabled), null, { timeout: 90000 });
    t.mark("answers");
    await t.sleep(1500);
    await t.still("a13-answers", { fullPage: true });
    await this.A13save(save);
  },
  async A13save(save) {
    t.mark("answers-text", { text: (await page.locator("body").innerText()).slice(0, 1500) });
    const level = page.getByLabel("Where are they now, roughly?");
    const v = await level.inputValue();
    if (/b one/i.test(v)) {
      await t.smoothScrollTo(level, "level answer", { block: "center" });
      await t.click(level, "field:level", { after: 300 });
      const i = v.toLowerCase().indexOf("b one");
      await level.evaluate((el, [a, b]) => el.setSelectionRange(a, b), [i, i + 5]);
      t.mark("type:level fix", { rect: await t.rect(level), text: "B1" });
      await level.pressSequentially("B1", { delay: 120 });
      await t.sleep(900);
    }
    await t.smoothScrollTo(save, "Save note", { block: "center" });
    await t.click(save, "Save note", { after: 500 });
    await page.waitForURL(/review/, { timeout: 120000 });
    t.mark("review-page", { url: page.url() });
    // summary and games are written now; wait until both are there
    await page.waitForFunction(() => /What matters/i.test(document.body.innerText) && /Practice games/i.test(document.body.innerText) && !/Writing|Building|Making the games/.test(document.body.innerText), null, { timeout: 300000 }).catch(() => {});
    await page.waitForLoadState("networkidle");
    t.mark("written");
    await t.sleep(2500);
    await t.still("a13-review", { fullPage: true });
    await t.sleep(1500);
  },

  // A13, third part: the practice games for the note
  async A13c() {
    await go(`/lesson/${process.env.LESSON}/review`, "review-page");
    const hw = page.getByRole("heading", { name: "Homework" });
    await t.smoothScrollTo(hw, "Homework", { block: "start", offset: 100 });
    await t.sleep(1500);
    const build = page.getByRole("button", { name: /Build games/ });
    await t.click(build, "Build games", { after: 300 });
    await page.waitForFunction(() => /\d+ rounds/.test(document.body.innerText) && !/Building|Making the games/.test(document.body.innerText), null, { timeout: 300000 });
    t.mark("build-done");
    await t.sleep(800);
    await t.markRect("games", page.getByText(/Practice games/i).first().locator(".."));
    t.mark("games-text", { text: (await page.getByText(/Practice games/i).first().locator("..").innerText()).slice(0, 500) });
    await t.sleep(3500);
    await t.still("a13-games");
  },

  // ------------------------------------------------------------ A2 wrong student (Leo's note -> Mia)
  async A2() {
    await go(`/lesson/${process.env.LESSON}/review`, "review-page");
    await t.sleep(1500);
    await t.markRect("for-line", page.getByText(/This note is for/).locator(".."));
    await t.sleep(1200);
    await t.click(btn("Wrong student?"), "Wrong student?", { after: 900 });
    const dlg = page.getByRole("dialog");
    await t.markRect("dialog", dlg);
    await t.sleep(1200);
    const sel = dlg.locator("select");
    await t.click(sel, "It was really with", { after: 300 });
    await sel.selectOption({ label: "Mia" });
    t.mark("chose-mia", { rect: await t.rect(sel) });
    await t.sleep(600);
    await t.markRect("dialog-full", dlg);
    t.mark("dialog-text", { text: (await dlg.innerText()).slice(0, 800) });
    await t.sleep(3500);
    await t.click(dlg.getByRole("button", { name: /^Move/ }), "Move", { after: 300 });
    await page.getByText(/This note is for/).filter({ hasText: "Mia" }).waitFor({ timeout: 60000 });
    t.mark("moved");
    await t.markRect("for-line-after", page.getByText(/This note is for/).locator(".."));
    await page.waitForFunction(() => /What matters/i.test(document.body.innerText) && !/Writing/.test(document.body.innerText), null, { timeout: 300000 }).catch(() => {});
    await page.waitForLoadState("networkidle");
    t.mark("rewritten");
    await t.sleep(3000);
    await t.still("a2-moved", { fullPage: true });
  },

  // ------------------------------------------------------------ A15 an interrupted recording (Alex)
  async A15() {
    await go("/lesson/new", "new-lesson-page");
    const student = page.locator("select").first();
    await student.selectOption({ label: "Alex" });
    await page.getByPlaceholder("Fractions - Tuesday").fill("Weekend story");
    await page.getByRole("button", { name: "Set up the mic" }).click();
    await page.waitForURL((u) => /\/lesson\/[^/]+$/.test(u.pathname) && !u.pathname.endsWith("/new"), { timeout: 30000 });
    const lessonId = page.url().split("/").pop();
    t.mark("recorder-page", { lessonId });
    await t.sleep(1500);
    await say(t, "check", 800);
    const start = page.getByRole("button", { name: "Start lesson" });
    await page.waitForFunction(() => [...document.querySelectorAll("button")].some((b) => b.textContent.trim() === "Start lesson" && !b.disabled), null, { timeout: 15000 });
    await t.click(start, "Start lesson", { after: 1200 });
    await say(t, "L1", 1200);
    await say(t, "L2", 1200);
    await t.sleep(11000); // the transcript is saved every ten seconds
    await t.markRect("transcript", page.getByText("Live transcript", { exact: true }).locator(".."));
    await t.still("a15-before");
    // the phone goes off: the page is gone, then the tutor opens the lesson again
    t.mark("interrupt");
    await page.goto("about:blank");
    await t.sleep(1500);
    await this.A15reopen(lessonId);
  },
  async A15b() {
    await this.A15reopen(process.env.LESSON);
  },
  async A15reopen(lessonId) {
    await page.goto(`${LIVE}/lesson/${lessonId}`, { waitUntil: "networkidle" });
    t.mark("reopened");
    await t.sleep(1500);
    const card = page.getByText("This lesson was interrupted", { exact: true }).locator("..");
    await card.waitFor({ timeout: 20000 });
    await t.smoothScrollTo(card, "interrupted card", { block: "center" });
    await t.markRect("interrupted-card", card);
    t.mark("card-text", { text: await card.innerText() });
    await t.sleep(3000);
    const cont = card.getByRole("button", { name: "Continue recording" });
    const r = await t.rect(cont);
    await page.mouse.move((r.x + r.w / 2) * 2, (r.y + r.h / 2) * 2, { steps: 25 });
    t.mark("hover:Continue recording", { rect: r, x: r.x + r.w / 2, y: r.y + r.h / 2 });
    await t.sleep(1800);
    await t.click(card.getByRole("button", { name: "End it and record the debrief" }), "End it and record the debrief", { after: 500 });
    await page.waitForURL(/debrief/, { timeout: 60000 });
    await page.waitForLoadState("networkidle");
    t.mark("debrief-page", { lessonId });
    await t.sleep(3000);
    await t.still("a15-debrief");
  },

  // ------------------------------------------------------------ A6 pronunciation checks (Sam, on his own link)
  async A6() {
    // off camera: checks off again, so the first-time card shows
    await go(`/s/${KEYS.sam}/quest/${LESSONS.samFirst}`, "prep");
    await btn("Start").click(); await t.sleep(2500);
    if (await btn("Stop checking my voice").isVisible()) { await btn("Stop checking my voice").click(); await t.sleep(2000); }
    await go(`/s/${KEYS.sam}/quest/${LESSONS.samFirst}`, "start-card");
    await t.sleep(2000);
    await t.click(btn("Start"), "Start", { after: 1500 });
    const card = page.getByText("Check my pronunciation?", { exact: true }).locator("..");
    await card.waitFor({ timeout: 15000 });
    await t.markRect("consent-card", card);
    await t.markRect("line", page.getByText("Thank you for your order.", { exact: true }));
    await t.sleep(4500);
    await t.click(btn("Yes, check my pronunciation"), "Yes, check my pronunciation", { after: 1500 });
    await btn("Record").waitFor({ timeout: 15000 });
    await t.markRect("record-row", btn("Record").locator(".."));
    await t.markRect("stop-checking", btn("Stop checking my voice"));
    await t.sleep(1500);
    await t.click(btn("Record"), "Record", { after: 500 });
    await say(t, "P1", 700);
    await t.click(page.getByRole("button", { name: /^Stop ·/ }), "Stop", { after: 300 });
    await page.getByText("Pronunciation", { exact: true }).waitFor({ timeout: 60000 });
    t.mark("scored");
    await t.sleep(600);
    const result = page.getByText("Pronunciation", { exact: true }).locator("xpath=ancestor::div[contains(@class,'card') or contains(@class,'rounded')][1]");
    await t.markRect("result", result);
    t.mark("result-text", { text: (await page.locator("body").innerText()).slice(0, 800) });
    await t.sleep(5000);
    await t.still("a6-score", { fullPage: true });
  },

  // ------------------------------------------------------------ A1 group lesson (Alex + Mia)
  async A1() {
    await go("/", "home");
    await t.sleep(1200);
    await t.click(page.getByRole("link", { name: "New lesson" }).first(), "New lesson", { after: 1500 });
    t.mark("new-lesson-page");
    const group = page.locator("label.choice", { hasText: "Group lesson" });
    await t.click(group, "Group lesson", { after: 900 });
    const who = page.locator("fieldset", { hasText: "Who else is in the lesson?" });
    await who.waitFor({ timeout: 10000 });
    await t.markRect("who-else", who);
    await t.sleep(800);
    await t.click(who.locator("label", { hasText: "Mia" }), "Mia", { after: 900 });
    await t.markRect("consent-line", page.getByText(/consent on file for all/));
    await t.sleep(800);
    const title = page.getByPlaceholder("Fractions - Tuesday");
    if (await title.isVisible()) await t.type(title, "Animals and yesterday", "Lesson");
    await t.click(page.getByRole("button", { name: "Set up the mic" }), "Set up the mic", { after: 500 });
    await page.waitForURL((u) => /\/lesson\/[^/]+$/.test(u.pathname) && !u.pathname.endsWith("/new"), { timeout: 30000 });
    const lessonId = page.url().split("/").pop();
    t.mark("recorder-page", { lessonId });
    await t.sleep(1500);
    await say(t, "check", 800);
    await page.waitForFunction(() => [...document.querySelectorAll("button")].some((b) => b.textContent.trim() === "Start lesson" && !b.disabled), null, { timeout: 15000 });
    await t.click(page.getByRole("button", { name: "Start lesson" }), "Start lesson", { after: 1200 });
    for (const l of ["G1", "G2", "G3", "G4", "G5", "G6", "G7"]) await say(t, l, 1300);
    await t.sleep(5000);
    await t.markRect("transcript", page.getByText("Live transcript", { exact: true }).locator(".."));
    await t.still("a1-transcript", { fullPage: true });
    await t.click(page.getByRole("button", { name: "Finish & review" }), "Finish & review", { after: 900 });
    await t.click(page.getByRole("dialog").getByRole("button", { name: "Finish & review" }), "confirm Finish & review", { after: 500 });
    await page.waitForURL(/debrief/, { timeout: 60000 });
    t.mark("debrief-page");
    await t.sleep(2000);
    await t.still("a1-debrief-ready", { fullPage: true });
    await t.click(page.getByRole("button", { name: "Start debrief" }), "Start debrief", { after: 1200 });
    const answers = ["GA1", "GA2", "GA3", "GM1", "GM2", "GM3"];
    for (let i = 0; i < answers.length; i++) {
      t.mark(`prompt:${i + 1}`);
      await say(t, answers[i], 1400);
      const next = page.getByRole("button", { name: /^(Next prompt|Next: Mia|Next: Alex|Finish)$/ });
      const label = (await next.first().innerText()).trim();
      await t.click(next.first(), label + (label === "Next prompt" ? ` ${i + 1}` : ""), { after: 800 });
    }
    const save = page.getByRole("button", { name: "Save debrief" });
    await page.waitForFunction(() => [...document.querySelectorAll("button")].some((b) => b.textContent.trim() === "Save debrief" && !b.disabled), null, { timeout: 90000 });
    t.mark("answers");
    await t.sleep(1500);
    await t.still("a1-answers", { fullPage: true });
    t.mark("answers-text", { text: (await page.locator("body").innerText()).slice(0, 2000) });
    await t.smoothScrollTo(save, "Save debrief", { block: "center" });
    await t.click(save, "Save debrief", { after: 500 });
    await page.waitForURL(/group|review/, { timeout: 60000 });
    await page.waitForLoadState("networkidle");
    t.mark("split-page", { url: page.url() });
    await this.A1split();
  },
  async A1b() {
    await go(`/lesson/${process.env.LESSON}/group`, "split-page");
    await this.A1split();
  },
  async A1split() {
    await page.waitForFunction(() => !/Reading who said what/.test(document.body.innerText), null, { timeout: 120000 }).catch(() => {});
    await t.sleep(1500);
    const head = page.getByRole("heading", { name: "Who said what" });
    await head.waitFor({ timeout: 20000 });
    await t.markRect("split", head.locator("xpath=ancestor::*[self::section or self::main or self::div][2]"));
    t.mark("split-text", { text: (await page.locator("body").innerText()).slice(0, 2000) });
    await t.still("a1-split", { fullPage: true });
    await t.sleep(3500);
    const make = page.getByRole("button", { name: "Make each child's lesson" });
    await t.smoothScrollTo(make, "Make each child's lesson", { block: "center" });
    await t.sleep(1000);
    await t.click(make, "Make each child's lesson", { after: 500 });
    await page.waitForFunction(() => !/Making them/.test(document.body.innerText), null, { timeout: 300000 });
    await page.waitForLoadState("networkidle");
    t.mark("made", { url: page.url() });
    await t.sleep(3000);
    t.mark("made-text", { text: (await page.locator("body").innerText()).slice(0, 1500) });
    await t.still("a1-made", { fullPage: true });
    await t.sleep(1500);
  },

  // ------------------------------------------------------------ A11 notices: email (address hidden in the edit)
  async A11() {
    const addr = process.env.NOTICE_EMAIL;
    if (!addr) throw new Error("NOTICE_EMAIL not set");
    await go("/account", "account-page");
    const card = page.locator("section", { hasText: "Send notices to" }).first();
    await t.smoothScrollTo(card, "Email", { block: "center" });
    await t.markRect("email-card", card);
    await t.sleep(1500);
    const field = card.locator('input[type="email"]');
    await t.click(field, "field:email", { after: 200 });
    t.mark("type:email", { rect: await t.rect(field) });
    await field.pressSequentially(addr, { delay: 45 });
    await t.sleep(600);
    await t.click(card.getByRole("button", { name: "Send a confirmation link" }), "Send a confirmation link", { after: 300 });
    await page.getByText(/Waiting for you to confirm/).waitFor({ timeout: 30000 });
    t.mark("waiting");
    await t.sleep(800);
    const sec = page.locator("section", { hasText: /Waiting for you to confirm/ }).first();
    await t.markRect("email-card-after", sec);
    await t.markRect("status-line", page.getByText(/Waiting for you to confirm/));
    const note = sec.locator("p.note");
    if (await note.count()) { await t.markRect("note", note.first()); t.mark("note-text", { text: (await note.first().innerText()).replace(addr, "<addr>") }); }
    await t.sleep(3500);
    await t.still("a11-waiting");
  },
  async A11b() {
    const addr = process.env.NOTICE_EMAIL;
    await go("/account", "account-page");
    const sec = page.locator("section", { hasText: /Sending to/ }).first();
    await sec.waitFor({ timeout: 10000 });
    await t.smoothScrollTo(sec, "Email", { block: "center" });
    await t.markRect("email-card", sec);
    await t.markRect("status-line", page.getByText(/Sending to/));
    await t.markRect("tag-on", sec.getByText("On", { exact: true }));
    await t.sleep(2200);
    await t.click(sec.getByRole("button", { name: "Send a test email" }), "Send a test email", { after: 300 });
    await sec.locator("p.note").first().waitFor({ timeout: 30000 });
    t.mark("test-sent");
    await t.markRect("note", sec.locator("p.note").first());
    t.mark("note-text", { text: (await sec.locator("p.note").first().innerText()).replace(addr ?? "", "<addr>") });
    await t.sleep(2500);
    for (const l of ["Switch off", "Change address"]) {
      const b = sec.getByRole("button", { name: l });
      const r = await t.rect(b);
      if (!r) continue;
      await page.mouse.move((r.x + r.w / 2) * 2, (r.y + r.h / 2) * 2, { steps: 25 });
      t.mark(`hover:${l}`, { rect: r, x: r.x + r.w / 2, y: r.y + r.h / 2 });
      await t.sleep(1000);
    }
    const tg = page.locator("section", { hasText: "Connect Telegram" }).first();
    await t.smoothScrollTo(tg, "Telegram", { block: "center" });
    await t.markRect("telegram-card", tg);
    const cb = tg.getByRole("button", { name: "Connect Telegram" }).or(tg.getByRole("link", { name: "Connect Telegram" })).first();
    const r = await t.rect(cb);
    await page.mouse.move((r.x + r.w / 2) * 2, (r.y + r.h / 2) * 2, { steps: 25 });
    t.mark("hover:Connect Telegram", { rect: r, x: r.x + r.w / 2, y: r.y + r.h / 2 });
    await t.sleep(3500);
    await t.still("a11-on");
  },

  // ------------------------------------------------------------ A12 archive and restore
  async A12() {
    await go(`/student/${IDS.leo}`, "leo-page");
    await t.sleep(1200);
    const arch = btn("Archive student");
    await t.smoothScrollTo(arch, "Archive student", { block: "center" });
    await t.click(arch, "Archive student", { after: 900 });
    await t.markRect("dialog", page.getByRole("dialog").or(page.getByText("Archive Leo?").locator("..")).first());
    await t.sleep(2500);
    await t.click(btn("Archive"), "confirm Archive", { after: 300 });
    await page.waitForURL(LIVE + "/", { timeout: 15000 });
    await page.waitForLoadState("networkidle");
    t.mark("home");
    const sum = page.getByText(/Archived · \d/);
    await t.smoothScrollTo(sum, "Archived", { block: "center" });
    await t.sleep(800);
    await t.click(sum, "Archived", { after: 1200 });
    const row = page.locator("details").getByRole("link", { name: /Leo/ });
    await t.markRect("archived-list", page.locator("details"));
    await t.click(row, "Leo", { after: 400 });
    await page.waitForLoadState("networkidle");
    t.mark("leo-archived");
    await t.sleep(600);
    const restore = btn("Restore");
    await t.smoothScrollTo(restore, "Restore", { block: "center" });
    await t.markRect("archived-note", restore.locator(".."));
    await t.sleep(2500);
    await t.click(restore, "Restore", { after: 2500 });
    await page.waitForLoadState("networkidle");
    t.mark("restored");
    await t.smoothScrollTo(page.locator("h1"), "top", { block: "start", offset: 120 });
    await t.sleep(1500);
    await t.still("a12-restored");
  },
};

try {
  if (!takes[ch]) throw new Error(`No take for ${ch}`);
  await takes[ch]();
} catch (e) {
  console.error("TAKE FAILED:", e.message);
  await t.page.screenshot({ path: t.dir + "/stills/failure.png", fullPage: true }).catch(() => {});
}
await t.finish({ chapter: ch, site: LIVE });
export { say };
