// Take: Alex's student page - the source of the Scene 2 -> Scene 7 callback.
import { take } from "./recorder.mjs";
import { tutorSession } from "./session.mjs";
const ALEX = "9864e7c0-1bdd-4bf6-977a-45d92d2eec6e";
const tutor = await tutorSession();
const t = await take("callback-source-alex-profile", { cookies: tutor.cookies() });
const p = t.page;
await p.goto(`http://localhost:3000/student/${ALEX}`, { waitUntil: "networkidle" });
t.mark("page-ready"); await t.sleep(3000);
await t.still("01-top"); await t.still("02-full", { fullPage: true });
const about = p.locator("textarea").filter({ hasText: /Avengers/ }).first();
const targets = [
  ["about", about],
  ["look", p.getByText(/Superhero city \(made for them\)/).filter({ visible: true }).last()],
  ["tasks", p.getByText(/Pick the right word, Build the sentence/).filter({ visible: true }).last()],
  ["theme-chip", p.locator("select").filter({ hasText: /Superhero city \(theirs\)/ }).first()],
];
for (const [label, el] of targets) {
  if (await el.count()) await t.markRect(`rect:${label}`, el, { text: (await el.inputValue().catch(() => null)) ?? (await el.innerText()) });
  else t.mark(`missing:${label}`);
}
if (await about.count()) { await t.smoothScrollTo(about, "about", { block: "center" }); await t.sleep(3000); await t.markRect("rect:about-centered", about); await t.markRect("rect:look-centered", targets[1][1]); await t.markRect("rect:tasks-centered", targets[2][1]); await t.still("03-about-centered"); }
await t.sleep(3000);
await t.finish();
