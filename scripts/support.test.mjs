/**
 * "Write to us" (UI/UX V2, Help): what a tutor's message may hold, how the
 * screen it came from loses its record ids, and the hourly limit.
 * Fictional data only. Run with `npm test`.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { SUPPORT_MAX, SUPPORT_PER_HOUR, mayWrite, readSupportMessage, screenOf } from "../src/lib/support.ts";

test("a message needs a kind and a few words, and is trimmed", () => {
  assert.deepEqual(readSupportMessage({ kind: "problem", text: "  The homework did not open.  " }), {
    kind: "problem",
    text: "The homework did not open.",
  });
  assert.ok("error" in readSupportMessage({ kind: "complaint", text: "Something long enough" }));
  assert.ok("error" in readSupportMessage({ kind: "idea", text: "  ok " }));
  assert.ok("error" in readSupportMessage({ kind: "idea", text: "x".repeat(SUPPORT_MAX + 1) }));
  assert.ok("error" in readSupportMessage(null));
});

test("the screen keeps its shape but loses every record id, query and hash", () => {
  assert.equal(screenOf("/student/79e65c99-dad9-48bf-87b5-2889956c5cf7?tab=materials#report-1"), "/student/:id");
  assert.equal(screenOf("/lesson/4a02f4e4-1111-4222-8333-944455556666/review"), "/lesson/:id/review");
  assert.equal(screenOf("/s/k7Hq2Lx9Pz4Rt8Vw/quest/abc"), "/s/:id/quest/abc");
  assert.equal(screenOf("/continuous-learning-overview"), "/continuous-learning-overview", "a plain slug is not an id");
  assert.equal(screenOf("/help"), "/help");
});

test("only our own paths count as a screen", () => {
  assert.equal(screenOf("https://example.com/x"), undefined);
  assert.equal(screenOf("//example.com/x"), undefined);
  assert.equal(screenOf(42), undefined);
  const read = readSupportMessage({ kind: "idea", text: "A dark mode, please", page: "https://elsewhere.test/" });
  assert.equal("page" in read, false);
});

test("a tutor can write a few times an hour, not in a loop", () => {
  const now = new Date("2026-12-12T12:00:00.000Z");
  const at = (min) => ({ createdAt: new Date(now.getTime() - min * 60_000).toISOString() });
  assert.equal(mayWrite([], now), true);
  assert.equal(mayWrite(Array.from({ length: SUPPORT_PER_HOUR - 1 }, (_, i) => at(i + 1)), now), true);
  assert.equal(mayWrite(Array.from({ length: SUPPORT_PER_HOUR }, (_, i) => at(i + 1)), now), false);
  // Older than an hour no longer counts.
  assert.equal(mayWrite(Array.from({ length: SUPPORT_PER_HOUR }, () => at(61)), now), true);
});
