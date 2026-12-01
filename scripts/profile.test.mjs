/**
 * The student profile as it is stored (profile.ts): quick to create, filled
 * in later, never wiped by a form that did not know a field, and the parents'
 * requirement kept in one place. Fictional learners only. Run with `npm test`.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  PROFILE_MAX,
  legacyPlanWishes,
  mergeProfileForm,
  readParentWish,
  readProfile,
  stampProfile,
} from "../src/lib/profile.ts";

// ------------------------------------------------------------ creating and checking

test("a name-only student has an empty profile: unknown stays unknown", () => {
  assert.deepEqual(readProfile({}), {});
  // Empty boxes are left out, never stored as "" or as a default.
  assert.deepEqual(
    readProfile({ level: "", goal: "", nativeLanguage: "", interests: "  ", background: "", tutorNotes: "" }),
    {},
  );
});

test("a full profile keeps every field, trimmed", () => {
  assert.deepEqual(
    readProfile({
      age: 9,
      level: "elementary",
      goal: "speaking",
      about: " Lives by the sea ",
      nativeLanguage: " Mandarin ",
      interests: "chess, rockets",
      background: "Year 4, two years of English",
      tutorNotes: "Shy at first",
    }),
    {
      age: 9,
      level: "elementary",
      goal: "speaking",
      about: "Lives by the sea",
      nativeLanguage: "Mandarin",
      interests: "chess, rockets",
      background: "Year 4, two years of English",
      tutorNotes: "Shy at first",
    },
  );
});

test("long text is cut at the limits, and a made-up level is refused", () => {
  const long = readProfile({
    nativeLanguage: "x".repeat(500),
    interests: "x".repeat(500),
    background: "x".repeat(500),
    tutorNotes: "x".repeat(5000),
  });
  for (const [key, max] of Object.entries(PROFILE_MAX)) assert.equal(long[key].length, max, key);
  assert.equal(readProfile({ level: "genius" }), null);
  // Wrong types are ignored, as for the older fields.
  assert.deepEqual(readProfile({ interests: 42, tutorNotes: ["a"] }), {});
  // Who changed it last is the server's to say, never the form's.
  assert.deepEqual(readProfile({ changed: { at: "2020-01-01", by: "someone" } }), {});
});

// ------------------------------------------------------------ editing later

const saved = {
  age: 9,
  shortTasks: true,
  parentWish: "more speaking",
  nativeLanguage: "Polish",
  interests: "chess",
  background: "Year 4",
  tutorNotes: "shy at first",
  learning: { avoid: "spiders" },
};

test("a form opened before the new fields existed does not wipe them", () => {
  const sent = { age: 10 };
  const next = mergeProfileForm(readProfile(sent), sent, saved);
  assert.deepEqual(next, {
    age: 10,
    parentWish: "more speaking",
    nativeLanguage: "Polish",
    interests: "chess",
    background: "Year 4",
    tutorNotes: "shy at first",
    learning: { avoid: "spiders" },
  });
});

test("a form that sends a field empty clears it; the programme is never the form's", () => {
  const sent = { age: 9, interests: "", tutorNotes: "", nativeLanguage: "Polish", background: "Year 5" };
  const next = mergeProfileForm(readProfile(sent), sent, saved);
  assert.equal(next.interests, undefined);
  assert.equal(next.tutorNotes, undefined);
  assert.equal(next.background, "Year 5");
  assert.equal(next.parentWish, "more speaking");
  assert.deepEqual(next.learning, { avoid: "spiders" });
  // The profile form replaces the rest whole, as before: an unticked box is off.
  assert.equal(next.shortTasks, undefined);
});

test("enriching a learner with no profile yet works from nothing", () => {
  const sent = { interests: "drawing" };
  assert.deepEqual(mergeProfileForm(readProfile(sent), sent, undefined), { interests: "drawing" });
});

test("every save is stamped with when and by whom", () => {
  const stamped = stampProfile({ age: 9 }, "tutor-1", "2026-12-01T10:00:00.000Z");
  assert.deepEqual(stamped, { age: 9, changed: { at: "2026-12-01T10:00:00.000Z", by: "tutor-1" } });
  // A new stamp replaces the old one.
  assert.equal(stampProfile(stamped, "superadmin").changed.by, "superadmin");
});

// ------------------------------------------------------------ one place for the parents' requirement

test("the parents' requirement is read trimmed; empty clears it", () => {
  assert.equal(readParentWish("  more reading "), "more reading");
  assert.equal(readParentWish("   "), undefined);
  assert.equal(readParentWish(5), undefined);
  assert.equal(readParentWish("x".repeat(500)).length, 200);
});

test("an old plan's note is read only while no child's profile has the requirement", () => {
  assert.equal(legacyPlanWishes(" ready for school ", [{ age: 8 }, undefined]), "ready for school");
  assert.equal(legacyPlanWishes("ready for school", [{ age: 8 }, { parentWish: "more speaking" }]), undefined);
  assert.equal(legacyPlanWishes(undefined, [{}]), undefined);
  assert.equal(legacyPlanWishes("  ", [{}]), undefined);
});
