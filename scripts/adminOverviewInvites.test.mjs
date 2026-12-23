/**
 * The admin overview's "invitation links expiring soon" item (H246):
 * suspended tutors must not be counted, since their link does nothing
 * (passwordRoute requires active — see accountLinks.test.mjs).
 *
 * Run with `npm test`.
 */
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

const ROOT = mkdtempSync(path.join(tmpdir(), "aloudli-admin-overview-"));
process.chdir(ROOT);
process.env.SESSION_SECRET = "x".repeat(48);
process.env.SUPERADMIN_EMAIL = "admin@example.test";
process.env.SUPERADMIN_PASSWORD = "admin-password-for-tests";
delete process.env.RESEND_API_KEY;

const store = await import("../src/lib/store.ts");
const { adminOverview } = await import("../src/lib/adminView.ts");

const NOW = Date.parse("2026-12-22T12:00:00.000Z");
const hoursFromNow = (h) => new Date(NOW + h * 3600_000).toISOString();

async function tutorWithSoonInvite(name, email) {
  const t = await store.createTutor({ email, name, passwordHash: "x" });
  await store.updateTutor(t.id, (current) => ({
    ...current,
    mustChangePassword: true,
    passwordLink: { tokenHash: "x", expiresAt: hoursFromNow(6), kind: "invite" },
  }));
  return t.id;
}

test("a suspended tutor's soon-to-expire invitation is not counted or linked for the admin", async () => {
  await tutorWithSoonInvite("Active Invite", "active.invite@example.test");
  const suspendedId = await tutorWithSoonInvite("Suspended Invite", "suspended.invite@example.test");
  await store.updateTutor(suspendedId, (current) => ({ ...current, active: false }));

  const { overview } = await adminOverview(NOW);
  const item = overview.attention.find((a) => a.text.includes("invitation"));
  assert.ok(item, "the active tutor's invitation should still be flagged");
  assert.match(item.text, /^1 invitation link expires/);
});
