/**
 * Browser pass: opens the deployed app in a real Chromium, signs in as one
 * tutor, and walks the gated surfaces so a UI change is checked by a browser
 * and not only by `next build`.
 *
 * This is a tool for a human run, not a CI job: it needs a real account and
 * it is pointed at a real server. Nothing here is committed with a password.
 *
 *   npm run browser:install                     # once: chromium
 *   BROWSER_TUTOR_EMAIL=... BROWSER_TUTOR_PASSWORD=... npm run browser:pass
 *   BROWSER_SESSION_COOKIE=<tutor_session> npm run browser:pass
 *
 * Optional:
 *   BROWSER_BASE    default https://aloudli.com
 *   BROWSER_PATHS   extra paths, comma-separated (e.g. /student/<id>,/lesson/<id>)
 *   BROWSER_OUT     where screenshots and report.json go (default /tmp/browser-pass-<stamp>)
 *   BROWSER_HEADED  1 to watch it run
 *
 * The pass records, per page: HTTP status, whether the page is gated off for
 * this account (404/403 on an optional page), a missing expected heading, page
 * errors, console errors, and a full-page screenshot. It exits non-zero when a
 * required page fails, so it can gate a manual release decision.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { chromium } from "playwright";

const BASE = (process.env.BROWSER_BASE ?? "https://aloudli.com").replace(/\/+$/, "");
const EMAIL = process.env.BROWSER_TUTOR_EMAIL;
const PASSWORD = process.env.BROWSER_TUTOR_PASSWORD;
const COOKIE = process.env.BROWSER_SESSION_COOKIE;
const HEADED = process.env.BROWSER_HEADED === "1";
const OUT = process.env.BROWSER_OUT ?? join("/tmp", `browser-pass-${new Date().toISOString().replace(/[:.]/g, "-")}`);

/** The surfaces the pilot flags can open. Optional pages are recorded as gated, not failed. */
const PAGES = [
  { path: "/", expect: "Students" },
  { path: "/plans", optional: true, expect: "Plans" },
  { path: "/groups", optional: true },
  { path: "/library", optional: true },
  { path: "/resources", optional: true },
  { path: "/copilot", optional: true },
  { path: "/account", optional: true },
  ...(process.env.BROWSER_PATHS ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean)
    .map((path) => ({ path })),
];

const slug = (p) => (p === "/" ? "home" : p.replace(/^\//, "").replace(/[^a-z0-9]+/gi, "-"));

async function signIn(context, page) {
  if (COOKIE) {
    await context.addCookies([{ name: "tutor_session", value: COOKIE, url: BASE }]);
    return "cookie";
  }
  if (!EMAIL || !PASSWORD) {
    throw new Error(
      "Set BROWSER_SESSION_COOKIE, or BROWSER_TUTOR_EMAIL and BROWSER_TUTOR_PASSWORD. Nothing is guessed.",
    );
  }
  await page.goto(`${BASE}/login`, { waitUntil: "domcontentloaded" });
  await page.fill('input[autocomplete="username"]', EMAIL);
  await page.fill('input[autocomplete="current-password"]', PASSWORD);
  await Promise.all([
    page.waitForLoadState("networkidle").catch(() => {}),
    page.click('button[type="submit"]'),
  ]);
  await page.waitForTimeout(1000);
  if (new URL(page.url()).pathname.startsWith("/login")) {
    throw new Error("Sign-in failed: still on /login. Check the account and password.");
  }
  return "password";
}

async function visit(page, entry) {
  const errors = [];
  const consoleErrors = [];
  const onPageError = (e) => errors.push(e instanceof Error ? e.message : String(e));
  const onConsole = (m) => {
    if (m.type() === "error") consoleErrors.push(m.text());
  };
  page.on("pageerror", onPageError);
  page.on("console", onConsole);

  let status = null;
  let text = "";
  let signedOut = false;
  try {
    const res = await page.goto(`${BASE}${entry.path}`, { waitUntil: "domcontentloaded" });
    status = res ? res.status() : null;
    await page.waitForTimeout(500);
    signedOut = new URL(page.url()).pathname.startsWith("/login");
    text = await page.locator("body").innerText().catch(() => "");
  } catch (e) {
    errors.push(e instanceof Error ? e.message : String(e));
  }

  page.off("pageerror", onPageError);
  page.off("console", onConsole);

  const gated = Boolean(entry.optional) && (status === 404 || status === 403);
  const missing = Boolean(entry.expect) && !gated && !text.includes(entry.expect);
  const failed = signedOut || (!gated && (status === null || status >= 500 || missing));
  const screenshot = join(OUT, `${slug(entry.path)}.png`);
  await page.screenshot({ path: screenshot, fullPage: true }).catch(() => {});

  return { path: entry.path, status, gated, missing, signedOut, failed, errors, consoleErrors, screenshot };
}

async function main() {
  mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch({ headless: !HEADED });
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await context.newPage();
  const started = Date.now();

  let auth;
  try {
    auth = await signIn(context, page);
    if (auth === "cookie") {
      await page.goto(`${BASE}/`, { waitUntil: "domcontentloaded" });
      if (new URL(page.url()).pathname.startsWith("/login")) {
        throw new Error("The session cookie is not accepted: / redirected to /login. It may have expired or been revoked.");
      }
    }
  } catch (e) {
    await browser.close();
    console.error(`[browser] ${e.message}`);
    process.exit(2);
  }

  const results = [];
  for (const entry of PAGES) {
    const row = await visit(page, entry);
    results.push(row);
    const note = row.signedOut ? "SIGNED OUT" : row.gated ? "gated off" : row.failed ? "FAIL" : "ok";
    const extra = row.missing ? " (expected text missing)" : "";
    console.log(`[browser] ${String(row.status ?? "—").padEnd(3)} ${entry.path} ${note}${extra}`);
  }

  const report = {
    base: BASE,
    auth,
    at: new Date().toISOString(),
    ms: Date.now() - started,
    results,
    failed: results.filter((r) => r.failed).length,
  };
  writeFileSync(join(OUT, "report.json"), `${JSON.stringify(report, null, 2)}\n`);

  console.log(`\n[browser] ${results.length - report.failed}/${results.length} ok, screenshots: ${OUT}`);
  await browser.close();
  process.exit(report.failed ? 1 : 0);
}

main().catch((e) => {
  console.error(`[browser] ${e instanceof Error ? e.message : e}`);
  process.exit(2);
});
