/**
 * Lesson preparation and validation (F03-T05, LD-07/LD-08): the outline the
 * tutor edits and approves, materials held to it, one activity planned again
 * without touching the rest, the customized brief, and every structural and
 * word check. Fictional data only, no model calls. Run with `npm test`.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  cleanBrief,
  editOutline,
  keepApproved,
  keepHistory,
  plannedMinutes,
  replaceActivity,
  spliceActivitySlides,
} from "../src/lib/blueprint.ts";
import {
  approvalBlocks,
  avoidTerms,
  checkLesson,
  findAvoided,
  programmeOf,
  represented,
} from "../src/lib/lessonCheck.ts";

const NOW = "2026-12-01T10:00:00.000Z";
const LATER = "2026-12-01T11:00:00.000Z";
const counter = () => {
  let n = 0;
  return (kind) => `${kind}-new${++n}`;
};

/** A sound 30-minute group plan for three fictional learners A, B, C. */
function plan(over = {}) {
  return {
    version: 1,
    minutes: 30,
    approach: "Talk first, then practise the forms",
    objectives: [
      { id: "o-1", text: "Ask and answer about last weekend with went, saw, ate", skill: "Past simple" },
      { id: "o-2", text: "Name five weekend activities" },
    ],
    skills: ["Past simple"],
    prerequisites: [],
    activities: [
      {
        id: "a-1",
        type: "explanation",
        title: "Weekend words",
        minutes: 8,
        objectives: ["o-2"],
        instructions: "Show the pictures and say each activity.",
        materials: ["slides"],
        check: "Each names two activities.",
        support: [{ learner: "A", kind: "scaffolding", text: "Point to the picture before saying it." }],
      },
      {
        id: "a-2",
        type: "conversation",
        title: "Weekend interviews",
        minutes: 14,
        objectives: ["o-1"],
        instructions: "Model two questions, then pairs ask each other.",
        materials: ["slides"],
        check: "Each answers one question in a full sentence.",
        support: [
          { learner: "A", kind: "difficulty", text: "Answer with one word, then the tutor models the sentence." },
          { learner: "C", kind: "extension", text: "Add a reason with because." },
        ],
      },
      {
        id: "a-3",
        type: "game",
        title: "Guess my weekend",
        minutes: 6,
        objectives: ["o-1", "o-2"],
        instructions: "One mimes, the others guess with went or saw.",
        materials: [],
        differentiation: "Picture cards for whoever needs them.",
        optional: true,
      },
    ],
    madeAt: NOW,
    learners: [
      { ref: "A", studentId: "stu-aaa", level: "beginner", place: "below" },
      { ref: "B", studentId: "stu-bbb", level: "elementary", place: "at" },
      { ref: "C", studentId: "stu-ccc", level: "intermediate", place: "above" },
    ],
    pitch: { level: "elementary", basis: "typical" },
    ...over,
  };
}

const slide = (activityId, over = {}) => ({ id: `s-${activityId}-${Math.random()}`, part: "activity", title: "Last weekend", ...(activityId && { activityId }), ...over });

function card(over = {}) {
  const bp = over.blueprint ?? plan();
  return {
    topic: "My weekend",
    goal: "Talk about last weekend",
    words: ["went", "saw", "ate"],
    blueprint: bp,
    materials: {
      slides: [slide("a-1"), slide("a-2"), slide("a-2")],
      sheets: [],
      videos: [],
      builtAt: LATER,
      blueprintVersion: bp.version,
    },
    ...over,
  };
}

const codes = (items) => items.map((i) => i.code);
const ctx = (over = {}) => ({ minutes: 30, ...over });

// ---------------------------------------------------------------------------
// A sound lesson, and old cards
// ---------------------------------------------------------------------------

test("a sound group lesson passes every check", () => {
  const items = checkLesson(card(), ctx());
  assert.deepEqual(items.filter((i) => i.severity !== "note"), []);
});

test("old cards without a blueprint and Bible stories get no checks, as before", () => {
  assert.deepEqual(checkLesson({ topic: "Animals", goal: "", words: [], materials: { slides: [slide()], sheets: [], videos: [], builtAt: NOW } }, ctx()), []);
  assert.deepEqual(checkLesson(card({ story: { storyId: "x" } }), ctx({ programme: { avoid: ["weekend"], mandatory: [] } })), []);
});

// ---------------------------------------------------------------------------
// Structure
// ---------------------------------------------------------------------------

test("timing: too long, much too short, a very long activity and a changed lesson length", () => {
  assert.ok(codes(checkLesson(card(), ctx({ minutes: 20 }))).includes("timing-over"));
  assert.ok(codes(checkLesson(card(), ctx({ minutes: 20 }))).includes("timing-length"));
  const short = plan();
  short.activities[1] = { ...short.activities[1], minutes: 3 };
  short.activities[0] = { ...short.activities[0], minutes: 3 };
  assert.ok(codes(checkLesson(card({ blueprint: short }), ctx())).includes("timing-under"));
  const long = plan({ minutes: 60 });
  long.activities[1] = { ...long.activities[1], minutes: 40 };
  assert.ok(codes(checkLesson(card({ blueprint: long }), ctx({ minutes: 60 }))).includes("timing-activity"));
  assert.equal(plannedMinutes(plan().activities), 22.5);
});

test("ids: a repeated or empty id is a problem that blocks approval", () => {
  const bp = plan();
  bp.activities[1] = { ...bp.activities[1], id: "a-1" };
  const items = checkLesson(card({ blueprint: bp }), ctx());
  assert.ok(codes(items).includes("ids"));
  assert.equal(approvalBlocks(items).length, 1);
});

test("every activity serves an objective; every objective has a core activity and a check", () => {
  const bp = plan();
  bp.activities[0] = { ...bp.activities[0], objectives: ["o-gone"] };
  bp.objectives.push({ id: "o-3", text: "Spell went and saw" });
  const items = checkLesson(card({ blueprint: bp }), ctx());
  assert.ok(codes(items).includes("activity-no-objective"));
  assert.ok(codes(items).includes("objective-uncovered"));
  assert.ok(approvalBlocks(items).length >= 2);

  const ext = plan();
  ext.objectives.push({ id: "o-3", text: "Spell went and saw" });
  ext.activities[2] = { ...ext.activities[2], objectives: ["o-3"] };
  const extItems = checkLesson(card({ blueprint: ext }), ctx());
  assert.ok(codes(extItems).includes("objective-only-extension"));
  assert.ok(codes(extItems).includes("objective-no-check"));

  const none = plan();
  none.activities = none.activities.map((a) => ({ ...a, optional: true }));
  assert.ok(codes(checkLesson(card({ blueprint: none }), ctx())).includes("no-core"));
});

// ---------------------------------------------------------------------------
// The group (LD-06)
// ---------------------------------------------------------------------------

test("group differentiation: support for the learner below, stretch for the one above, every core activity differentiated", () => {
  const bp = plan();
  bp.activities = bp.activities.map((a) => ({ ...a, support: undefined, differentiation: undefined }));
  const items = checkLesson(card({ blueprint: bp }), ctx({ names: { "stu-aaa": "Mia", "stu-ccc": "Leo" } }));
  assert.ok(codes(items).includes("group-undifferentiated"));
  const support = items.find((i) => i.code === "group-no-support");
  const stretch = items.find((i) => i.code === "group-no-stretch");
  assert.ok(support.text.includes("Mia (A)"), "the tutor sees the name; the plan holds the letter");
  assert.ok(stretch.text.includes("Leo (C)"));
  assert.ok(!items.some((i) => i.text.includes("(B)")), "the learner at the level needs neither");
});

test("a learner without a level is said to be unknown, never placed", () => {
  const bp = plan({ learners: [...plan().learners, { ref: "D", studentId: "stu-ddd", place: "unknown" }] });
  const item = checkLesson(card({ blueprint: bp }), ctx()).find((i) => i.code === "group-level-unknown");
  assert.ok(item.text.includes("learner D") && item.text.includes("does not guess"));
  assert.equal(item.severity, "note");
});

// ---------------------------------------------------------------------------
// The programme: mandatory lines and topics to avoid
// ---------------------------------------------------------------------------

test("mandatory lines must show in the plan; a Bible curriculum is the story track's and not looked for", () => {
  const programme = programmeOf([
    { learning: { curriculum: "Oxford Discover 2, unit 4", requirements: "Past simple irregular verbs" } },
    { learning: { curriculum: "Bible stories" }, parentWish: "More speaking" },
  ]);
  assert.deepEqual(programme.mandatory.map((m) => m.label), ["Content requirements", "Curriculum", "What the parents require"]);
  const items = checkLesson(card(), ctx({ programme }));
  const missing = items.filter((i) => i.code === "mandatory-missing").map((i) => i.text);
  assert.equal(missing.length, 2);
  assert.ok(missing.some((t) => t.includes("Oxford Discover")));
  assert.ok(missing.some((t) => t.includes("More speaking")));
  assert.ok(!missing.some((t) => t.includes("Past simple irregular")), "the requirement shows in the plan");
  assert.ok(represented("Past simple irregular verbs", "objectives on the past simple with went and saw"));
});

test("the tutor's own objectives for this lesson are looked for too", () => {
  const items = checkLesson(card({ brief: { objectives: ["Describe the weather yesterday"] } }), ctx());
  assert.ok(codes(items).includes("brief-objective-missing"));
  assert.ok(!codes(checkLesson(card({ brief: { objectives: ["Ask about last weekend"] } }), ctx())).includes("brief-objective-missing"));
  // One shared common word ("name") does not pass a short line.
  assert.ok(codes(checkLesson(card({ brief: { objectives: ["Name zoo animals"] } }), ctx())).includes("brief-objective-missing"));
});

test("topics to avoid: split into words, found as whole words, singular or plural", () => {
  const { terms, unchecked } = avoidTerms(["No Halloween, ghosts and spiders; anything that might frighten a very small child"]);
  assert.deepEqual(terms, ["halloween", "ghosts", "spiders"]);
  assert.equal(unchecked.length, 1);
  const places = [
    { where: "slide 2", text: "A Ghost in the garden" },
    { where: "slide 3", text: "Categories of words" },
    { where: "slide 4", text: "spidery handwriting" },
  ];
  assert.deepEqual(findAvoided(places, ["ghosts", "cat", "spider"]), [{ term: "ghosts", where: ["slide 2"] }]);
});

test("an avoided topic anywhere in what was written is a problem, with where it is", () => {
  const c = card();
  c.materials.slides[2] = { ...c.materials.slides[2], notes: "Ask who saw a ghost last weekend." };
  const items = checkLesson(c, ctx({ programme: { avoid: ["ghosts"], mandatory: [] } }));
  const found = items.find((i) => i.code === "avoid-found");
  assert.equal(found.severity, "problem");
  assert.ok(found.text.includes("slide 3"));
  const inPlan = plan();
  inPlan.activities[0] = { ...inPlan.activities[0], instructions: "Show spiders and say each one." };
  assert.ok(checkLesson(card({ blueprint: inPlan }), ctx({ programme: { avoid: ["spider"], mandatory: [] } })).some((i) => i.code === "avoid-found" && i.text.includes("Weekend words")));
  assert.ok(codes(checkLesson(card(), ctx({ programme: { avoid: ["a list of things too long to test by words"], mandatory: [] } }))).includes("avoid-unchecked"));
});

// ---------------------------------------------------------------------------
// Materials against the outline
// ---------------------------------------------------------------------------

test("slides must belong to the outline's activities, in its order; hand-made slides are the tutor's", () => {
  const c = card();
  c.materials.slides = [slide("a-2"), slide("a-1"), slide("a-gone"), slide(undefined), slide(undefined, { editedAt: NOW })];
  const items = checkLesson(c, ctx());
  assert.ok(codes(items).includes("slide-unknown-activity"));
  assert.ok(codes(items).includes("slide-untied"));
  assert.ok(codes(items).includes("slide-order"));
  assert.ok(items.find((i) => i.code === "slide-untied").text.startsWith("Slide 4 is"), "the edited slide 5 is not counted");
});

test("a learner's letter on screen is caught", () => {
  const c = card();
  c.materials.slides[0] = { ...c.materials.slides[0], text: "Learner A, your turn!" };
  assert.ok(codes(checkLesson(c, ctx())).includes("letter-on-screen"));
});

// ---------------------------------------------------------------------------
// Outline review: edit, approve, write the materials (LD-07)
// ---------------------------------------------------------------------------

test("the tutor's edit keeps ids, gives new items new ids, keeps what was not touched, and needs approving again", () => {
  const before = { ...plan(), approvedAt: NOW, issues: ["a build note"] };
  const after = editOutline(
    before,
    {
      objectives: [
        { id: "o-1", text: "Ask and answer about last weekend" },
        { id: "o-2", text: "Name five weekend activities" },
        { id: "new-o-1", text: "Spell went and saw" },
      ],
      activities: [
        { id: "a-2", title: "Weekend interviews", minutes: 15, instructions: "Pairs, then swap.", objectives: ["o-1"] },
        { id: "a-1", title: "Weekend words", minutes: 8, instructions: "Show the pictures and say each activity.", objectives: ["o-2"], differentiation: "" },
        { id: "new-a-1", title: "Spelling race", minutes: 5, instructions: "Write the words.", objectives: ["new-o-1"] },
      ],
    },
    { now: LATER, newId: counter() },
  );
  assert.equal(after.version, 2);
  assert.equal(after.approvedAt, undefined);
  assert.equal(after.issues, undefined);
  assert.deepEqual(after.objectives.map((o) => o.id), ["o-1", "o-2", "o-new1"]);
  assert.equal(after.objectives[0].skill, "Past simple", "a reworded objective keeps its other fields");
  assert.deepEqual(after.activities.map((a) => a.id), ["a-2", "a-1", "a-new2"]);
  assert.deepEqual(after.activities[2].objectives, ["o-new1"], "a new activity is tied to the new objective's real id");
  assert.deepEqual(after.activities[0].support, before.activities[1].support, "untouched support stays");
  assert.equal(after.activities[0].minutes, 15, "the tutor's minutes are not fitted");
  assert.equal(after.activities[2].type, "independent_practice");
  assert.ok(!("optional" in after.activities[0]));
  assert.ok(after.learners && after.pitch, "the letter map stays");
  assert.ok(keepHistory(undefined, before).includes(before), "the approved version is kept in the history");
});

test("approve then write: an approved outline is kept and the materials are held to its ids", () => {
  const draft = plan();
  assert.equal(keepApproved(draft, undefined), false, "not approved: a build designs it");
  const approved = { ...draft, approvedAt: LATER };
  assert.equal(keepApproved(approved, undefined), true, "approved: written from as it is");
  assert.equal(keepApproved(approved, "make it simpler"), false, "a new wish plans it again");
  // The materials step ties slides to the approved outline's own ids.
  const c = card({ blueprint: approved });
  assert.deepEqual(c.materials.slides.map((s) => s.activityId), ["a-1", "a-2", "a-2"]);
  assert.ok(c.materials.slides.every((s) => approved.activities.some((a) => a.id === s.activityId)));
  assert.deepEqual(checkLesson(c, ctx()).filter((i) => i.code.startsWith("slide") || i.code === "materials-stale"), []);
  // Changed after the slides were written: said, not silent.
  const edited = editOutline(approved, { objectives: approved.objectives, activities: approved.activities.map((a) => ({ ...a })) }, { now: LATER });
  const stale = checkLesson({ ...c, blueprint: edited }, ctx());
  assert.ok(codes(stale).includes("materials-stale"));
});

test("planning one activity again changes only that one, keeping its id, place and shape", () => {
  const before = { ...plan(), approvedAt: NOW };
  const after = replaceActivity(
    before,
    "a-2",
    {
      id: "zzz",
      type: "role_play",
      title: "Weekend phone call",
      minutes: 12,
      objectives: ["o-unknown"],
      instructions: "One calls a friend and asks about the weekend.",
      materials: ["two toy phones"],
      differentiation: "",
      check: "Each asks two questions.",
      practice: "application",
      optional: true,
      ifShort: "One call only.",
      support: [{ learner: "A", kind: "scaffolding", text: "Read the question from a card.", check: "" }, null],
    },
    { now: LATER },
  );
  assert.equal(after.activities[1].id, "a-2");
  assert.equal(after.activities[1].title, "Weekend phone call");
  assert.deepEqual(after.activities[1].objectives, ["o-1"], "an unknown objective falls back to the ones it served");
  assert.ok(!after.activities[1].optional, "a core activity stays core");
  assert.deepEqual(after.activities[1].support, [{ learner: "A", kind: "scaffolding", text: "Read the question from a card." }]);
  assert.deepEqual(after.activities[0], before.activities[0]);
  assert.deepEqual(after.activities[2], before.activities[2]);
  assert.deepEqual(after.objectives, before.objectives);
  assert.equal(after.version, 2);
  assert.equal(after.approvedAt, undefined);
  assert.throws(() => replaceActivity(before, "a-none", {}), /No such activity/);
});

test("rewriting one activity's slides leaves every other slide, and the tutor's own, where they are", () => {
  const bp = plan();
  const s1 = slide("a-1", { id: "s1" });
  const s2 = slide("a-2", { id: "s2" });
  const s3 = slide("a-2", { id: "s3", editedAt: NOW });
  const s4 = slide("a-2", { id: "s4" });
  const s5 = slide("a-3", { id: "s5" });
  const fresh = [slide("a-2", { id: "n1" }), slide("a-2", { id: "n2" })];
  assert.deepEqual(spliceActivitySlides([s1, s2, s3, s4, s5], bp, "a-2", fresh).map((s) => s.id), ["s1", "n1", "n2", "s3", "s5"]);
  // An activity that had no slides gets them after the activities before it.
  assert.deepEqual(spliceActivitySlides([s1, s5], bp, "a-2", fresh).map((s) => s.id), ["s1", "n1", "n2", "s5"]);
});

// ---------------------------------------------------------------------------
// The customized way in (LD-01)
// ---------------------------------------------------------------------------

test("the brief: trimmed and kept; nothing set is a quick lesson; a wrong length is refused", () => {
  assert.deepEqual(cleanBrief({ objectives: ["  Ask about the weekend ", "", "Ask about the weekend"], minutes: 30, activities: " role-play ", instructions: "" }), {
    objectives: ["Ask about the weekend"],
    minutes: 30,
    activities: "role-play",
  });
  assert.equal(cleanBrief({ objectives: [], instructions: "  " }), undefined);
  assert.equal(cleanBrief(undefined), undefined);
  assert.equal(cleanBrief({ minutes: 5 }), null);
  assert.equal(cleanBrief({ objectives: "one" }), null);
});
