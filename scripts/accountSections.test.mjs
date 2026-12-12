/**
 * The Account page's menu (UI/UX V2): agency membership only for a member,
 * and an unknown or hidden section opens Teaching preferences.
 * Run with `npm test`.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { accountSections, readAccountSection } from "../src/lib/accountSections.ts";

test("agency membership is in the menu only for a tutor in an agency", () => {
  assert.equal(accountSections({ agency: false }).some((s) => s.id === "agency"), false);
  assert.equal(accountSections({ agency: true }).at(-1)?.id, "agency");
  assert.equal(accountSections({ agency: false })[0].id, "teaching", "teaching preferences come first");
});

test("an unknown or unavailable section opens teaching preferences", () => {
  assert.equal(readAccountSection("security", { agency: false }), "security");
  assert.equal(readAccountSection("agency", { agency: false }), "teaching");
  assert.equal(readAccountSection("agency", { agency: true }), "agency");
  assert.equal(readAccountSection("billing", { agency: true }), "teaching");
  assert.equal(readAccountSection(undefined, { agency: false }), "teaching");
});
