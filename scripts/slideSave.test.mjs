/**
 * Saving slides from the tutor's editor (slideSave.ts, the card PATCH): a
 * save without changes leaves every slide exactly as stored, a layout chosen
 * by the tutor and the drawn icons are kept, and what only the server sets
 * (the story picture, the plan activity, the picture prompt, drawn pictures)
 * is never taken from the editor.
 *
 * Fictional lessons only. Run with `npm test`.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { cleanSlide } from "../src/lib/lessonPlan.ts";
import { SlideIn, savedSlides } from "../src/lib/slideSave.ts";

const ctx = { topic: "Planning a weekend", now: "2026-12-04T10:00:00.000Z" };

const quiz = {
  kind: "choose",
  title: "Weekend quiz",
  rounds: [
    { sentence: "Yesterday I ___ to the park.", options: ["went", "go", "goes"], answer: 0, why: "Yesterday is over: went." },
    { sentence: "Last night we ___ a film.", options: ["see", "saw", "sees"], answer: 1, why: "Last night is over: saw." },
  ],
};

/** A lesson as it is stored after a build: ids, icons, a story picture, a drawn one, a quiz. */
function stored() {
  const made = (id, raw, extra = {}) => ({ id, ...cleanSlide(raw, { topic: ctx.topic, activity: { objectives: ["o-1"], practice: "recall" } }), ...extra });
  return [
    made("s1", { part: "warmup", title: "Your weekend", text: "What did you do?", icon: "calendar" }, { activityId: "a1", picture: "a park in autumn" }),
    made("s2", { part: "activity", layout: "vocab", title: "Words", terms: [{ word: "court", meaning: "where you play" }], icon: "users" }, { activityId: "a1" }),
    made("s3", { part: "activity", layout: "concept", title: "Past simple", points: ["went", "saw", "played"], variant: "steps", icon: "book-open" }, {
      activityId: "a2",
      editedAt: "2026-12-03T09:00:00.000Z",
    }),
    made("s4", { part: "story", title: "Noah builds the ark" }, { art: "stories/noah-1.webp" }),
    made("s5", { part: "activity", title: "Draw it", text: "Look at the picture." }, { image: "own-1.png", imageCredit: { name: "Jane", sourceUrl: "https://pixabay.com/photos/1" } }),
    made("s6", { part: "check", layout: "check", title: "Quick quiz", exercise: quiz }, { activityId: "a2" }),
  ];
}

/** What the editor sends for these slides: every field it holds, minus its own key, through JSON. */
function sent(slides) {
  const drafts = slides.map((s) => ({ ...s, key: s.id }));
  const body = JSON.parse(JSON.stringify(drafts.map((d) => Object.fromEntries(Object.entries(d).filter(([k]) => k !== "key" && k !== "editedAt")))));
  return body.map((s) => SlideIn.parse(s));
}

test("the stored slides are what a build makes: icons, a chosen layout, a story picture, a quiz", () => {
  const s = stored();
  assert.equal(s.filter((x) => x.icon).length, 3);
  assert.equal(s[2].variant, "steps");
  assert.equal(s[3].art, "stories/noah-1.webp");
  assert.ok(s[5].check?.id);
});

test("saving a lesson unchanged keeps every slide exactly as it was", () => {
  const before = stored();
  const after = savedSlides(before, sent(before), ctx);
  assert.deepEqual(after, before);
  assert.equal(after.filter((s) => s.editedAt).length, 1, "only the slide the tutor really changed");
});

test("a layout chosen in the editor is kept, and only that slide counts as changed", () => {
  const before = stored();
  const body = sent(before);
  body[1] = { ...body[1], variant: "rows" };
  const after = savedSlides(before, body, ctx);
  assert.equal(after[1].variant, "rows");
  assert.equal(after[1].icon, "users");
  assert.equal(after[1].editedAt, ctx.now);
  assert.deepEqual(after.filter((s, i) => i !== 1), before.filter((s, i) => i !== 1));
});

test("a story's picture stays when its words are changed", () => {
  const before = stored();
  const body = sent(before);
  body[3] = { ...body[3], title: "Noah builds a big boat" };
  const after = savedSlides(before, body, ctx);
  assert.equal(after[3].art, "stories/noah-1.webp");
  assert.equal(after[3].title, "Noah builds a big boat");
});

test("what only the server sets is never taken from the editor", () => {
  const before = stored();
  const body = sent(before).map((s) => ({ ...s, art: "../../secret.png", activityId: "a9", picture: "a brand logo", image: "someone-else.png" }));
  const after = savedSlides(before, body.map((s) => SlideIn.parse(s)), ctx);
  assert.deepEqual(after, before);
  // A new slide gets nothing it was not given by the server.
  const added = savedSlides(before, [...sent(before), SlideIn.parse({ part: "activity", title: "New slide", art: "x.png", image: "own-1.png", icon: "not-an-icon" })], ctx);
  const fresh = added.at(-1);
  assert.equal(fresh.art, undefined);
  assert.equal(fresh.icon, undefined);
  assert.equal(fresh.image, "own-1.png", "a picture this lesson already has may be reused");
  assert.equal(fresh.editedAt, ctx.now);
});

test("a changed quiz keeps its id and goes one version up", () => {
  const before = stored();
  const body = sent(before);
  const exercise = { ...before[5].check.exercise, title: "Harder quiz" };
  body[5] = { ...body[5], check: { exercise } };
  const after = savedSlides(before, body, ctx);
  assert.equal(after[5].check.id, before[5].check.id);
  assert.equal(after[5].check.version, before[5].check.version + 1);
});

test("a photo's credit travels with it, and goes when the image goes (H331 #3)", () => {
  const before = stored();
  // Editing a slide's text must not drop its own photo's credit.
  const body = sent(before);
  body[4] = { ...body[4], title: "Draw it now" };
  const after = savedSlides(before, body, ctx);
  assert.equal(after[4].image, "own-1.png");
  assert.deepEqual(after[4].imageCredit, before[4].imageCredit, "the credit stayed with its own unchanged image");

  // A new slide reusing another slide's existing image picks up that image's own credit.
  const reused = savedSlides(before, [...sent(before), SlideIn.parse({ part: "activity", title: "Also drawn", image: "own-1.png" })], ctx);
  const fresh = reused.at(-1);
  assert.equal(fresh.image, "own-1.png");
  assert.deepEqual(fresh.imageCredit, before[4].imageCredit, "credit follows the image it actually belongs to, not the new slide's own history");

  // The image is cleared: the credit must not survive on its own.
  const cleared = savedSlides(before, body.map((s, i) => (i === 4 ? { ...s, removeImage: true } : s)), ctx);
  assert.equal(cleared[4].image, undefined);
  assert.equal(cleared[4].imageCredit, undefined, "no image left, so no credit for one");
});
