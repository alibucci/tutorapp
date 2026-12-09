/**
 * F14-T05 static accessibility contract for the tutor dashboard's operations
 * list (OperationsList.tsx). This is a source-level check, not a browser
 * audit: it pins the markup rules a screen-reader or keyboard tutor depends on
 * so a refactor cannot silently drop them. A real browser/tablet pass is still
 * open. Run with
 * `node --import ./scripts/ts-resolve.mjs --test scripts/dashboardAccessibility.test.mjs`.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const src = readFileSync(new URL("../src/components/OperationsList.tsx", import.meta.url), "utf8");

test("every button is type=button and disabled while a send is in flight", () => {
  const buttons = src.match(/<button\b[^>]*>/g) ?? [];
  assert.ok(buttons.length >= 1);
  for (const b of buttons) {
    assert.match(b, /type="button"/, `untyped button: ${b}`);
    assert.match(b, /disabled=\{busy\}/, `button not disabled while busy: ${b}`);
  }
});

test("a failed in-place action is announced with role=alert", () => {
  assert.match(src, /role="alert"[^>]*>\s*\{error\}/);
});

test("decorative icons are hidden from assistive tech", () => {
  assert.match(src, /<span aria-hidden className=\{`todo-icon/);
});

test("no non-interactive element carries a click handler", () => {
  const handlers = src.match(/<(\w+)\b[^>]*onClick=/g) ?? [];
  for (const h of handlers) assert.match(h, /^<button\b/, `onClick on non-button: ${h}`);
});

test("an 'open' row is a single link and holds no nested button", () => {
  // The action button only renders for action === "send"; the wrapper for any
  // other row is the link, so interactive elements are never nested.
  assert.match(src, /row\.action === "send" && \(\s*<button/);
  assert.match(src, /row\.action === "open" \? \(\s*<Link href=\{row\.href\} className="card card-press todo">/);
});

test("a stored row.error is exposed as a polite status region", () => {
  // role=status (polite), not alert: a list can hold many stored errors and
  // none should interrupt a screen-reader user on page load.
  assert.match(src, /\{row\.error && <span role="status" className="mt-1 block t-small text-warn">/);
});
