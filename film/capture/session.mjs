import { readFileSync } from "node:fs";
import { actor } from "./lib.mjs";
export const account = () => JSON.parse(readFileSync(new URL("../notes/demo-account.json", import.meta.url), "utf8"));
export async function tutorSession() {
  const a = actor(); const acct = account();
  const r = await a("/api/auth", { method: "POST", json: { email: acct.email, password: acct.password } });
  if (r.status !== 200) throw new Error(`demo login ${r.status}`);
  return a;
}
