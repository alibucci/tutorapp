/**
 * The child's own screens (F15-T04): one child's link or sign-in never opens
 * another child's homework; the game in the browser is handed only what
 * playing needs; private links are kept out of search engines and referrers;
 * a link that opens nothing says so kindly without saying why; and the game
 * screens keep the keyboard and screen-reader basics. Fictional learners
 * only. Run with `npm test`.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { homeworkViewer, unavailableReason } from "../src/lib/accessRules.ts";
import { forChildGame } from "../src/lib/familyView.ts";
import { GAME_STYLES, PLAIN_STYLE, contrast, onGround } from "../src/lib/gameStyles.ts";
import { resultScore } from "../src/lib/homework.ts";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (file) => readFileSync(path.join(ROOT, file), "utf8");
const AT = "2026-12-01T10:00:00.000Z";

const child = (id, over = {}) => ({
  id,
  tutorId: "tutor-a",
  name: `TEST ${id}`,
  createdAt: AT,
  studentKey: `${id}-child-key`,
  parentKey: `${id}-parent-key`,
  skills: [],
  ...over,
});
const lessonOf = (studentId, homework) => ({
  id: `lesson-${studentId}`,
  title: "Animals",
  studentId,
  mode: "online",
  language: "en-US",
  capture: "both",
  createdAt: AT,
  interruptions: [],
  transcript: [],
  homework,
});
const sent = { focus: "", sentAt: AT, exercises: [{ kind: "choose", title: "t", topic: "t", rounds: [] }] };

// ---------------------------------------------------------------------------
// One child's way in opens only that child's homework
// ---------------------------------------------------------------------------

test("another child's link, sign-in or parent link never opens this child's homework", () => {
  const robin = child("robin");
  const sam = child("sam");
  const lesson = lessonOf("sam", sent);
  const asks = (extra) => homeworkViewer({ lesson, student: sam, staff: null, familyId: null, key: null, ...extra });
  assert.equal(asks({ key: sam.studentKey }), "child");
  assert.equal(asks({ key: robin.studentKey }), null);
  assert.equal(asks({ key: robin.parentKey }), null);
  assert.equal(asks({ familyId: robin.id }), null);
  // A signed-in family holding another child's link still only gets its own child.
  assert.equal(asks({ familyId: robin.id, key: robin.studentKey }), null);
  // No key at all, or an empty one, opens nothing.
  assert.equal(asks({ key: "" }), null);
  assert.equal(asks({}), null);
});

test("a replaced link stops working; the new one works", () => {
  const before = child("sam");
  const after = child("sam", { studentKey: "sam-new-key", parentKey: "sam-new-parent" });
  const lesson = lessonOf("sam", sent);
  assert.equal(homeworkViewer({ lesson, student: after, staff: null, familyId: null, key: before.studentKey }), null);
  assert.equal(homeworkViewer({ lesson, student: after, staff: null, familyId: null, key: "sam-new-key" }), "child");
});

test("the kind 'not open now' message is only for the child it is for", () => {
  const robin = child("robin");
  const sam = child("sam");
  const takenBack = lessonOf("sam", { focus: "", takenBackAt: AT, exercises: [] });
  const asks = (who) => unavailableReason({ lesson: takenBack, student: sam, familyId: null, key: null, ...who });
  assert.equal(asks({ key: sam.studentKey }), "taken_back");
  assert.equal(asks({ key: robin.studentKey }), null);
  assert.equal(asks({ familyId: robin.id }), null);
  assert.equal(asks({ key: sam.parentKey }), null);
});

// ---------------------------------------------------------------------------
// What the game in the browser is handed
// ---------------------------------------------------------------------------

const homework = {
  focus: "Past tense",
  sentAt: AT,
  exercises: [
    {
      kind: "choose",
      title: "Pick the word",
      topic: "past tense",
      skillIds: ["sk-past"],
      edited: AT,
      rounds: [{ sentence: "I ___ home.", options: ["go", "went"], answer: 1, why: "It happened yesterday." }],
    },
    {
      kind: "kindness",
      title: "What would you do?",
      topic: "sharing",
      skillIds: ["sk-share"],
      rounds: [{ situation: "A friend has no pencil.", options: ["Lend one", "Ask the teacher"], best: 0, why: "Sharing helps." }],
    },
  ],
  results: [
    {
      kind: "choose",
      index: 0,
      topic: "past tense",
      right: 1,
      total: 1,
      finishedAt: AT,
      rounds: [{ asked: "I ___ home.", answered: "went", right: true }],
    },
    {
      kind: "kindness",
      index: 1,
      topic: "sharing",
      right: 0,
      total: 0,
      finishedAt: AT,
      rounds: [{ asked: "A friend has no pencil.", answered: "Ask the teacher", right: true, kindest: false }],
    },
  ],
};

test("the game is handed no skill ids, no edit dates and no 'kindest' mark", () => {
  const game = forChildGame(homework);
  const text = JSON.stringify(game);
  assert.doesNotMatch(text, /skillIds|sk-past|sk-share|edited|kindest/);
});

test("the game still has everything it plays with, and the scores are the same", () => {
  const game = forChildGame(homework);
  assert.equal(game.exercises.length, 2);
  assert.deepEqual(game.exercises[0].rounds, homework.exercises[0].rounds);
  assert.equal(game.exercises[1].rounds[0].best, 0, "the kindness game shows one more idea after any pick");
  for (const [i, r] of game.results.entries()) {
    assert.deepEqual(resultScore(r), resultScore(homework.results[i]));
    assert.equal(r.index, homework.results[i].index);
  }
  // The record itself is untouched.
  assert.deepEqual(homework.exercises[0].skillIds, ["sk-past"]);
  assert.equal(homework.results[1].rounds[0].kindest, false);
});

test("homework with nothing played yet gives no results, not an empty guess", () => {
  const game = forChildGame({ exercises: homework.exercises });
  assert.equal(game.results, undefined);
  assert.deepEqual(forChildGame({}), {});
});

test("the quest page hands the game the child's copy, never the record's games or results", () => {
  const src = read("src/components/QuestPage.tsx");
  assert.match(src, /forChildGame\(homework\)/);
  assert.match(src, /exercises=\{game\.exercises\}/);
  assert.match(src, /results=\{game\.results\}/);
  assert.doesNotMatch(src, /exercises=\{homework\.exercises\}|results=\{homework\.results\}/);
});

// ---------------------------------------------------------------------------
// Private links and pages that open nothing
// ---------------------------------------------------------------------------

test("family pages and private links ask search engines to stay out and send no address to other sites", () => {
  for (const file of ["src/app/(guest)/layout.tsx", "src/app/(family)/layout.tsx"]) {
    const src = read(file);
    assert.match(src, /robots: \{ index: false, follow: false \}/, file);
    assert.match(src, /referrer: "same-origin"/, file);
  }
});

test("a link or homework that opens nothing says so kindly, the same words whatever the reason", () => {
  for (const file of ["src/app/(guest)/s/[key]/not-found.tsx", "src/app/(family)/me/not-found.tsx"]) {
    const src = read(file);
    assert.match(src, /This page can&rsquo;t be opened/, file);
    // Nothing from the request: no params, no lookups, nothing that could tell
    // a stranger whether a link or a homework exists.
    assert.doesNotMatch(src, /params|await|getStudent|getLesson/, file);
  }
});

// ---------------------------------------------------------------------------
// Keyboard and screen-reader basics on the game screens
// ---------------------------------------------------------------------------

test("every game screen's title is a heading, never a plain paragraph", () => {
  for (const file of ["src/components/HomeworkGame.tsx", "src/components/PracticeGame.tsx"]) {
    assert.doesNotMatch(read(file), /<p className="game-title/, file);
  }
  assert.match(read("src/components/PracticeGame.tsx"), /<h1 ref=\{ref\} tabIndex=\{-1\} className="game-title/);
  assert.match(read("src/components/HomeworkGame.tsx"), /<h1 ref=\{ref\} id=\{id\} tabIndex=\{-1\}/);
});

test("a right-or-wrong answer is a place focus moves to, in every game", () => {
  const src = read("src/components/PracticeGame.tsx");
  assert.doesNotMatch(src, /<div className=\{?[`"]game-verdict/);
  assert.ok((src.match(/<VerdictBox className=/g) ?? []).length >= 4);
});

test("arrow-only buttons, answer boxes and the progress bar have names a screen reader can say", () => {
  const src = read("src/components/HomeworkGame.tsx");
  // Each button whose only text is an arrow: its opening tag is the last "<button" before it.
  const arrows = [...src.matchAll(/←\s*<\/button>/g)].map((m) => src.slice(src.lastIndexOf("<button", m.index), m.index));
  assert.ok(arrows.length >= 3);
  for (const b of arrows) assert.match(b, /aria-label="Back"/);
  assert.match(src, /aria-labelledby=\{promptId\}/);
  assert.match(src, /aria-label=\{`Adjective \$\{i \+ 1\}`\}/);
  assert.match(src, /role="progressbar"/);
  assert.match(src, /aria-current=\{step === i \+ 1 \? "step" : undefined\}/);
});

test("text straight on a game's background reads on every look; the themed looks keep their colours", () => {
  for (const style of [...GAME_STYLES, PLAIN_STYLE]) {
    const p = style.palette;
    const on = onGround(p);
    assert.ok(contrast(on, p.ground) >= 4.5, `${style.id}: ${on} on ${p.ground}`);
    // Dark-background themes are unchanged; only a light background swaps to the ink.
    if (contrast(p.panel, p.ground) >= 4.5) assert.equal(on, p.panel, style.id);
  }
  // The calm look: white on a pale grey was unreadable; the ink is used instead.
  assert.equal(onGround(PLAIN_STYLE.palette), PLAIN_STYLE.palette.ink);
  // A made-up theme with a pale background and pale ink still gets readable text.
  assert.equal(onGround({ ground: "#f4f4f4", panel: "#ffffff", ink: "#dddddd", accent: "#1f6f5c", accentInk: "#ffffff" }), "#111111");
});
