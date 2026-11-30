// Take: add Alex through the real form. Values from the script, section 4.
import { take } from "./recorder.mjs";
import { tutorSession } from "./session.mjs";
const tutor = await tutorSession();
if ((await tutor("/api/students")).body.some((s) => s.name === "Alex")) { console.log("Alex exists already"); process.exit(0); }
const t = await take("setup-create-alex", { cookies: tutor.cookies() });
const p = t.page;
await p.goto("http://localhost:3000/student/new", { waitUntil: "networkidle" });
t.mark("page-ready"); await t.sleep(2500); await t.still("01-empty-form", { fullPage: true });
const field = (label) => p.locator("label", { has: p.locator(".label", { hasText: new RegExp(`^${label}`) }) }).locator("input,textarea,select").first();
await t.type(field("Name"), "Alex", "name");
await t.type(field("Age"), "9", "age");
await t.click(field("English level"), "level", { after: 200 }); await field("English level").selectOption({ label: "Elementary (A2)" }); t.mark("set:level"); await t.sleep(800);
await t.click(field("Goal"), "goal", { after: 200 }); await field("Goal").selectOption({ label: "School English" }); t.mark("set:goal"); await t.sleep(800);
await t.type(field("About them"), "Loves the Avengers and superheroes. Likes drawing.", "about", { delay: 45 });
await t.markRect("rect:about", field("About them"));
await t.type(field("Who agreed to recording"), "Maria Lopez (mother)", "consent");
await t.sleep(1500); await t.still("02-filled-form", { fullPage: true });
await t.click(p.getByRole("button", { name: /add/i }).last(), "add-student", { after: 500 });
await p.waitForURL(/\/student\/[^/]+$/, { timeout: 120000 }); t.mark("student-page");
await p.waitForLoadState("networkidle"); await t.sleep(3000);
await t.still("03-student-page", { fullPage: true });
const look = p.getByText(/made for them/i).first();
if (await look.count()) await t.markRect("rect:look-line", look);
await t.sleep(3000);
await t.finish({ studentUrl: p.url() });
console.log("student url", p.url());
