/**
 * The tutor's schedule controls: pause visibility, the next practice in the
 * learner's own time zone, and the "why now" line at the place the tutor acts.
 * Pure functions on a fixed clock; fictional data only, no model calls.
 */
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { test } from "node:test";

registerHooks({
  resolve(specifier, context, next) {
    try {
      return next(specifier, context);
    } catch (e) {
      if (specifier.startsWith(".") && !specifier.endsWith(".ts")) return next(`${specifier}.ts`, context);
      throw e;
    }
  },
});

const { nextPracticeInZone, reviewWhyNow, scheduleState, slotLabel, whyNow } = await import(
  "../src/lib/scheduleControls.ts"
);

// Friday 27 Nov 2026, 10:00 in Shanghai (UTC+8) = 02:00 UTC.
const FRI_10 = Date.UTC(2026, 10, 27, 2, 0);
const SHANGHAI = "Asia/Shanghai";
const ALMATY = "Asia/Almaty";

const schedule = (over = {}) => ({
  enabled: true,
  reviewDays: [3, 5], // Wednesday, Friday
  time: "17:00",
  timezone: SHANGHAI,
  minutes: 10,
  maxPerWeek: 2,
  mode: "auto",
  updatedAt: "2026-11-01T00:00:00Z",
  ...over,
});

let n = 0;
const reviewLesson = ({ by = "schedule", slot, sent = true, done = true, state, createdAt = "2026-11-24T02:00:00Z" } = {}) => ({
  id: `l${++n}`,
  title: "Smart Review",
  createdAt,
  kind: "practice",
  review: { reason: "", skillIds: [], minutes: 10, by, ...(slot && { slot }), ...(state && { state }) },
  homework: {
    focus: "",
    sentAt: sent ? createdAt : undefined,
    exercises: [{ kind: "choose", title: "Pick", topic: "Past tense", rounds: [] }],
    results: done ? [{ kind: "choose", index: 0, topic: "Past tense", right: 1, total: 1, finishedAt: createdAt }] : [],
  },
});

// ---------------------------------------------------------------------------
// Pause and resume
// ---------------------------------------------------------------------------

test("a paused schedule says so first, in a warning tone", () => {
  const paused = scheduleState(schedule({ pausedAt: "2026-12-04T09:00:00Z" }));
  assert.equal(paused.kind, "paused");
  assert.equal(paused.paused, true);
  assert.equal(paused.tone, "warn");
  assert.match(paused.headline, /^Paused since 4 Dec$/);
  assert.match(paused.detail, /until you resume/);
});

test("resuming clears the pause without losing the rest of the schedule", () => {
  const resumed = scheduleState(schedule());
  assert.equal(resumed.kind, "running");
  assert.equal(resumed.paused, false);
  assert.equal(resumed.tone, "live");
  assert.match(resumed.detail, /learner's time zone/);
});

test("off, manual and no-day schedules each read differently", () => {
  assert.equal(scheduleState(undefined).kind, "off");
  assert.equal(scheduleState(schedule({ enabled: false })).kind, "off");
  assert.equal(scheduleState(schedule({ mode: "manual" })).kind, "manual");
  const noDays = scheduleState(schedule({ reviewDays: [] }));
  assert.equal(noDays.kind, "no_days");
  assert.equal(noDays.tone, "warn");
});

// ---------------------------------------------------------------------------
// The next practice, in the learner's own time zone
// ---------------------------------------------------------------------------

test("the next practice is worded in the learner's zone, with the zone named", () => {
  const next = nextPracticeInZone(schedule(), [], FRI_10);
  assert.ok(next);
  assert.equal(next.text, "Fri 27 Nov, 17:00");
  assert.equal(next.timezone, SHANGHAI);
  // 17:00 in Shanghai is 09:00 UTC.
  assert.equal(new Date(next.at).toISOString(), "2026-11-27T09:00:00.000Z");
});

test("the same wall clock in another zone is a different instant, and says so", () => {
  const next = nextPracticeInZone(schedule({ timezone: ALMATY }), [], FRI_10);
  assert.ok(next);
  // Same local wording - 17:00 on Friday - but Almaty is UTC+5, so 12:00 UTC.
  assert.equal(next.text, "Fri 27 Nov, 17:00");
  assert.equal(next.timezone, ALMATY);
  assert.equal(new Date(next.at).toISOString(), "2026-11-27T12:00:00.000Z");
});

test("no next practice is promised while paused, off or manual", () => {
  assert.equal(nextPracticeInZone(schedule({ pausedAt: "2026-12-04T09:00:00Z" }), [], FRI_10), null);
  assert.equal(nextPracticeInZone(schedule({ enabled: false }), [], FRI_10), null);
  assert.equal(nextPracticeInZone(schedule({ mode: "manual" }), [], FRI_10), null);
});

test("a waiting draft or an unfinished review holds the next practice back", () => {
  assert.equal(nextPracticeInZone(schedule(), [reviewLesson({ sent: false, done: false })], FRI_10), null);
  assert.equal(nextPracticeInZone(schedule(), [reviewLesson({ sent: true, done: false })], FRI_10), null);
});

test("a slot the weekly limit would skip is passed over, not promised", () => {
  const used = [
    reviewLesson({ createdAt: "2026-11-23T02:00:00Z" }),
    reviewLesson({ createdAt: "2026-11-24T02:00:00Z" }),
  ];
  const next = nextPracticeInZone(schedule(), used, FRI_10);
  // Both of this week's slots are used up; the next real one is the following week.
  assert.ok(next);
  assert.ok(next.at > Date.UTC(2026, 10, 29, 16, 0));
});

test("a slot label is the date and the schedule's time", () => {
  assert.equal(slotLabel("2026-11-25", schedule()), "Wed 25 Nov, 17:00");
  assert.equal(slotLabel("2026-11-25", schedule({ timezone: ALMATY })), "Wed 25 Nov, 17:00");
});

// ---------------------------------------------------------------------------
// Why now
// ---------------------------------------------------------------------------

test("why now: nothing open, the next practice is named with the zone and the week's use", () => {
  const why = whyNow(schedule(), [], FRI_10);
  assert.equal(why.tone, "accent");
  assert.match(why.text, /Next practice: Fri 27 Nov, 17:00 \(Asia\/Shanghai\)/);
  assert.match(why.text, /0 of 2 scheduled this week/);
});

test("why now: a draft waiting for the tutor is the reason, not a new review", () => {
  const why = whyNow(schedule(), [reviewLesson({ sent: false, done: false })], FRI_10);
  assert.equal(why.tone, "warn");
  assert.match(why.text, /Held back: a Smart Review is still waiting for you to check and send it/);
});

test("why now: an unfinished review holds the next one back", () => {
  const why = whyNow(schedule(), [reviewLesson({ sent: true, done: false })], FRI_10);
  assert.equal(why.tone, "warn");
  assert.match(why.text, /not finished yet/);
});

test("why now: the weekly limit is named when a slot is passed over", () => {
  const used = [
    reviewLesson({ createdAt: "2026-11-23T02:00:00Z" }),
    reviewLesson({ createdAt: "2026-11-24T02:00:00Z" }),
  ];
  const why = whyNow(schedule(), used, FRI_10);
  assert.equal(why.tone, "warn");
  assert.match(why.text, /passed over: already 2 this week/);
});

test("why now: pause and off are stated plainly", () => {
  assert.match(whyNow(schedule({ pausedAt: "2026-12-04T09:00:00Z" }), [], FRI_10).text, /nothing is due until you resume/);
  assert.match(whyNow(schedule({ enabled: false }), [], FRI_10).text, /schedule is off/);
});

test("a scheduled review says which slot it belongs to and what the queue recorded", () => {
  const lesson = reviewLesson({ slot: "2026-11-25" });
  const s = schedule({
    log: [
      {
        slot: "2026-11-25",
        at: "2026-11-25T09:00:00Z",
        outcome: "awaiting_approval",
        lessonId: lesson.id,
        reason: "Made from the newest results; waiting for you to check and send.",
      },
    ],
  });
  const why = reviewWhyNow(s, lesson);
  assert.equal(why.tone, "accent");
  assert.match(why.text, /^Wed 25 Nov, 17:00 slot \(Asia\/Shanghai\)\./);
  assert.match(why.text, /waiting for you to check and send/);
});

test("a hand-made review says so, and what the schedule is doing", () => {
  const why = reviewWhyNow(schedule(), reviewLesson({ by: "tutor" }));
  assert.equal(why.tone, "quiet");
  assert.match(why.text, /You made this by hand\. Schedule on\./);
});
