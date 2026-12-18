/**
 * Lesson generation (F04-T03, T05, T06): the slide components cleaned per
 * layout, a bad component falling back to a plain slide, check ids and
 * versions kept through merges and rebuilds, the new lesson checks, the slide
 * count following the plan, the theme the card editor sends, check slides
 * printed as worksheets, and a build that recovers one bad slide and counts
 * what it took. DeepSeek is replaced by a stub: no model is called, no key
 * is needed, every learner is fictional. Run with `npm test`.
 */
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import {
  activitySlides,
  buildMaterials,
  carryChecks,
  checkMode,
  cleanExercise,
  cleanSlide,
  cleanSlideReport,
  mergeKept,
  recoveryNote,
  slideBudget,
  voiceFor,
} from "../src/lib/lessonPlan.ts";
import { checkComponents, checkLesson, wrongOrder } from "../src/lib/lessonCheck.ts";
import { checkSheet, exerciseProblems, readTheme, sheetsToPrint, voiceBandOf as bandOf } from "../src/lib/planShared.ts";
import { themeFor } from "../src/lib/deckTheme.ts";
import { markRound } from "../src/lib/marking.ts";
import { newTally, tallied } from "../src/lib/usage.ts";

// The usage log is written under the working directory: keep it out of the repo.
process.chdir(mkdtempSync(path.join(tmpdir(), "aloudli-generation-")));
process.env.DEEPSEEK_API_KEY = "test-only";

const choose = (over = {}) => ({
  kind: "choose",
  title: "Weekend quiz",
  rounds: [
    { sentence: "Yesterday I ___ to the park.", options: ["went", "go", "goes"], answer: 0, why: "Yesterday is over: went." },
    { sentence: "Last night we ___ a film.", options: ["see", "saw", "sees"], answer: 1, why: "Last night is over: saw." },
  ],
  ...over,
});

const activity = { objectives: ["o-1"], practice: "recall" };

// ---------------------------------------------------------------------------
// Components
// ---------------------------------------------------------------------------

test("each component keeps its own fields, cut to the limits", () => {
  const concept = cleanSlide({ part: "words", layout: "concept", title: "Past forms", points: ["go - went", "", "see - saw"], terms: [{ word: "stray" }] }, { strict: true });
  assert.equal(concept.layout, "concept");
  assert.deepEqual(concept.points, ["go - went", "see - saw"]);
  assert.equal(concept.terms, undefined, "only the layout's own fields are kept");

  const vocab = cleanSlide({ part: "words", layout: "vocab", title: "Weekend", terms: [{ word: "park", emoji: "🌳" }, { word: "Park" }, { word: "cinema", meaning: "where you watch films" }] }, { strict: true });
  assert.deepEqual(vocab.terms.map((t) => t.word), ["park", "cinema"], "a word twice is kept once");

  const reading = cleanSlide({ part: "activity", layout: "reading", title: "Sam's Saturday", passage: "Sam went to the park. He saw a dog.", points: ["Where did Sam go?"] }, { strict: true });
  assert.equal(reading.passage, "Sam went to the park. He saw a dog.");

  const dialogue = cleanSlide({ part: "speaking", layout: "dialogue", title: "At the cafe", lines: [{ who: "Waiter", line: "What would you like?" }, { who: "You", line: "A juice, please." }] }, { strict: true });
  assert.equal(dialogue.lines.length, 2);

  const table = cleanSlide({ part: "words", layout: "compare", title: "Now and then", table: { head: ["Now", "Yesterday"], rows: [["go", "went", "extra"], ["see"]] } }, { strict: true });
  assert.deepEqual(table.table.rows, [["go", "went"], ["see", ""]], "rows fit the headings");

  const long = cleanSlide({ part: "activity", layout: "reading", title: "Long", passage: "word ".repeat(400) }, { strict: true });
  assert.ok(long.passage.length <= 700 && long.passage.endsWith("…"));

  const recap = cleanSlide({ part: "wrapup", layout: "recap", title: "Today", points: ["went, saw, ate"] }, { strict: true });
  assert.equal(recap.layout, "recap");
  const old = cleanSlide({ part: "warmup", title: "Hello!" });
  assert.equal(old.layout, undefined, "a plain slide stays as slides always were");
});

test("a component the model left incomplete becomes a plain slide, never a lost lesson", () => {
  const empty = cleanSlideReport({ part: "words", layout: "vocab", title: "Animals", terms: [] }, { strict: true });
  assert.equal(empty.slide.layout, undefined);
  assert.equal(empty.slide.title, "Animals");
  assert.match(empty.problem, /word list/);

  const badQuiz = cleanSlideReport(
    { part: "activity", layout: "check", title: "", exercise: choose({ rounds: [{ sentence: "No gap here at all.", options: ["a", "a", "b"], answer: 5, why: "x" }] }) },
    { strict: true },
  );
  assert.equal(badQuiz.slide.layout, undefined);
  assert.equal(badQuiz.slide.title, "Weekend quiz", "the quiz's title is kept to show something");
  assert.match(badQuiz.problem, /quiz/);

  const nothing = cleanSlideReport({ part: "activity", layout: "dialogue", title: "", lines: [] }, { strict: true });
  assert.equal(nothing.slide, null);
});

test("a check slide carries the homework's own exercise, marked by the same code", () => {
  const slide = cleanSlide({ part: "activity", layout: "check", title: "Quick quiz", exercise: choose() }, { topic: "Last weekend", activity, strict: true });
  const c = slide.check;
  assert.equal(c.version, 1);
  assert.equal(c.mode, "check", "recall is answered alone first");
  assert.deepEqual(c.objectiveIds, ["o-1"]);
  assert.equal(c.exercise.kind, "choose");
  assert.equal(c.exercise.topic, "Last weekend");
  assert.deepEqual(exerciseProblems(c.exercise), []);
  // Shuffled, and still right: the stored answer points at the right word.
  const r = c.exercise.rounds[0];
  assert.equal(r.options[r.answer], "went");
  assert.equal(markRound(c.exercise, 0, r.answer).right, true);
  assert.equal(checkMode("recognition"), "practice");
  assert.equal(checkMode(undefined), "practice");
});

test("strict cleaning drops the rounds that are not right; the tutor's are kept and flagged", () => {
  const twoGaps = { sentence: "I ___ and ___.", options: ["a", "b", "c"], answer: 0, why: "two gaps" };
  const strict = cleanExercise(choose({ rounds: [...choose().rounds, twoGaps] }), "t", true);
  assert.equal(strict.rounds.length, 2);
  const typed = cleanExercise(choose({ rounds: [choose().rounds[0], twoGaps] }), "t", false);
  assert.equal(typed.rounds.length, 2);
  assert.ok(exerciseProblems(typed).some((p) => p.includes("exactly one gap")));
  assert.equal(cleanExercise({ kind: "repeat", rounds: [{ sentence: "Hi" }] }, "t", false), null, "only live kinds");
  const catchEx = cleanExercise({ kind: "catch", title: "Past", rule: "Keep what already happened", rounds: [{ word: "went", keep: true }, { word: "saw", keep: true }, { word: "go", keep: false }, { word: "see", keep: false }] }, "t", true);
  assert.equal(catchEx.rule, "Keep what already happened");
  assert.ok(exerciseProblems({ ...catchEx, rounds: catchEx.rounds.filter((r) => r.keep) }).includes("no word is to be sent away"));
  const build = cleanExercise({ kind: "build", title: "Order", rounds: [{ answer: ["I", "went", "home"], why: "Who, then what." }, { answer: ["We", "saw", "a", "film"], why: "Who, then what." }] }, "t", true);
  assert.deepEqual(exerciseProblems(build), []);
  assert.ok(exerciseProblems({ ...build, rounds: [{ answer: ["", "x"], why: "" }, ...build.rounds] }).some((p) => p.includes("empty word")));
});

// ---------------------------------------------------------------------------
// Stable ids and versions
// ---------------------------------------------------------------------------

test("a check keeps its id through an edit; a changed task is one version up", () => {
  const first = cleanSlide({ part: "activity", layout: "check", title: "Quiz", exercise: choose() }, { topic: "Weekend", activity, strict: true }).check;
  const same = cleanSlide({ part: "activity", layout: "check", title: "Quiz", exercise: first.exercise }, { topic: "Weekend", old: first }).check;
  assert.equal(same.id, first.id);
  assert.equal(same.version, 1, "saved unchanged: the same version");
  assert.equal(same.mode, first.mode);
  const edited = structuredClone(first.exercise);
  edited.rounds[0].sentence = "On Sunday I ___ to the zoo.";
  const changed = cleanSlide({ part: "activity", layout: "check", title: "Quiz", exercise: edited }, { topic: "Weekend", old: first }).check;
  assert.equal(changed.id, first.id);
  assert.equal(changed.version, 2);
});

test("kept slides keep their checks through a merge; a rebuilt check for the same activity takes the old id", () => {
  const check = (id, version = 1, ex = choose()) => ({ id, version, exercise: ex, mode: "check" });
  const previous = [
    { id: "s1", part: "warmup", title: "Hi" },
    { id: "s2", part: "activity", layout: "check", title: "Quiz", activityId: "a-1", check: check("chk-a1", 3) },
    { id: "s3", part: "activity", layout: "check", title: "Mine", activityId: "a-2", check: check("chk-a2"), editedAt: "2026-12-01" },
  ];
  const fresh = [
    { part: "warmup", title: "Hello" },
    { part: "activity", layout: "check", title: "Quiz again", activityId: "a-1", check: check("new-1", 1, choose({ title: "New quiz" })) },
  ];
  const merged = carryChecks(mergeKept(fresh, [{ index: 2, slide: previous[2] }], 3), previous);
  assert.equal(merged[2].check.id, "chk-a2", "the tutor's slide is kept as it was");
  assert.equal(merged[1].check.id, "chk-a1", "the rebuilt check takes over the id");
  assert.equal(merged[1].check.version, 4, "the task changed: one version up");
  const ids = merged.flatMap((s) => (s.check ? [s.check.id] : []));
  assert.equal(new Set(ids).size, ids.length, "no id handed out twice");
  // Another kind of task for the activity is a new check.
  const other = carryChecks([{ id: "x", part: "activity", activityId: "a-1", title: "", check: { ...check("new-2"), exercise: { kind: "catch", title: "c", topic: "t", rule: "r", rounds: [] } } }], previous);
  assert.equal(other[0].check.id, "new-2");
});

// ---------------------------------------------------------------------------
// The slide count follows the plan
// ---------------------------------------------------------------------------

const act = (id, type, minutes, over = {}) => ({ id, type, title: id, minutes, objectives: ["o-1"], instructions: "Do it.", materials: [], ...over });

test("how many slides a lesson has follows its activities, not only its length", () => {
  const talk = { activities: [act("a1", "conversation", 15), act("a2", "discussion", 15)] };
  const busy = { activities: [act("a1", "explanation", 8), act("a2", "game", 10), act("a3", "independent_practice", 9), act("a4", "review", 3)] };
  assert.ok(slideBudget(talk, 30) < slideBudget(busy, 30), `${slideBudget(talk, 30)} vs ${slideBudget(busy, 30)}`);
  assert.equal(slideBudget(talk, 30), 5);
  assert.deepEqual(activitySlides(act("x", "game", 5, { optional: true })), { min: 0, max: 1 });
  assert.ok(slideBudget({ activities: Array.from({ length: 20 }, (_, i) => act(`a${i}`, "game", 30)) }, 120) <= 30, "a hard cap");
  assert.ok(slideBudget({ activities: [act("a1", "conversation", 2)] }, 30) >= 3, "a floor");
  assert.equal(slideBudget(undefined, 30), 14, "no plan: the older cap by length");
});

// ---------------------------------------------------------------------------
// Voice and theme
// ---------------------------------------------------------------------------

test("the voice and the look follow the learners' ages, or the tutor's choice", () => {
  assert.equal(bandOf([5]), "young");
  assert.equal(bandOf([9, 12]), "primary");
  assert.equal(bandOf([14]), "teen");
  assert.equal(bandOf([35]), "adult");
  assert.equal(bandOf([]), "primary", "no age: about 8, as the planner assumes");
  assert.equal(bandOf([15, 9]), "primary", "the youngest decides for a group");
  assert.match(voiceFor([{ age: 14 }]), /teenagers/);
  assert.match(voiceFor([{ age: 14 }]), /never "the child"/);
  assert.match(voiceFor([{ age: 40 }]), /adults/);
  assert.match(voiceFor([{ age: 40 }], "young"), /young children/);
  assert.equal(themeFor({ audience: { ages: [16] } }), "teen");
  assert.equal(themeFor({ theme: "adult", audience: { ages: [16] } }), "adult");
});

test("the card PATCH takes a theme from the list, or auto, and refuses anything else", () => {
  assert.deepEqual(readTheme("teen"), { theme: "teen" });
  assert.deepEqual(readTheme("auto"), {});
  assert.deepEqual(readTheme(null), {});
  assert.equal(readTheme("dark"), null);
  assert.equal(readTheme(3), null);
  assert.equal(readTheme(undefined), null);
});

// ---------------------------------------------------------------------------
// The lesson checks on components
// ---------------------------------------------------------------------------

test("the component checks: unmarkable quizzes, answers on screen, age and word order", () => {
  const badQuiz = { id: "q", part: "activity", layout: "check", title: "Quiz", check: { id: "c", version: 1, mode: "check", exercise: choose({ topic: "t", rounds: [{ sentence: "No gap.", options: ["a", "a", "b"], answer: 7, why: "x" }] }) } };
  const leaky = { id: "r", part: "activity", layout: "reading", title: "Read", passage: "Sam went to the park.", points: ["Where did Sam go? Answer: to the park"] };
  const childish = { id: "n", part: "warmup", title: "Hello", notes: "Greet the child and ask: Where went you yesterday?" };
  const items = checkComponents([badQuiz, leaky, childish], "teen");
  const codes = items.map((i) => i.code);
  assert.ok(codes.includes("check-invalid"), codes.join());
  assert.match(items.find((i) => i.code === "check-invalid").text, /slide 1/);
  assert.ok(codes.includes("answers-on-screen"));
  assert.ok(codes.includes("age-fit"));
  assert.ok(codes.includes("word-order"));
  assert.match(items.find((i) => i.code === "word-order").text, /Where went you/);
  // A dialogue whose speaker is "Teacher" is not a leak; kids' wording in a lesson for children is not flagged.
  const fine = checkComponents([{ id: "d", part: "speaking", layout: "dialogue", title: "Class", lines: [{ who: "Teacher", line: "Good morning!" }, { who: "You", line: "Hello!" }], notes: "Greet the children." }], "primary");
  assert.deepEqual(fine, []);
  // Grammar words on a young child's screen are.
  assert.ok(checkComponents([{ id: "g", part: "words", title: "Past tense verbs" }], "young").some((i) => i.code === "age-fit"));
});

test("too much to read is said for the age the lesson is for", () => {
  const terms = Array.from({ length: 6 }, (_, i) => ({ word: `word${i}` }));
  const slide = { id: "v", part: "words", layout: "vocab", title: "Words", terms };
  assert.ok(checkComponents([slide], "young").some((i) => i.code === "component-long"));
  assert.ok(!checkComponents([slide], "teen").some((i) => i.code === "component-long"));
});

test("word order: wrong questions caught, right ones left alone", () => {
  assert.equal(wrongOrder("Where went you yesterday?"), "Where went you");
  assert.equal(wrongOrder("Did you went to school?"), "Did you went");
  assert.equal(wrongOrder("Did she played football?"), "Did she played");
  for (const ok of ["Where did you go yesterday?", "Who saw you?", "What made you laugh?", "Did you need help?", "How was it?"]) {
    assert.equal(wrongOrder(ok), undefined, ok);
  }
});

test("every activity the lesson will surely do has a slide, or the tutor is told", () => {
  const bp = {
    version: 1,
    minutes: 30,
    madeAt: "2026-12-01T10:00:00.000Z",
    approach: "Talk first.",
    objectives: [{ id: "o-1", text: "Say what they did at the weekend" }],
    skills: [],
    prerequisites: [],
    activities: [act("a-1", "explanation", 10, { check: "One sentence." }), act("a-2", "role_play", 15, { check: "Two questions." }), act("a-3", "game", 5, { optional: true })],
  };
  const card = {
    topic: "Weekend",
    goal: "Talk about the weekend",
    words: ["went"],
    audience: { ages: [10] },
    blueprint: bp,
    materials: { slides: [{ id: "s1", part: "words", title: "Went", activityId: "a-1" }], sheets: [], videos: [], builtAt: "2026-12-01T11:00:00.000Z", blueprintVersion: 1 },
  };
  const items = checkLesson(card, { minutes: 30 });
  const missing = items.filter((i) => i.code === "activity-no-slide");
  assert.equal(missing.length, 1, "the extension is not asked for");
  assert.match(missing[0].text, /"a-2" has no slide/);
});

// ---------------------------------------------------------------------------
// Printables
// ---------------------------------------------------------------------------

test("a check slide prints as a worksheet, answers kept for the tutor's part of the page", () => {
  const ex = cleanExercise(choose(), "Weekend", false);
  const sheet = checkSheet({ id: "c1", version: 1, mode: "check", exercise: ex });
  assert.equal(sheet.kind, "worksheet");
  assert.equal(sheet.items.length, 2);
  assert.ok(sheet.items[0].includes("___") && sheet.items[0].includes("(went / go / goes)"));
  assert.deepEqual(sheet.answers, ["went", "saw"]);
  assert.ok(!sheet.items.join(" ").includes("Yesterday is over"), "no explanation on the page");
  const build = checkSheet({ id: "c2", version: 1, mode: "practice", exercise: { kind: "build", title: "Order", topic: "t", rounds: [{ answer: ["I", "went", "home"], why: "w" }, { answer: ["We", "saw", "it"], why: "w" }] } });
  assert.ok(!build.items[0].includes("I / went / home"), "never printed in the right order");
  assert.equal(build.answers[0], "I went home");

  const card = { sheetKinds: ["worksheet"], materials: { slides: [{ check: { id: "c1", version: 1, mode: "check", exercise: ex } }] } };
  const printed = sheetsToPrint(card, [{ id: "w", kind: "worksheet", title: "Fill", items: ["a ___"], answers: ["b"] }]);
  assert.deepEqual(printed.map((s) => s.id), ["w", "check-c1"]);
  assert.deepEqual(sheetsToPrint({ ...card, sheetKinds: ["wordcards"] }, []), [], "with the worksheet unticked, none");
  assert.equal(checkSheet({ id: "c3", version: 1, mode: "check", exercise: { ...ex, rounds: [ex.rounds[0]] } }), null, "an unplayable quiz is not printed");
});

test("a lesson for young children prints the match page too, until the tutor chooses", () => {
  const sheets = ["wordcards", "worksheet", "coloring", "match", "reading"].map((kind) => ({ id: kind, kind, title: kind, items: ["cow"] }));
  const kinds = (card, theme) => sheetsToPrint(card, sheets, theme).map((s) => s.kind);
  assert.deepEqual(kinds({ audience: { ages: [5] } }), ["wordcards", "worksheet", "coloring", "match"], "young by the card's audience");
  assert.deepEqual(kinds({}, "young"), ["wordcards", "worksheet", "coloring", "match"], "young by the deck's look");
  assert.deepEqual(kinds({ audience: { ages: [10] } }), ["wordcards", "worksheet", "coloring"], "older children keep the three");
  assert.deepEqual(kinds({}), ["wordcards", "worksheet", "coloring"], "no ages known: the three");
  assert.deepEqual(kinds({ audience: { ages: [5] }, sheetKinds: ["coloring"] }), ["coloring"], "the tutor's ticks win");
});

// ---------------------------------------------------------------------------
// A build: one bad slide repaired on its own, the rest kept, the cost counted
// ---------------------------------------------------------------------------

const teen = [{ age: 15, level: "intermediate", goal: "speaking", shortTasks: false, interests: "Minecraft; building games" }];

function materialsReply(slides) {
  return {
    topic: "Weekend plans",
    words: ["went", "saw", "built"],
    goal: "Talk about last weekend",
    slides,
    videos: [],
    worksheet: [],
    coloring: { word: "went", picture: "A simple house made of blocks" },
    match: [],
    reading: null,
  };
}

const goodCheck = { kind: "choose", title: "Quick quiz", choose: choose().rounds };

function stub(replies) {
  const sent = [];
  globalThis.fetch = async (_url, init) => {
    const body = JSON.parse(String(init.body));
    sent.push(body);
    const system = body.messages[0].content;
    const reply = system.includes('("Slide")') ? replies.slide() : replies.materials();
    return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(reply) } }], usage: { prompt_tokens: 1000, completion_tokens: 200 } }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  };
  return sent;
}

const blueprint = {
  version: 1,
  minutes: 30,
  madeAt: "2026-12-01T10:00:00.000Z",
  approach: "Talk first.",
  objectives: [{ id: "o-1", text: "Say what they did at the weekend" }],
  skills: [],
  prerequisites: [],
  activities: [act("a-1", "explanation", 10, { practice: "recognition" }), act("a-2", "independent_practice", 10, { practice: "recall" })],
};

test("a build keeps the good slides, writes the bad one again on its own, and counts the calls", async () => {
  const sent = stub({
    materials: () =>
      materialsReply([
        { activity: "a-1", layout: "vocab", part: "words", title: "Weekend words", text: "", say: "", emoji: "", picture: "", notes: "Say each word.", terms: [{ word: "went" }, { word: "saw" }, { word: "built" }] },
        { activity: "a-2", layout: "check", part: "activity", title: "", text: "", say: "", emoji: "", picture: "", notes: "Let them answer alone.", check: { kind: "choose", title: "Quiz", choose: [] } },
      ]),
    slide: () => ({ activity: "a-2", layout: "check", part: "activity", title: "Quick quiz", text: "", say: "", emoji: "", picture: "", notes: "Let them answer alone.", check: goodCheck }),
  });
  const tally = newTally();
  const built = await tallied(tally, () => buildMaterials({ learners: teen, minutes: 30, card: { topic: "Weekend plans", words: [], goal: "" }, blueprint }));
  assert.equal(built.slides.length, 2);
  assert.equal(built.slides[0].layout, "vocab");
  assert.equal(built.slides[1].layout, "check");
  assert.equal(built.slides[1].activityId, "a-2");
  assert.equal(built.slides[1].check.mode, "check");
  assert.deepEqual(built.recovery, { repaired: 1, fellBack: 0, dropped: 0, note: undefined });
  assert.equal(sent.length, 2, "one call for the lesson, one for the repair");
  assert.equal(tally.calls, 2);
  assert.equal(tally.inputTokens, 2000);
  assert.equal(tally.outputTokens, 400);
  assert.equal(tally.failed, 0);
  // The prompt: the teenager's voice, the interests to use, never a name.
  const system = sent[0].messages[0].content;
  const user = sent[0].messages[1].content;
  assert.match(system, /teenagers/);
  assert.match(system, /Make it theirs/);
  assert.match(user, /Minecraft/);
  assert.match(user, /Slides per activity/);
});

test("when the repair does not work either, the slide is a plain one and the tutor is told which", async () => {
  stub({
    materials: () =>
      materialsReply([
        { activity: "a-1", layout: "focus", part: "warmup", title: "Your weekend?", text: "", say: "", emoji: "", picture: "", notes: "Ask around." },
        { activity: "a-2", layout: "vocab", part: "words", title: "New words", text: "", say: "", emoji: "", picture: "", notes: "Say them.", terms: [] },
      ]),
    slide: () => ({ activity: "a-2", layout: "vocab", part: "words", title: "New words", text: "", say: "", emoji: "", picture: "", notes: "Say them.", terms: [] }),
  });
  const built = await buildMaterials({ learners: teen, minutes: 30, card: { topic: "Weekend", words: ["went", "saw", "ate"], goal: "Talk" }, blueprint });
  assert.equal(built.slides.length, 2);
  assert.equal(built.slides[1].layout, undefined);
  assert.equal(built.slides[1].title, "New words");
  assert.equal(built.recovery.fellBack, 1);
  assert.match(built.recovery.note, /Slide 2 came back incomplete/);
});

test("nothing usable at all: one plain slide per activity of the plan, never no lesson", async () => {
  stub({ materials: () => materialsReply([{ activity: "a-1", layout: "dialogue", part: "speaking", title: "", text: "", say: "", emoji: "", picture: "", notes: "", lines: [] }]), slide: () => ({}) });
  const built = await buildMaterials({ learners: teen, minutes: 30, card: { topic: "Weekend", words: ["went", "saw", "ate"], goal: "Talk" }, blueprint });
  assert.deepEqual(built.slides.map((s) => s.activityId), ["a-1", "a-2"]);
  assert.match(built.recovery.note, /each activity of the plan has one plain slide/);
  assert.equal(recoveryNote([], 0), undefined);
  assert.match(recoveryNote([1, 4], 0), /Slides 2 and 5/);
});

test("a composition the tutor chose is kept when it belongs to the slide's layout, dropped otherwise", () => {
  const concept = { part: "words", layout: "concept", title: "Past simple", points: ["Add -ed: play, played", "Some are irregular: go, went"] };
  assert.equal(cleanSlide({ ...concept, variant: "steps" })?.variant, "steps");
  assert.equal(cleanSlide({ ...concept, variant: "spotlight" })?.variant, undefined, "a vocab composition on an explanation");
  assert.equal(cleanSlide({ ...concept, variant: "<b>x</b>" })?.variant, undefined);
  assert.equal(cleanSlide({ ...concept })?.variant, undefined, "unset: the deck chooses");
});

test("an icon is kept only when it is one of the bundled set", () => {
  const focus = { part: "warmup", title: "A trip to the city" };
  assert.equal(cleanSlide({ ...focus, icon: "bus" })?.icon, "bus");
  assert.equal(cleanSlide({ ...focus, icon: "not-an-icon" })?.icon, undefined);
  assert.equal(cleanSlide({ ...focus, icon: "<svg onload=alert(1)>" })?.icon, undefined);
});
