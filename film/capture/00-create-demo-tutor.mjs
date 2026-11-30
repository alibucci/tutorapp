// Creates the synthetic demo tutor on the LOCAL server via the superadmin API.
import { writeFileSync, existsSync } from "node:fs";
import { actor, appEnv } from "./lib.mjs";
const out = new URL("../notes/demo-account.json", import.meta.url);
if (existsSync(out)) { console.log("demo account already exists; not creating another"); process.exit(0); }
const env = appEnv(); const admin = actor();
const login = await admin("/api/auth", { method: "POST", json: { email: env.SUPERADMIN_EMAIL, password: env.SUPERADMIN_PASSWORD } });
if (login.status !== 200) throw new Error(`admin login ${login.status}`);
const t = await admin("/api/tutors", { method: "POST", json: { name: "Anna Reed", email: "demo-tutor@aloudli.test" } });
if (t.status >= 300) throw new Error(`create tutor ${t.status} ${JSON.stringify(t.body)}`);
writeFileSync(out, JSON.stringify({ base: "http://localhost:3000", tutorId: t.body.id, name: t.body.name, email: t.body.email, password: t.body.password }, null, 2));
console.log("created demo tutor", t.body.id, t.body.email);
