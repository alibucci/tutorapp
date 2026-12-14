/** UI/UX V2 family pages: the three plain facts. Fictional records only. */
import assert from "node:assert/strict";
import { test } from "node:test";
import { clockIn, familyFacts } from "../src/lib/familyFacts.ts";

const times = { slots: [{ day: 3, time: "16:30" }], minutes: 60, updatedAt: "2026-12-01T00:00:00.000Z" };
const TZ = "Asia/Shanghai";
// Wednesday 16 Dec 2026, 10:00 in Shanghai.
const WED_MORNING = new Date("2026-12-16T02:00:00Z");

test("the next lesson is today's when it has not ended, else the next one", () => {
  assert.deepEqual(familyFacts({ times, lessons: [], timezone: TZ, now: WED_MORNING }).next, { date: "2026-12-16", time: "16:30", today: true });
  const evening = new Date("2026-12-16T10:00:00Z"); // 18:00 Shanghai, after 17:30
  assert.deepEqual(familyFacts({ times, lessons: [], timezone: TZ, now: evening }).next, { date: "2026-12-23", time: "16:30", today: false });
  const moved = { ...times, cancelled: [{ date: "2026-12-16", time: "16:30" }], extra: [{ date: "2026-12-17", time: "09:00", minutes: 60, movedFrom: { date: "2026-12-16", time: "16:30" } }] };
  assert.equal(familyFacts({ times: moved, lessons: [], timezone: TZ, now: WED_MORNING }).next.date, "2026-12-17", "a moved lesson counts on its new date");
  assert.equal(familyFacts({ lessons: [], timezone: TZ, now: WED_MORNING }).next, null, "no times, no invented lesson");
});

test("this week is Monday to Sunday on the learner's clock; practice is not a lesson", () => {
  const sentDone = { sentAt: "2026-12-14T03:00:00Z", results: [] };
  const lessons = [
    { createdAt: "2026-12-14T08:00:00Z", homework: { sentAt: "2026-12-14T09:00:00Z" } },
    { createdAt: "2026-12-13T08:00:00Z" }, // last Sunday: not this week
    { createdAt: "2026-12-15T08:00:00Z", kind: "practice", homework: { sentAt: "2026-12-15T09:00:00Z" } },
  ];
  const f = familyFacts({ times, lessons, timezone: TZ, now: WED_MORNING });
  assert.equal(f.lessons, 1);
  assert.equal(f.homework.sent, 2);
  assert.equal(f.homework.done, 0, "nothing handed in is never counted as done");
  void sentDone;
  assert.deepEqual(clockIn(TZ, new Date("2026-12-13T17:30:00Z")), { date: "2026-12-14", time: "01:30" });
});
