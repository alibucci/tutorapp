/**
 * Planned, shown and taught side by side (F10-T02 part 3, lessonDelivery.ts):
 * the plan as the lesson started, the slides that were on screen, and the
 * after-lesson check's verdict - three things, never one read as another. A
 * slide shown never makes a point taught; nothing reported means "not known",
 * never "not shown"; the slides are the version taught, not the card now.
 *
 * Fictional lessons only. No server, no model. Run with `npm test`.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { deliveryOf } from "../src/lib/lessonDelivery.ts";

const AT = "2026-12-05T10:00:00.000Z";
const slide = (id, title, activityId) => ({ id, title, ...(activityId && { activityId }) });
const START = {
  id: "rev-start",
  hash: "h-start",
  slides: [slide("s1", "Your weekend", "a-talk"), slide("s2", "New words", "a-words"), slide("s3", "Quick quiz", "a-quiz"), slide("s4", "Goodbye")],
};
const POINTS = [
  { text: "Say what they did at the weekend", ref: "o-1", kind: "objective" },
  { text: "Ask a friend about their weekend", ref: "o-2", kind: "objective" },
  { text: "Activity: Weekend quiz", ref: "a-quiz", kind: "activity" },
  { text: "went (go)", kind: "word" },
];
const BLUEPRINT = {
  version: 2,
  activities: [
    { id: "a-talk", objectives: ["o-1"] },
    { id: "a-words", objectives: ["o-1", "o-2"] },
    { id: "a-quiz", objectives: ["o-2"] },
  ],
};
const version = (hash, slides, teaching = "t1") => ({ at: AT, hash, teaching, slides });
const taughtFrom = (more = {}) => ({ at: AT, points: POINTS, words: ["went"], goal: "Talk about the weekend", blueprintVersion: 2, start: version("h-start", 4), ...more });

test("a lesson from before it kept what it was taught from has nothing to show", () => {
  assert.equal(deliveryOf({}, [START], BLUEPRINT), null);
});

test("planned, shown and taught are three things: a slide shown is not taught, a point taught with no slide is", () => {
  const d = deliveryOf(
    {
      taughtFrom: taughtFrom(),
      shown: [
        { id: "s1", at: AT, screen: "class" },
        { id: "s3", at: AT, screen: "tutor" },
      ],
      planCheck: { done: ["went (go)"], partial: [], missed: ["Activity: Weekend quiz"], unclear: [], byRef: { "o-1": "done", "o-2": "missed" }, at: AT },
    },
    [START],
    BLUEPRINT,
  );
  assert.equal(d.version.revisionId, "rev-start");
  assert.equal(d.shown, "recorded");
  assert.deepEqual(d.counts, { slides: 4, shown: 2, onClass: 1 });
  assert.deepEqual(
    d.slides.map((s) => `${s.n}:${s.seen}`),
    ["1:class", "2:no", "3:tutor", "4:no"],
  );
  const [o1, o2, quiz, went] = d.points;
  assert.deepEqual(o1.slides, { total: 2, shown: 1 }, "its activities' slides: talk and words");
  assert.equal(o1.taught, "done");
  assert.deepEqual(o2.slides, { total: 2, shown: 1 });
  assert.equal(o2.taught, "missed", "a slide for it was shown; the check says it was not reached");
  assert.deepEqual(quiz.slides, { total: 1, shown: 1 });
  assert.equal(quiz.taught, "missed", "shown is never taught");
  assert.equal(went.slides, undefined, "the plan does not say which slide teaches a word");
  assert.equal(went.taught, "done");
});

test("nothing reported is 'not known', never 'not shown'", () => {
  const d = deliveryOf({ taughtFrom: taughtFrom() }, [START], BLUEPRINT);
  assert.equal(d.shown, "unknown");
  assert.ok(d.slides.every((s) => s.seen === "unknown"));
  assert.deepEqual(d.counts, { slides: 4, shown: 0, onClass: 0 });
  assert.ok(d.points.every((p) => p.taught === "unchecked"), "no check yet");
});

test("taught without the app's slides: no version, nothing to say what was shown", () => {
  const from = taughtFrom();
  delete from.start;
  const d = deliveryOf({ taughtFrom: from, planCheck: { done: [], partial: [], missed: [], at: AT } }, [], BLUEPRINT);
  assert.equal(d.version, null);
  assert.equal(d.shown, "no_slides");
  assert.deepEqual(d.slides, []);
  assert.ok(d.points.every((p) => p.slides === undefined));
  assert.ok(d.points.every((p) => p.taught === "unclear"), "a point the check has no word on needs the tutor's word");
});

test("changed during the lesson: the slides it ended with, those taken out kept apart, and which change it was", () => {
  const END = { id: "rev-end", hash: "h-end", slides: [slide("s1", "Your weekend", "a-talk"), slide("s5", "Weekend game", "a-quiz"), slide("s3", "Quick quiz", "a-quiz")] };
  const look = deliveryOf({ taughtFrom: taughtFrom({ end: version("h-end", 3) }), shown: [{ id: "s2", at: AT, screen: "class" }, { id: "s5", at: AT, screen: "class" }] }, [END, START], BLUEPRINT);
  assert.equal(look.version.changed, "look");
  assert.deepEqual(look.version.end, { slides: 3, revisionId: "rev-end" });
  assert.deepEqual(
    look.slides.map((s) => `${s.n}:${s.id}:${s.seen}${s.removed ? ":removed" : ""}`),
    ["1:s1:no", "2:s5:class", "3:s3:no", "0:s2:class:removed", "0:s4:no:removed"],
  );
  assert.deepEqual(look.counts, { slides: 3, shown: 1, onClass: 1 }, "counted against the slides it ended with");
  assert.deepEqual(look.points[2].slides, { total: 2, shown: 1 }, "the quiz's slides as it ended");
  const teaching = deliveryOf({ taughtFrom: taughtFrom({ end: version("h-end", 3, "t2") }) }, [END, START], BLUEPRINT);
  assert.equal(teaching.version.changed, "teaching");
});

test("an objective's slides only from the plan as taught: edited since, it does not say", () => {
  const d = deliveryOf({ taughtFrom: taughtFrom(), shown: [] }, [START], { ...BLUEPRINT, version: 3 });
  assert.equal(d.points[0].slides, undefined);
  assert.deepEqual(d.points[2].slides, { total: 1, shown: 0 }, "an activity's own slides still say");
});

test("a version no longer kept: the counts stay, no link", () => {
  const d = deliveryOf({ taughtFrom: taughtFrom(), shown: [{ id: "s1", at: AT, screen: "class" }] }, [], BLUEPRINT);
  assert.equal(d.version.revisionId, undefined);
  assert.equal(d.version.slides, 4);
  assert.deepEqual(d.slides, []);
});
