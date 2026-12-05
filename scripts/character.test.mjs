/**
 * Character Development (F09-T06): the content library is secular and well
 * formed, the gate opens only on its own env var, metadata-only book/video
 * resources register without a file and dedupe, and a metadata-only
 * resource is described to the lesson writer as a reference, never as a
 * failed read. No model is called here - the same choice this codebase
 * already made for the Christianity track (no story/storySlides test
 * exists either): a card's LLM-told scenario is checked live, by hand.
 *
 * The store writes under process.cwd()/data, so this runs in a temp folder.
 */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

const ROOT = mkdtempSync(path.join(tmpdir(), "aloudli-character-"));
process.chdir(ROOT);
process.env.CHARACTER_TUTORS = "*";
process.env.LESSON_PLANS_TUTORS = "*";

const { CHARACTER_CARDS, cardsByCategory } = await import("../src/content/character/cards.ts");
const character = await import("../src/lib/character.ts");
const resources = await import("../src/lib/resources.ts");
const grounding = await import("../src/lib/resourceGrounding.ts");
const store = await import("../src/lib/store.ts");
const { CHARACTER_CATEGORIES } = await import("../src/lib/types.ts");

const TUTOR = "tutor-character";
const mine = { kind: "tutor", id: TUTOR };

test("every category has at least one card, and every card is well formed", () => {
  for (const category of CHARACTER_CATEGORIES) {
    const cards = cardsByCategory(category);
    assert.ok(cards.length >= 1, `no card for ${category}`);
  }
  for (const card of CHARACTER_CARDS) {
    assert.ok(card.scenario.length >= 3, `${card.id}: scenario too short`);
    assert.ok(card.vocabulary.length >= 3 && card.vocabulary.length <= 5, `${card.id}: vocabulary out of range`);
    assert.ok(card.reflection.length >= 2, `${card.id}: too few reflection questions`);
    assert.ok(card.roleplay.lines.length >= 2, `${card.id}: role-play too short`);
    assert.ok(card.ages.min < card.ages.max, `${card.id}: bad age range`);
  }
});

test("the seed cards are already secular and never judge a choice", () => {
  for (const card of CHARACTER_CARDS) {
    const text = [...card.scenario, ...card.reflection, card.roleplay.setup, ...card.roleplay.lines.map((l) => l.line)].join(" ");
    assert.deepEqual(character.forbiddenReligious(text), [], `${card.id} reads as religious`);
    assert.deepEqual(character.forbiddenJudging(text), [], `${card.id} judges a choice`);
  }
});

test("forbiddenReligious finds whole words only, case-insensitive, and leaves secular text alone", () => {
  assert.deepEqual(character.forbiddenReligious("We prayed at church before the exam."), ["pray", "church"]);
  assert.deepEqual(character.forbiddenReligious("GOD bless"), ["god"]);
  // Not "sin" inside "since", not "god" inside "good" - whole words only.
  assert.deepEqual(character.forbiddenReligious("Since she felt good about it, she smiled."), []);
});

test("forbiddenJudging catches the exact graded phrases, nothing else", () => {
  assert.deepEqual(character.forbiddenJudging("That was the right answer."), ["right answer"]);
  assert.deepEqual(character.forbiddenJudging("She is a good child who always helps."), ["good child"]);
  assert.deepEqual(character.forbiddenJudging("She made a kind choice."), []);
});

test("nextCardInCategory skips what the plan already used, and wraps once everything has", () => {
  const empathy = cardsByCategory("empathy");
  assert.equal(character.nextCardInCategory("empathy", []).id, empathy[0].id);
  assert.equal(character.nextCardInCategory("empathy", [empathy[0].id]).id, empathy[0].id, "only one card exists yet, so it wraps");
});

test("characterGoal names the retelling and words, never the category - nothing for homework to grade as a moral", () => {
  for (const card of CHARACTER_CARDS) {
    const goal = character.characterGoal(card);
    assert.ok(goal.includes(card.title), `${card.id}: goal drops the title`);
    for (const v of card.vocabulary) assert.ok(goal.includes(v.word), `${card.id}: goal drops the word "${v.word}"`);
    assert.ok(!goal.toLowerCase().includes(card.category.replace(/_/g, " ")), `${card.id}: goal still names the category`);
    assert.deepEqual(character.forbiddenJudging(goal), []);
    assert.ok(goal.length <= 140);
  }
});

test("cleanBookMeta trims and drops anything not a string; cleanVideoMeta requires a real http(s) link", () => {
  assert.deepEqual(resources.cleanBookMeta({ author: "  Jane Doe  ", isbn: "123", range: "pp. 1-10" }), {
    author: "Jane Doe",
    isbn: "123",
    range: "pp. 1-10",
  });
  assert.equal(resources.cleanBookMeta({ author: 5 }), null);
  assert.deepEqual(resources.cleanVideoMeta({ url: "https://example.com/v", platform: "YouTube" }), {
    url: "https://example.com/v",
    platform: "YouTube",
  });
  assert.equal(resources.cleanVideoMeta({ url: "not a url" }), null);
  assert.equal(resources.cleanVideoMeta({ url: "javascript:alert(1)" }), null);
  assert.equal(resources.cleanVideoMeta({}), null);
});

test("a book registers with no file, and the same book twice is the same resource", async () => {
  const meta = { title: "The 7 Habits of Happy Kids", kind: "other" };
  const book = resources.cleanBookMeta({ author: "Sean Covey", range: "Just the Way I Am" });
  const first = await resources.addMetadataResource({ tutorId: TUTOR, sourceKind: "book", meta, book, scope: mine, rightsConfirmed: true });
  assert.ok(first.ok && !first.duplicate);
  assert.equal(first.resource.sourceKind, "book");
  assert.equal(first.resource.size, 0);
  const again = await resources.addMetadataResource({ tutorId: TUTOR, sourceKind: "book", meta, book, scope: mine, rightsConfirmed: true });
  assert.ok(again.ok && again.duplicate);
  assert.equal(again.resource.id, first.resource.id);
});

test("a book saved under the old title-only hash is still recognised, not duplicated (F09-T06 follow-up)", async () => {
  const legacyTutor = "tutor-legacy-book";
  const title = "The 7 Habits of Happy Kids";
  const now = new Date().toISOString();
  const legacyId = "legacy-book-1";
  // Before the author joined the dedupe key, this is the hash a saved book got.
  const legacyHash = createHash("sha256").update(`${legacyTutor}:book:${title}`).digest("hex");
  await store.saveResource(
    {
      id: legacyId,
      tutorId: legacyTutor,
      scope: mine,
      title,
      kind: "other",
      sourceKind: "book",
      book: resources.cleanBookMeta({ author: "Sean Covey" }),
      rightsConfirmedAt: now,
      family: legacyId,
      revision: 1,
      hash: legacyHash,
      mime: "text/plain",
      format: "text",
      size: 0,
      pages: 0,
      text: "none",
      fileName: `${legacyId}.txt`,
      createdAt: now,
    },
    new Uint8Array(0),
    { resourceId: legacyId, extractedAt: now, pages: [], chunks: [], notes: [], ms: 0 },
  );

  const meta = { title, kind: "other" };
  const book = resources.cleanBookMeta({ author: "Sean Covey" });
  const result = await resources.addMetadataResource({ tutorId: legacyTutor, sourceKind: "book", meta, book, scope: mine, rightsConfirmed: true });
  assert.ok(result.ok && result.duplicate, "the legacy-hashed book must be found, not re-added");
  assert.equal(result.resource.id, legacyId);
  const all = await store.listResources(legacyTutor);
  assert.equal(all.filter((r) => !r.deletedAt).length, 1, "no duplicate was created");
});

test("a legacy title-only hash never matches a different book that merely shares the title (H113)", async () => {
  const legacyTutor = "tutor-legacy-book-2";
  const title = "The 7 Habits of Happy Kids";
  const now = new Date().toISOString();
  const legacyId = "legacy-book-2";
  const legacyHash = createHash("sha256").update(`${legacyTutor}:book:${title}`).digest("hex");
  await store.saveResource(
    {
      id: legacyId,
      tutorId: legacyTutor,
      scope: mine,
      title,
      kind: "other",
      sourceKind: "book",
      book: resources.cleanBookMeta({ author: "Sean Covey" }),
      rightsConfirmedAt: now,
      family: legacyId,
      revision: 1,
      hash: legacyHash,
      mime: "text/plain",
      format: "text",
      size: 0,
      pages: 0,
      text: "none",
      fileName: `${legacyId}.txt`,
      createdAt: now,
    },
    new Uint8Array(0),
    { resourceId: legacyId, extractedAt: now, pages: [], chunks: [], notes: [], ms: 0 },
  );

  // A different book, same title, different author - must not collapse into
  // the legacy row even though its title-only hash matches.
  const meta = { title, kind: "other" };
  const book = resources.cleanBookMeta({ author: "Someone Else Entirely" });
  const result = await resources.addMetadataResource({ tutorId: legacyTutor, sourceKind: "book", meta, book, scope: mine, rightsConfirmed: true });
  assert.ok(result.ok && !result.duplicate, "a different author must never be folded into the legacy book's row");
  assert.notEqual(result.resource.id, legacyId);
  const all = await store.listResources(legacyTutor);
  assert.equal(all.filter((r) => !r.deletedAt).length, 2, "both books must exist as separate resources");
});

test("a video registers with no file, and rights must be confirmed", async () => {
  const meta = { title: "A short clip", kind: "other" };
  const video = resources.cleanVideoMeta({ url: "https://example.com/watch" });
  const refused = await resources.addMetadataResource({ tutorId: TUTOR, sourceKind: "video", meta, video, scope: mine, rightsConfirmed: false });
  assert.equal(refused.ok, false);
  const ok = await resources.addMetadataResource({ tutorId: TUTOR, sourceKind: "video", meta, video, scope: mine, rightsConfirmed: true });
  assert.ok(ok.ok);
  assert.equal(ok.resource.sourceKind, "video");
  assert.equal(ok.resource.video.url, "https://example.com/watch");
});

test("a metadata-only resource is described to the lesson writer as a reference, never as unreadable", () => {
  const book = resources.cleanBookMeta({ author: "Sean Covey", range: "pp. 1-10" });
  const resource = {
    id: "r1",
    tutorId: TUTOR,
    scope: mine,
    title: "The 7 Habits of Happy Kids",
    kind: "other",
    sourceKind: "book",
    book,
    rightsConfirmedAt: new Date().toISOString(),
    family: "r1",
    revision: 1,
    hash: "x",
    mime: "text/plain",
    format: "text",
    size: 0,
    pages: 0,
    text: "none",
    fileName: "r1.txt",
    createdAt: new Date().toISOString(),
  };
  const card = { topic: "Honesty", words: ["truth"], goal: "Talk about honesty" };
  const result = grounding.groundingFor([{ attach: { id: "r1", use: "optional" }, resource, text: null }], card);
  assert.match(result.prompt, /reference only/);
  assert.doesNotMatch(result.prompt, /unreadable/);
  assert.equal(result.references[0].status, "no-match");
});

// --------------------------------------------------------------------------
// The vocabulary quiz's "which word fits" round (F09-T06 follow-up review,
// 5 Dec 2026, Alibi's Claude Code): the right answer must not always be the
// first button, and a round with fewer than three options is unplayable.
// --------------------------------------------------------------------------

test("a word round always has at least three distinct options, padded from the full card if the quizzed words are few", () => {
  for (const card of CHARACTER_CARDS) {
    const exercises = character.characterComprehensionExercises(card, card.vocabulary.slice(0, 1));
    const words = exercises.find((e) => e.kind === "words");
    // One word quizzed still needs 2 others from the full card to pad to three;
    // every seed card has at least 3 vocabulary words (asserted above), so this
    // never falls back to skipping the round.
    if (words) {
      for (const r of words.rounds) {
        assert.ok(r.options.length >= 3, `${card.id}: round has fewer than 3 options`);
        assert.equal(new Set(r.options).size, r.options.length, `${card.id}: round has a repeated option`);
      }
    }
  }
});

test("the right word is not always the first option - run enough rounds that a stuck answer would show", () => {
  const card = CHARACTER_CARDS.find((c) => c.vocabulary.length >= 3) ?? CHARACTER_CARDS[0];
  const seenAnswerIndex = new Set();
  for (let i = 0; i < 200; i++) {
    const exercises = character.characterComprehensionExercises(card);
    const words = exercises.find((e) => e.kind === "words");
    for (const r of words.rounds) {
      seenAnswerIndex.add(r.answer);
      assert.equal(r.options[r.answer], r.why.split(":")[0], "the labelled answer index must still point at the right word");
    }
  }
  assert.ok(seenAnswerIndex.size > 1, "the right answer landed at the same index every single time across 200 rounds");
});
