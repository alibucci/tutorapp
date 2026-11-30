// Shared HTTP helper with a cookie jar, for talking to the local Aloudli API.
import { readFileSync } from "node:fs";
export const BASE = process.env.ALOUDLI_BASE ?? "http://localhost:3000";
export function appEnv() {
  return Object.fromEntries(
    readFileSync(new URL("../../.env.local", import.meta.url), "utf8")
      .split("\n").map((l) => l.match(/^([A-Z_]+)=(.*)$/)).filter(Boolean)
      .map((m) => [m[1], m[2].replace(/^["']|["']$/g, "").trim()]),
  );
}
export function actor() {
  const jar = new Map();
  const call = async (path, { json, ...init } = {}) => {
    const res = await fetch(`${BASE}${path}`, {
      ...init, redirect: "manual",
      body: json === undefined ? init.body : JSON.stringify(json),
      headers: {
        ...(json !== undefined ? { "Content-Type": "application/json" } : {}),
        ...(jar.size ? { cookie: [...jar].map(([k, v]) => `${k}=${v}`).join("; ") } : {}),
      },
    });
    for (const line of res.headers.getSetCookie()) {
      const [pair] = line.split(";"); const i = pair.indexOf("=");
      const v = pair.slice(i + 1);
      if (!v || /max-age=0/i.test(line)) jar.delete(pair.slice(0, i)); else jar.set(pair.slice(0, i), v);
    }
    const text = await res.text(); let body = null; try { body = JSON.parse(text); } catch {}
    return { status: res.status, body };
  };
  call.cookies = () => [...jar].map(([name, value]) => ({ name, value, url: BASE }));
  return call;
}
