// The live site and the script's demo tutor (test1@gmail.com). The password
// comes from ../.env (DEMO_PASSWORD) and is never printed.
import { readFileSync } from "node:fs";
export const LIVE = "https://aloudli.com";
process.env.ALOUDLI_BASE ??= LIVE;
const { actor } = await import("./lib.mjs");
const root = new URL("../", import.meta.url).pathname;
export const env = () => Object.fromEntries(
  readFileSync(root + ".env", "utf8").split("\n")
    .map((l) => l.match(/^([A-Z_]+)=(.*)$/)).filter(Boolean)
    .map((m) => [m[1], m[2].replace(/^["']|["']$/g, "").trim()]),
);
export const DEMO = { email: "test1@gmail.com" };
export async function demoSession() {
  const a = actor();
  const r = await a("/api/auth", { method: "POST", json: { email: DEMO.email, password: env().DEMO_PASSWORD } });
  if (r.status !== 200) throw new Error(`demo login ${r.status}`);
  return a;
}
