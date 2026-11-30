// Records one take of the real app.
//
// Two recordings per take, both untouched originals:
//   1. Playwright's own video (VP8 .webm, low bitrate) - a backup.
//   2. A CDP screencast at device scale 2 (JPEG q95 frames, wall-clock
//      timestamps), assembled into an H.264 CRF 12 master with its real timing.
// Plus events.json: every mark, click target and element rect, timed against
// the master, so the edit can place cursors, crops and highlights precisely
// without drawing anything into the footage.
import { chromium } from "playwright";
import { mkdirSync, writeFileSync, renameSync, existsSync } from "node:fs";
import { execFileSync } from "node:child_process";
import path from "node:path";

export const VIEWPORT = { width: 1600, height: 900 };
export const SCALE = 2;
// Headless screencasts come at CSS-px size whatever the device scale, so a
// 2x picture needs a 2x window: 3200x1800 with the page zoomed 2x lays out
// exactly as 1600x900 does, and every frame is a real 3200x1800 one. All
// rects and points written to events.json are in the 1600x900 space.
const Z = SCALE;
const ROOT = new URL("../raw/", import.meta.url).pathname;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Frames + concat list -> H.264 master, with Remotion's bundled ffmpeg. */
export function encode(dir) {
  execFileSync("npx", [
    "remotion", "ffmpeg", "-y", "-loglevel", "error", "-f", "concat", "-safe", "0", "-i", "frames.ffconcat",
    "-vf", `scale=${VIEWPORT.width * SCALE}:${VIEWPORT.height * SCALE}:flags=lanczos,format=yuv420p`, "-fps_mode", "cfr", "-r", "30",
    "-c:v", "libx264", "-preset", "slow", "-crf", "12", "-movflags", "+faststart", "master.mp4",
  ], { cwd: dir, stdio: "inherit" });
}

export async function take(name, { cookies = [], args = [], permissions = [], origin, setup } = {}) {
  const dir = path.join(ROOT, name);
  if (existsSync(path.join(dir, "master.mp4"))) {
    throw new Error(`${dir} already has a master - originals are never overwritten. Use a new take name.`);
  }
  mkdirSync(path.join(dir, "frames"), { recursive: true });
  mkdirSync(path.join(dir, "stills"), { recursive: true });

  const browser = await chromium.launch({ headless: true, args });
  const context = await browser.newContext({
    viewport: { width: VIEWPORT.width * Z, height: VIEWPORT.height * Z },
    deviceScaleFactor: 1,
    locale: "en-US",
    colorScheme: "light",
    recordVideo: { dir: path.join(dir, "pw-video"), size: VIEWPORT },
  });
  if (cookies.length) await context.addCookies(cookies);
  if (permissions.length) await context.grantPermissions(permissions, origin ? { origin } : undefined);
  if (setup) await setup(context);
  // The Next.js dev-mode badge is tooling, not product UI: keep it out of frame.
  await context.addInitScript(() => {
    // Keep the 2x zoom through hydration and client-side navigation: the app
    // re-renders <html> and <head>, so the rule is put back whenever it goes.
    const css = "nextjs-portal{display:none!important} html{zoom:2!important}";
    const ensure = () => {
      const root = document.documentElement;
      if (!root) return;
      if (root.style.zoom !== "2") root.style.zoom = "2";
      if (!document.getElementById("__film_zoom")) {
        const st = document.createElement("style");
        st.id = "__film_zoom";
        st.textContent = css;
        (document.head || root).appendChild(st);
      }
    };
    ensure();
    new MutationObserver(ensure).observe(document, { subtree: true, childList: true, attributes: true, attributeFilter: ["style"] });
    document.addEventListener("DOMContentLoaded", ensure);
  });

  const frames = [];
  const events = [];
  const recorders = new Map();
  let t0 = null;
  const now = () => Date.now() / 1000;
  const rel = (abs) => (t0 === null ? 0 : +(abs - t0).toFixed(3));

  async function attach(page, label) {
    const cdp = await context.newCDPSession(page);
    cdp.on("Page.screencastFrame", ({ data, metadata, sessionId }) => {
      const ts = metadata.timestamp;
      if (t0 === null) t0 = ts;
      const file = `frames/${String(frames.length).padStart(6, "0")}.jpg`;
      writeFileSync(path.join(dir, file), Buffer.from(data, "base64"));
      frames.push({ file, ts, page: label });
      cdp.send("Page.screencastFrameAck", { sessionId }).catch(() => {});
    });
    await cdp.send("Page.startScreencast", {
      format: "jpeg",
      quality: 95,
      maxWidth: VIEWPORT.width * SCALE,
      maxHeight: VIEWPORT.height * SCALE,
      everyNthFrame: 1,
    });
    recorders.set(page, cdp);
  }

  const page = await context.newPage();
  await attach(page, "main");

  const api = {
    page,
    context,
    sleep,
    dir,
    /** Switch the screencast to another page (e.g. a tab opened by a link). */
    async follow(other, label) {
      for (const [p, cdp] of recorders) await cdp.send("Page.stopScreencast").catch(() => {});
      recorders.clear();
      await attach(other, label);
      api.page = other;
      api.mark(`follow:${label}`);
    },
    mark(label, extra = {}) {
      const e = { t: rel(now()), label, scrollY: null, ...extra };
      events.push(e);
      console.log(`  [${e.t.toFixed(2)}s] ${label}`);
      return e;
    },
    /** Rect of an element in viewport CSS px at this moment. */
    async rect(locator) {
      const b = await locator.boundingBox({ timeout: 4000 }).catch(() => null);
      return b && { x: +(b.x / Z).toFixed(1), y: +(b.y / Z).toFixed(1), w: +(b.width / Z).toFixed(1), h: +(b.height / Z).toFixed(1) };
    },
    async markRect(label, locator, extra = {}) {
      return api.mark(label, { rect: await api.rect(locator), ...extra });
    },
    /** A real, slow pointer move onto the element, a hold, then a click. */
    async click(locator, label, { hold = 700, after = 1500 } = {}) {
      await locator.scrollIntoViewIfNeeded();
      const r = await api.rect(locator);
      const x = r.x + r.w / 2, y = r.y + r.h / 2;
      await api.page.mouse.move(x * Z, y * Z, { steps: 30 });
      api.mark(`hover:${label}`, { rect: r, x, y });
      await sleep(hold);
      api.mark(`click:${label}`, { rect: r, x, y });
      await api.page.mouse.click(x * Z, y * Z);
      await sleep(after);
    },
    /** Types like a person, so the field fills on camera. */
    async type(locator, text, label, { delay = 55 } = {}) {
      await api.click(locator, `field:${label}`, { after: 300 });
      api.mark(`type:${label}`, { rect: await api.rect(locator), text });
      await locator.pressSequentially(text, { delay });
      await sleep(600);
    },
    async still(name, { fullPage = false } = {}) {
      const file = `stills/${name}.png`;
      await api.page.screenshot({ path: path.join(dir, file), fullPage });
      api.mark(`still:${name}`, { file, fullPage });
    },
    async smoothScrollTo(locator, label, { block = "start", offset = 24, ms = 1600 } = {}) {
      const target = await locator.evaluate(
        (el, [block, offset]) => {
          const r = el.getBoundingClientRect();
          const y = block === "center" ? r.top + window.scrollY - (window.innerHeight - r.height) / 2 : r.top + window.scrollY - offset;
          return Math.max(0, Math.min(y, document.documentElement.scrollHeight - window.innerHeight));
        },
        [block, offset * Z],
      );
      api.mark(`scroll:${label}`, { to: target });
      await api.page.evaluate(
        ([to, ms]) =>
          new Promise((done) => {
            const from = window.scrollY, start = performance.now();
            const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
            const step = (now) => {
              const t = Math.min(1, (now - start) / ms);
              window.scrollTo(0, from + (to - from) * ease(t));
              t < 1 ? requestAnimationFrame(step) : done();
            };
            requestAnimationFrame(step);
          }),
        [target, ms],
      );
      await sleep(400);
    },
    async finish(meta = {}) {
      const end = now();
      api.mark("end");
      for (const [, cdp] of recorders) await cdp.send("Page.stopScreencast").catch(() => {});
      await context.close();
      await browser.close();
      // Playwright's video gets a stable name.
      const vids = path.join(dir, "pw-video");
      try {
        const { readdirSync } = await import("node:fs");
        const f = readdirSync(vids).find((n) => n.endsWith(".webm"));
        if (f) renameSync(path.join(vids, f), path.join(vids, "playwright-backup.webm"));
      } catch {}
      // Concat list with each frame held until the next one: real timing.
      const lines = ["ffconcat version 1.0"];
      frames.forEach((f, i) => {
        const next = i + 1 < frames.length ? frames[i + 1].ts : end;
        lines.push(`file '${f.file}'`, `duration ${Math.max(0.001, next - f.ts).toFixed(4)}`);
      });
      lines.push(`file '${frames.at(-1).file}'`);
      writeFileSync(path.join(dir, "frames.ffconcat"), lines.join("\n"));
      const duration = +(end - t0).toFixed(3);
      writeFileSync(path.join(dir, "events.json"), JSON.stringify({
        take: name, recordedAt: new Date().toISOString(), viewport: VIEWPORT, scale: SCALE,
        master: { file: "master.mp4", width: VIEWPORT.width * SCALE, height: VIEWPORT.height * SCALE, fps: 30, duration },
        frames: frames.length, ...meta, events,
      }, null, 2));
      encode(dir);
      console.log(`  master.mp4 ${duration}s, ${frames.length} frames -> ${dir}`);
    },
  };
  // Clean footage before anything happens.
  return api;
}
