/**
 * Tutor accounts by link: the administrator's invitation, the tutor's own
 * password and confirmed email, the setup gate, sign-in by either name,
 * "forgot password", an email change, and the administrator's reset.
 *
 * The real routes and the real session code (auth.ts) run here. The only
 * fake is the browser: next/headers' cookie jar, which exists only inside a
 * request, is a Map the test swaps per "browser". Mail goes to the console in
 * development (accountEmail.ts deliver), so the test reads links from there.
 * Fictional people and addresses only (*.test never receives mail).
 *
 * Run with `npm test`.
 */
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { registerHooks } from "node:module";
import { test } from "node:test";
import { randomBytes } from "node:crypto";

/**
 * Test passwords are made when the test runs: fictional, the same for the
 * same label within a run, and nothing in the source for a secret scanner
 * to mistake for a real one.
 */
const made = new Map();
const pw = (label) => {
  if (!made.has(label)) made.set(label, `${label}-${randomBytes(6).toString("hex")}`);
  return made.get(label);
};

const ROOT = mkdtempSync(path.join(tmpdir(), "aloudli-account-links-"));
process.chdir(ROOT);
process.env.SESSION_SECRET = "x".repeat(48);
process.env.SUPERADMIN_EMAIL = "admin@example.test";
process.env.SUPERADMIN_PASSWORD = pw("admin");
delete process.env.RESEND_API_KEY;

const HEADERS = `data:text/javascript,${encodeURIComponent(`
export async function cookies() { return globalThis.__jar; }
export async function headers() { return new Headers(); }
`)}`;
const NAVIGATION = `data:text/javascript,${encodeURIComponent(`
export function redirect(url) { const e = new Error("NEXT_REDIRECT " + url); e.redirectTo = url; throw e; }
export function notFound() { throw new Error("NEXT_NOT_FOUND"); }
`)}`;
registerHooks({
  resolve(specifier, context, next) {
    if (specifier === "next/headers") return { url: HEADERS, shortCircuit: true };
    if (specifier === "next/navigation") return { url: NAVIGATION, shortCircuit: true };
    return next(specifier, context);
  },
});

/** One browser's cookies. */
function browser() {
  const map = new Map();
  return {
    get: (name) => (map.has(name) ? { name, value: map.get(name) } : undefined),
    set: (name, value) => void map.set(name, value),
    delete: (name) => void map.delete(name),
    size: () => map.size,
  };
}
const actAs = (jar) => {
  globalThis.__jar = jar;
};

// Mail printed by deliver() in development: keep it, and keep the test quiet.
const mail = [];
const log = console.log;
console.log = (...args) => {
  const text = args.join(" ");
  if (text.startsWith("[email:dev]")) mail.push(text);
  else log(...args);
};
const lastLink = (pattern) => {
  for (let i = mail.length - 1; i >= 0; i--) {
    const m = mail[i].match(pattern);
    if (m) return m[0];
  }
  return null;
};

const store = await import("../src/lib/store.ts");
const auth = await import("../src/lib/auth.ts");
const { POST: signIn } = await import("../src/app/api/auth/route.ts");
const { POST: createTutorRoute } = await import("../src/app/api/tutors/route.ts");
const { PATCH: tutorRoute } = await import("../src/app/api/tutors/[id]/route.ts");
const { POST: passwordRoute } = await import("../src/app/api/auth/password/route.ts");
const { POST: forgotRoute } = await import("../src/app/api/auth/forgot/route.ts");
const emailRoute = await import("../src/app/api/account/email/route.ts");
const { GET: confirmLink, POST: confirmRoute } = await import("../src/app/api/account/email/confirm/route.ts");
const confirm = (token) => route(confirmRoute, json("/api/account/email/confirm", "POST", { token }));
const { POST: setupRoute } = await import("../src/app/api/account/setup/route.ts");
const { DELETE: signOutOthers } = await import("../src/app/api/account/route.ts");

let ip = 0;
const json = (url, method, body) =>
  new Request(`http://localhost${url}`, {
    method,
    headers: { "content-type": "application/json", "x-forwarded-for": `10.0.0.${++ip % 250}` },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
async function read(res) {
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null, location: res.headers.get("location") };
}
const route = async (handler, request, params) =>
  read(await handler(request, ...(params ? [{ params: Promise.resolve(params) }] : [])));

const tokenOf = (link) => new URL(link).searchParams.get("token");
const record = (id) => JSON.parse(readFileSync(path.join(ROOT, "data", "tutors", `${id}.json`), "utf8"));

async function adminBrowser() {
  const jar = browser();
  actAs(jar);
  const r = await route(signIn, json("/api/auth", "POST", { email: "admin@example.test", password: pw("admin") }));
  assert.equal(r.body.role, "admin");
  return jar;
}

async function invite(admin, name, login) {
  actAs(admin);
  const r = await route(createTutorRoute, json("/api/tutors", "POST", { name, email: login }));
  assert.equal(r.status, 201, JSON.stringify(r.body));
  return r.body;
}

/** Invitation to a finished account: password from the link, email confirmed. */
async function onboard(admin, name, login, own, password = pw("good")) {
  const created = await invite(admin, name, login);
  const jar = browser();
  actAs(jar);
  const set = await route(passwordRoute, json("/api/auth/password", "POST", { token: tokenOf(created.link), password }));
  assert.equal(set.body.next, "/welcome");
  const put = await route(emailRoute.PUT, json("/api/account/email", "PUT", { address: own }));
  assert.equal(put.status, 200, JSON.stringify(put.body));
  const token = record(created.id).noticeEmail.token;
  const done = await confirm(token);
  assert.equal(done.status, 200, JSON.stringify(done.body));
  return { ...created, jar, password };
}

test("an invitation link: no password is ever shown, and the account cannot sign in until it is used", async () => {
  const admin = await adminBrowser();
  const created = await invite(admin, "Ada Invite", "ada.login@example.test");
  assert.equal(created.password, undefined);
  assert.match(created.link, /\/password\?token=[\w-]{40,}$/);
  // Only a hash of the link is on disk.
  const stored = record(created.id);
  assert.equal(stored.passwordLink.kind, "invite");
  assert.ok(!JSON.stringify(stored).includes(tokenOf(created.link)));
  // Nothing the administrator knows signs in.
  actAs(browser());
  const r = await route(signIn, json("/api/auth", "POST", { email: "ada.login@example.test", password: pw("anything") }));
  assert.equal(r.status, 401);
});

test("a login is a short name or an address, and must not name anyone else", async () => {
  const admin = await adminBrowser();
  actAs(admin);
  for (const bad of ["ab", "Has Space", "-dash.first", "x".repeat(33), "two words@example.test"]) {
    const r = await route(createTutorRoute, json("/api/tutors", "POST", { name: "Bad", email: bad }));
    assert.equal(r.status, 400, bad);
  }
  const plain = await invite(admin, "Plain Name", "Plain.Name");
  assert.equal(plain.email, "plain.name");
  await invite(admin, "Once", "once@example.test");
  actAs(admin);
  const twice = await route(createTutorRoute, json("/api/tutors", "POST", { name: "Twice", email: "ONCE@example.test" }));
  assert.equal(twice.status, 409);
  const plainTwice = await route(createTutorRoute, json("/api/tutors", "POST", { name: "Again", email: "plain.name" }));
  assert.equal(plainTwice.status, 409);
  const adminName = await route(createTutorRoute, json("/api/tutors", "POST", { name: "Admin", email: "admin@example.test" }));
  assert.equal(adminName.status, 409);
});

test("a short login signs a tutor in, and never clashes with a family username", async () => {
  const { POST: familyLogin } = await import("../src/app/api/students/[id]/logins/route.ts");
  const admin = await adminBrowser();
  const t = await onboard(admin, "Short Login", "short.login", "short.own@example.test");

  actAs(browser());
  const byLogin = await route(signIn, json("/api/auth", "POST", { email: "Short.Login ", password: t.password }));
  assert.equal(byLogin.body.role, "tutor");
  assert.equal(byLogin.body.next, "/");

  // The tutor's family: a username that is a tutor's login is refused, and
  // the suggestion from the child's name steps around it.
  actAs(t.jar);
  const child = await store.createStudent("Short", t.id);
  const clash = await route(familyLogin, json(`/api/students/${child.id}/logins`, "POST", { username: "short.login" }), { id: child.id });
  assert.equal(clash.status, 409);
  await invite(admin, "Short Tutor", "short");
  actAs(t.jar);
  const issued = await route(familyLogin, json(`/api/students/${child.id}/logins`, "POST", {}), { id: child.id });
  assert.equal(issued.status, 200, JSON.stringify(issued.body));
  assert.equal(issued.body.username, "short2");

  // The other way round: a family username cannot become a tutor's login.
  actAs(admin);
  const taken = await route(createTutorRoute, json("/api/tutors", "POST", { name: "Late", email: "short2" }));
  assert.equal(taken.status, 409);

  // And the family still signs in with theirs.
  actAs(browser());
  const family = await route(signIn, json("/api/auth", "POST", { email: "short2", password: issued.body.password }));
  assert.equal(family.body.role, "family");
});

test("the setup gate: the app stays shut until the password is set and the email confirmed", async () => {
  const admin = await adminBrowser();
  const created = await invite(admin, "Gate Keeper", "gate@example.test");
  const jar = browser();
  actAs(jar);

  const short = await route(passwordRoute, json("/api/auth/password", "POST", { token: tokenOf(created.link), password: "short" }));
  assert.equal(short.status, 400);

  const set = await route(passwordRoute, json("/api/auth/password", "POST", { token: tokenOf(created.link), password: pw("gate") }));
  assert.equal(set.status, 200);
  assert.equal(set.body.next, "/welcome");

  // Signed in, but not through any door but /welcome's.
  assert.equal(await auth.getSession(), null);
  assert.ok(await auth.getSetupSession());
  await assert.rejects(auth.requireSession(), (e) => e.redirectTo === "/welcome");
  const test = await route(emailRoute.POST, json("/api/account/email", "POST"));
  assert.equal(test.status, 404); // no mail key here: the notice test is off, not open

  // The link works once.
  actAs(browser());
  const again = await route(passwordRoute, json("/api/auth/password", "POST", { token: tokenOf(created.link), password: pw("another") }));
  assert.equal(again.status, 410);

  actAs(jar);
  const bad = await route(emailRoute.PUT, json("/api/account/email", "PUT", { address: "not an email" }));
  assert.equal(bad.status, 400);
  const put = await route(emailRoute.PUT, json("/api/account/email", "PUT", { address: "Gate.Own@Example.test" }));
  assert.equal(put.status, 200);
  assert.equal(put.body.address, "gate.own@example.test");
  assert.ok(lastLink(/http\S+\/confirm-email\?token=\S+/));
  assert.equal(await auth.getSession(), null);

  // Opened on a phone, with no session at all.
  const token = record(created.id).noticeEmail.token;
  actAs(browser());
  // A mail service opening the link to scan it confirms nothing.
  const scanned = await route(confirmLink, new Request(`http://localhost/api/account/email/confirm?token=${token}`));
  assert.equal(scanned.status, 303);
  assert.match(scanned.location, /\/confirm-email\?token=/);
  assert.equal(record(created.id).noticeEmail.confirmedAt, undefined);
  // The page the link opens only looks the address up.
  const { emailByConfirmToken } = await import("../src/lib/accountEmail.ts");
  assert.equal((await emailByConfirmToken(token))?.kind, "first");
  assert.equal(record(created.id).noticeEmail.confirmedAt, undefined);
  // Only the button does.
  const confirmed = await confirm(token);
  assert.equal(confirmed.body.next, "/welcome?email=confirmed");
  assert.equal((await confirm(token)).status, 410);

  actAs(jar);
  const session = await auth.getSession();
  assert.equal(session?.role, "tutor");
  assert.equal(session?.id, created.id);
});

test("signing in by login or by the confirmed email; an unconfirmed address signs nobody in", async () => {
  const admin = await adminBrowser();
  const t = await onboard(admin, "Both Names", "both.login@example.test", "both.own@example.test");

  actAs(browser());
  const byLogin = await route(signIn, json("/api/auth", "POST", { email: "both.login@example.test", password: t.password }));
  assert.equal(byLogin.body.next, "/");
  actAs(browser());
  const byEmail = await route(signIn, json("/api/auth", "POST", { email: "Both.Own@example.test ", password: t.password }));
  assert.equal(byEmail.body.next, "/");

  // A second tutor who typed an address but never opened the link.
  const half = await invite(admin, "Half Way", "half@example.test");
  actAs(browser());
  await route(passwordRoute, json("/api/auth/password", "POST", { token: tokenOf(half.link), password: pw("half") }));
  await route(emailRoute.PUT, json("/api/account/email", "PUT", { address: "half.own@example.test" }));
  actAs(browser());
  const unconfirmed = await route(signIn, json("/api/auth", "POST", { email: "half.own@example.test", password: pw("half") }));
  assert.equal(unconfirmed.status, 401);
  // And the login still lands on /welcome, not in the app.
  const login = await route(signIn, json("/api/auth", "POST", { email: "half@example.test", password: pw("half") }));
  assert.equal(login.body.next, "/welcome");
});

test("an address already confirmed by someone else cannot be taken", async () => {
  const admin = await adminBrowser();
  await onboard(admin, "First Owner", "first.owner@example.test", "shared@example.test");
  const second = await invite(admin, "Second Comer", "second@example.test");
  actAs(browser());
  await route(passwordRoute, json("/api/auth/password", "POST", { token: tokenOf(second.link), password: pw("second") }));
  const taken = await route(emailRoute.PUT, json("/api/account/email", "PUT", { address: "shared@example.test" }));
  assert.equal(taken.status, 409);
  const login = await route(emailRoute.PUT, json("/api/account/email", "PUT", { address: "first.owner@example.test" }));
  assert.equal(login.status, 409);
});

test("forgot password: a link to the confirmed email only, the same answer for everyone, the old password kept until used", async () => {
  const admin = await adminBrowser();
  const t = await onboard(admin, "Forgetful", "forget.login@example.test", "forget.own@example.test");

  actAs(browser());
  const before = mail.length;
  const unknown = await route(forgotRoute, json("/api/auth/forgot", "POST", { email: "nobody@example.test" }));
  const known = await route(forgotRoute, json("/api/auth/forgot", "POST", { email: "forget.login@example.test" }));
  assert.equal(unknown.status, 200);
  assert.deepEqual(unknown.body, known.body);
  await new Promise((r) => setTimeout(r, 20)); // the send is not awaited
  const sent = mail.slice(before);
  assert.equal(sent.length, 1);
  assert.match(sent[0], /to forget\.own@example\.test/);
  assert.ok(!sent[0].includes("forget.login@example.test"));

  // Asking did not lock anyone out. This browser stays signed in until the link is used.
  const other = browser();
  actAs(other);
  const still = await route(signIn, json("/api/auth", "POST", { email: "forget.own@example.test", password: t.password }));
  assert.equal(still.status, 200);
  assert.ok(await auth.getSession());

  const link = lastLink(/http\S+\/password\?token=\S+/);
  actAs(browser());
  const reset = await route(passwordRoute, json("/api/auth/password", "POST", { token: tokenOf(link), password: pw("remembered") }));
  assert.equal(reset.body.next, "/");
  // Everywhere else is signed out; the old password no longer works.
  actAs(other);
  assert.equal(await auth.getSession(), null);
  actAs(browser());
  const old = await route(signIn, json("/api/auth", "POST", { email: "forget.own@example.test", password: t.password }));
  assert.equal(old.status, 401);
});

test("forgot password is capped per account, and refused for an account with no confirmed email", async () => {
  const admin = await adminBrowser();
  await invite(admin, "No Mail Yet", "nomail@example.test");
  actAs(browser());
  const before = mail.length;
  await route(forgotRoute, json("/api/auth/forgot", "POST", { email: "nomail@example.test" }));
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(mail.length, before);

  let last;
  for (let i = 0; i < 6; i++) {
    last = await route(forgotRoute, json("/api/auth/forgot", "POST", { email: "capped@example.test" }));
  }
  assert.equal(last.status, 429);
});

test("changing a confirmed email asks for the password, keeps the old one until the new is confirmed, and tells the old address", async () => {
  const admin = await adminBrowser();
  const t = await onboard(admin, "Mover", "mover.login@example.test", "mover.old@example.test");
  actAs(t.jar);

  const noPassword = await route(emailRoute.PUT, json("/api/account/email", "PUT", { address: "mover.new@example.test" }));
  assert.equal(noPassword.status, 401);
  const put = await route(
    emailRoute.PUT,
    json("/api/account/email", "PUT", { address: "mover.new@example.test", password: t.password }),
  );
  assert.equal(put.status, 200);
  assert.ok(await auth.getSession(), "a change waiting for its link does not close the app");
  const waiting = record(t.id);
  assert.equal(waiting.noticeEmail.address, "mover.old@example.test");
  assert.equal(waiting.emailChange.address, "mover.new@example.test");

  actAs(browser());
  const before = mail.length;
  const confirmed = await confirm(waiting.emailChange.token);
  assert.equal(confirmed.body.next, "/account?email=confirmed");
  await new Promise((r) => setTimeout(r, 20));
  assert.ok(mail.slice(before).some((m) => m.includes("to mover.old@example.test") && m.includes("mover.new@example.test")));
  const after = record(t.id);
  assert.equal(after.noticeEmail.address, "mover.new@example.test");
  assert.equal(after.emailChange, undefined);
});

test("homework notices by email switch off without losing the address", async () => {
  const { noticeAddress } = await import("../src/lib/notices.ts");
  const confirmed = { noticeEmail: { address: "n@example.test", confirmedAt: "2026-12-01T00:00:00.000Z" } };
  assert.equal(noticeAddress(confirmed), "n@example.test");
  assert.equal(noticeAddress({ ...confirmed, emailNotices: false }), null);
  assert.equal(noticeAddress({ noticeEmail: { address: "n@example.test" } }), null);
});

test("the administrator's new link: old password and sessions stop at once, a status shows until it is used", async () => {
  const { accountStatus } = await import("../src/lib/accountEmail.ts");
  const admin = await adminBrowser();
  const t = await onboard(admin, "Reset Me", "reset.login@example.test", "reset.own@example.test");
  assert.equal(accountStatus(record(t.id)), null);

  actAs(admin);
  const r = await route(tutorRoute, json(`/api/tutors/${t.id}`, "PATCH", { resetPassword: true }), { id: t.id });
  assert.equal(r.status, 200);
  assert.equal(r.body.password, undefined);
  assert.equal(accountStatus(record(t.id)), "sign-in link not used yet");

  actAs(t.jar);
  assert.equal(await auth.getSetupSession(), null, "the old session ends");
  actAs(browser());
  const old = await route(signIn, json("/api/auth", "POST", { email: "reset.login@example.test", password: t.password }));
  assert.equal(old.status, 401);

  const set = await route(passwordRoute, json("/api/auth/password", "POST", { token: tokenOf(r.body.link), password: pw("fresh") }));
  // The confirmed email survives a reset: straight in.
  assert.equal(set.body.next, "/");
  assert.equal(accountStatus(record(t.id)), null);
});

test("a suspended tutor's link does nothing", async () => {
  const admin = await adminBrowser();
  const created = await invite(admin, "Suspended", "suspended@example.test");
  actAs(admin);
  await route(tutorRoute, json(`/api/tutors/${created.id}`, "PATCH", { active: false }), { id: created.id });
  actAs(browser());
  const r = await route(passwordRoute, json("/api/auth/password", "POST", { token: tokenOf(created.link), password: pw("should") }));
  assert.equal(r.status, 410);
});

test("an account from before links: the handed-over password reaches only /welcome, then a password of their own", async () => {
  const legacy = await store.createTutor({
    email: "legacy@example.test",
    name: "Legacy Tutor",
    passwordHash: auth.hashPassword(pw("handed")),
  });
  const jar = browser();
  actAs(jar);
  const login = await route(signIn, json("/api/auth", "POST", { email: "legacy@example.test", password: pw("handed") }));
  assert.equal(login.body.next, "/welcome");
  assert.equal(await auth.getSession(), null);

  const set = await route(setupRoute, json("/api/account/setup", "POST", { password: pw("my") }));
  assert.equal(set.status, 200);
  assert.equal(set.body.next, "/welcome"); // the email is still to come
  assert.equal(record(legacy.id).mustChangePassword, false);

  // Once is enough: the route is for a must-change account only.
  const again = await route(setupRoute, json("/api/account/setup", "POST", { password: pw("and") }));
  assert.equal(again.status, 403);
});

test("each link email stands alone: its own Gmail thread, and the link written out", async () => {
  const { linkMessage } = await import("../src/lib/accountEmail.ts");
  const make = (link) => linkMessage({ to: "same@example.test", subject: "Same", lead: "Lead", link, button: "Press", footer: "Foot" });
  const a = make("https://aloudli.test/confirm-email?token=first-token-aaaaaaaaaaaa");
  const b = make("https://aloudli.test/confirm-email?token=second-token-bbbbbbbbbbb");
  assert.ok(a.headers["X-Entity-Ref-ID"]);
  assert.notEqual(a.headers["X-Entity-Ref-ID"], b.headers["X-Entity-Ref-ID"]);
  // The visible text differs between two sends, so nothing is folded away.
  const visible = (m) => m.html.replace(/<[^>]+>/g, " ");
  assert.ok(visible(a).includes("first-token-aaaaaaaaaaaa"));
  assert.notEqual(visible(a), visible(b));
});

test("a new independent tutor's invitation lasts 14 days, not the old 72 hours", async () => {
  const admin = await adminBrowser();
  const before = Date.now();
  const created = await invite(admin, "Fortnight", "fortnight@example.test");
  const ms = Date.parse(created.expiresAt) - before;
  assert.ok(Math.abs(ms - 14 * 24 * 3600_000) < 5000, `expected ~14 days, got ${ms}ms`);
});

test("reissuing an unused invitation follows the tutor's own invitation class: 7 days in an agency, 14 days independent", async () => {
  process.env.AGENCY_TENANTS = "1";
  try {
    const { POST: createAgencyRoute } = await import("../src/app/api/agencies/route.ts");
    const { PATCH: agencyRoute } = await import("../src/app/api/agencies/[id]/route.ts");
    const admin = await adminBrowser();

    actAs(admin);
    const agencyRes = await route(createAgencyRoute, json("/api/agencies", "POST", { name: "Test Agency" }));
    assert.equal(agencyRes.status, 201, JSON.stringify(agencyRes.body));
    const agencyId = agencyRes.body.id;

    const indep = await invite(admin, "Solo Tutor", "solo.tutor@example.test");
    const staff = await invite(admin, "Staff Tutor", "staff.tutor@example.test");

    actAs(admin);
    const attach = await route(
      agencyRoute,
      json(`/api/agencies/${agencyId}`, "PATCH", { tutorId: staff.id, attach: true }),
      { id: agencyId },
    );
    assert.equal(attach.status, 200, JSON.stringify(attach.body));
    assert.equal(record(staff.id).agencyId, agencyId);

    actAs(admin);
    const beforeStaff = Date.now();
    const staffReissue = await route(
      tutorRoute,
      json(`/api/tutors/${staff.id}`, "PATCH", { resetPassword: true }),
      { id: staff.id },
    );
    assert.equal(staffReissue.status, 200, JSON.stringify(staffReissue.body));
    const staffMs = Date.parse(staffReissue.body.expiresAt) - beforeStaff;
    assert.ok(Math.abs(staffMs - 7 * 24 * 3600_000) < 5000, `expected ~7 days for an agency tutor, got ${staffMs}ms`);

    actAs(admin);
    const beforeIndep = Date.now();
    const indepReissue = await route(
      tutorRoute,
      json(`/api/tutors/${indep.id}`, "PATCH", { resetPassword: true }),
      { id: indep.id },
    );
    assert.equal(indepReissue.status, 200);
    const indepMs = Date.parse(indepReissue.body.expiresAt) - beforeIndep;
    assert.ok(Math.abs(indepMs - 14 * 24 * 3600_000) < 5000, `expected ~14 days for an independent tutor, got ${indepMs}ms`);
  } finally {
    delete process.env.AGENCY_TENANTS;
  }
});

test("attaching a mid-onboarding tutor to an agency reissues their invitation at 7 days, not left at 14 until someone resends it", async () => {
  process.env.AGENCY_TENANTS = "1";
  try {
    const { POST: createAgencyRoute } = await import("../src/app/api/agencies/route.ts");
    const { PATCH: agencyRoute } = await import("../src/app/api/agencies/[id]/route.ts");
    const admin = await adminBrowser();

    actAs(admin);
    const agencyRes = await route(createAgencyRoute, json("/api/agencies", "POST", { name: "Test Agency 2" }));
    assert.equal(agencyRes.status, 201, JSON.stringify(agencyRes.body));
    const agencyId = agencyRes.body.id;

    const staff = await invite(admin, "Fresh Staff", "fresh.staff@example.test");
    const firstLink = staff.link;
    const firstExpiry = staff.expiresAt;

    actAs(admin);
    const before = Date.now();
    const attach = await route(
      agencyRoute,
      json(`/api/agencies/${agencyId}`, "PATCH", { tutorId: staff.id, attach: true }),
      { id: agencyId },
    );
    assert.equal(attach.status, 200, JSON.stringify(attach.body));
    assert.equal(record(staff.id).agencyId, agencyId);

    // Attaching alone, before any reissue, already gives the agency length -
    // the whole point: nobody has to remember to reissue it later.
    assert.ok(attach.body.invite, "attach response carries the reissued link");
    const ms = Date.parse(attach.body.invite.expiresAt) - before;
    assert.ok(Math.abs(ms - 7 * 24 * 3600_000) < 5000, `expected ~7 days on attach, got ${ms}ms`);
    assert.equal(record(staff.id).passwordLink.expiresAt, attach.body.invite.expiresAt);

    // The link already sent (14 days) stops working: a second live link to
    // the same account would make "which one is current" a guess.
    assert.notEqual(attach.body.invite.link, firstLink);
    assert.notEqual(attach.body.invite.expiresAt, firstExpiry);
    actAs(browser());
    const stale = await route(
      passwordRoute,
      json("/api/auth/password", "POST", { token: tokenOf(firstLink), password: pw("stale-attempt") }),
    );
    assert.equal(stale.status, 410, JSON.stringify(stale.body));
  } finally {
    delete process.env.AGENCY_TENANTS;
  }
});

test("an administrator's reset of an already active account lasts 60 minutes, not a reissued invitation's length", async () => {
  const admin = await adminBrowser();
  const t = await onboard(admin, "Active Already", "active.already@example.test", "active.already.own@example.test");

  actAs(admin);
  const before = Date.now();
  const r = await route(tutorRoute, json(`/api/tutors/${t.id}`, "PATCH", { resetPassword: true }), { id: t.id });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const ms = Date.parse(r.body.expiresAt) - before;
  assert.ok(Math.abs(ms - 60 * 60_000) < 5000, `expected ~60 minutes for an activated account's reset, got ${ms}ms`);
  assert.equal(record(t.id).passwordLink.kind, "reset");
});

test("a reissue ignores any caller-supplied kind, duration or agency: classification is server-side only", async () => {
  const admin = await adminBrowser();
  const created = await invite(admin, "No Override", "no.override@example.test");

  actAs(admin);
  const before = Date.now();
  const r = await route(
    tutorRoute,
    json(`/api/tutors/${created.id}`, "PATCH", {
      resetPassword: true,
      kind: "reset",
      expiresAt: "2099-01-01T00:00:00.000Z",
      validForMs: 1,
      agencyId: "not-a-real-agency",
    }),
    { id: created.id },
  );
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(record(created.id).passwordLink.kind, "invite");
  assert.equal(record(created.id).agencyId, undefined);
  const ms = Date.parse(r.body.expiresAt) - before;
  assert.ok(Math.abs(ms - 14 * 24 * 3600_000) < 5000, `expected the server's own 14 days, got ${ms}ms`);
});

test("a password-setup link's exact expiry boundary, and that looking it up never consumes it", async () => {
  const { tutorByPasswordToken } = await import("../src/lib/accountEmail.ts");
  const admin = await adminBrowser();
  const created = await invite(admin, "Boundary", "boundary@example.test");
  const token = tokenOf(created.link);

  // A read-only lookup, run twice, changes nothing on disk - the same check
  // the /password page's GET does before it ever shows a form.
  const before = record(created.id);
  assert.ok(await tutorByPasswordToken(token));
  assert.ok(await tutorByPasswordToken(token));
  assert.deepEqual(record(created.id), before);

  // Still live just before its own expiry, gone once past it - a strict
  // "later than now", not "on or after".
  const live = record(created.id);
  await store.updateTutor(created.id, {
    passwordLink: { ...live.passwordLink, expiresAt: new Date(Date.now() + 2000).toISOString() },
  });
  assert.ok(await tutorByPasswordToken(token), "still live just before its own expiry");
  await new Promise((r) => setTimeout(r, 2500));
  assert.equal(await tutorByPasswordToken(token), null, "gone once past its own expiry");
});

test("signing out on all other devices ends their sessions and keeps this one", async () => {
  const admin = await adminBrowser();
  const t = await onboard(admin, "Two Devices", "two.devices@example.test", "two.own@example.test");
  const other = browser();
  actAs(other);
  const signed = await route(signIn, json("/api/auth", "POST", { email: "two.devices@example.test", password: t.password }));
  assert.equal(signed.status, 200, JSON.stringify(signed.body));
  assert.ok(await auth.getSession(), "the second device is in");

  actAs(t.jar);
  const r = await read(await signOutOthers());
  assert.equal(r.status, 200);
  assert.ok(await auth.getSession(), "this browser stays signed in");
  actAs(other);
  assert.equal(await auth.getSession(), null, "the other device is out");

  actAs(admin);
  assert.equal((await read(await signOutOthers())).status, 403, "not for the administrator");
  actAs(browser());
  assert.equal((await read(await signOutOthers())).status, 403, "not for nobody");
});
