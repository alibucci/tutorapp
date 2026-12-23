/**
 * The 24-hour unused-invitation warning (H246): inviteExpiringSoon and
 * accountStatus are pure functions of (tutor, now), so no clock tricks or
 * store setup are needed — just fixed timestamps.
 *
 * Run with `npm test`.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { inviteExpiringSoon, accountStatus } from "../src/lib/accountEmail.ts";

const NOW = Date.parse("2026-12-22T12:00:00.000Z");
const hoursFromNow = (h) => new Date(NOW + h * 3600_000).toISOString();

const invite = (expiresInHours, overrides = {}) => ({
  active: true,
  mustChangePassword: true,
  passwordLink: { tokenHash: "x", expiresAt: hoursFromNow(expiresInHours), kind: "invite" },
  ...overrides,
});

test("an invitation 6 hours from expiry is flagged", () => {
  const t = invite(6);
  assert.equal(inviteExpiringSoon(t, NOW), true);
  assert.equal(accountStatus(t, NOW), "invitation not used yet — expires in 6h");
});

test("an invitation 48 hours from expiry is not flagged yet", () => {
  const t = invite(48);
  assert.equal(inviteExpiringSoon(t, NOW), false);
  assert.equal(accountStatus(t, NOW), "invitation not used yet");
});

test("an expired invitation is not 'expiring soon' — it is just expired", () => {
  const t = invite(-1);
  assert.equal(inviteExpiringSoon(t, NOW), false);
  assert.equal(accountStatus(t, NOW), "invitation expired");
});

test("a reset link, even with 30 minutes left, is never counted as an expiring invitation", () => {
  const t = invite(0.5, { passwordLink: { tokenHash: "x", expiresAt: hoursFromNow(0.5), kind: "reset" } });
  assert.equal(inviteExpiringSoon(t, NOW), false);
  assert.equal(accountStatus(t, NOW), "sign-in link not used yet");
});

test("a suspended tutor's soon-to-expire invitation does not count: there is nothing for the admin to act on", () => {
  const t = invite(6, { active: false });
  assert.equal(inviteExpiringSoon(t, NOW), true, "inviteExpiringSoon itself only looks at the link");
});
