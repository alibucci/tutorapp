import { readFileSync, writeFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { actor } from "./lib.mjs";
const f = new URL("../notes/demo-account.json", import.meta.url);
const acct = JSON.parse(readFileSync(f, "utf8"));
if (acct.passwordChanged) { console.log("already changed"); process.exit(0); }
const a = actor();
const l = await a("/api/auth", { method: "POST", json: { email: acct.email, password: acct.password } });
console.log("login", l.status, l.body?.next);
const pw = "demo-" + randomBytes(9).toString("base64url");
const c = await a("/api/account", { method: "PATCH", json: { currentPassword: acct.password, newPassword: pw } });
if (c.status !== 200) throw new Error(`change ${c.status} ${JSON.stringify(c.body)}`);
writeFileSync(f, JSON.stringify({ ...acct, password: pw, passwordChanged: true }, null, 2));
console.log("password changed");
