/**
 * The lesson blueprint (F03-T02/T03): what the model's design is held to by
 * code - ids unique and stable across rebuilds, every activity tied to an
 * objective, the core activities fitting the lesson, extensions apart - and
 * how the plan check reads a card with and without one. Fictional data only,
 * no model calls. Run with `npm test`.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { z } from "zod";
import {
  BlueprintSchema,
  activityBudget,
  cleanBlueprint,
  fitTiming,
  keepHistory,
  needsProduction,
  plannedMinutes,
  reviewLines,
  slidesMax,
  stageLine,
} from "../src/lib/blueprint.ts";
import { activityPoint, cardPoints, isActivityPoint, verdictsByRef, wordPoint } from "../src/lib/coverage.ts";
import * as rules from "../src/lib/memory.ts";
import { childMemory, describeMemory } from "../src/lib/planMemory.ts";

const NOW = "2026-12-01T10:00:00.000Z";

/** Ids in order, so a test can say which one is new. */
function counter() {
  let n = 0;
  return (kind) => `${kind}-new${++n}`;
}

const objective = (over = {}) => ({ id: "", text: "Ask and answer about last weekend", skill: "", concept: "", review: false, ...over });
const activity = (over = {}) => ({
  id: "",
  type: "conversation",
  title: "Weekend interviews",
  minutes: 10,
  objectives: ["n1"],
  instructions: "Model two questions, then pairs ask each other.",
  materials: ["slides"],
  differentiation: "",
  check: "Each learner answers one question in a full sentence.",
  practice: "application",
  optional: false,
  ifShort: "One round instead of two.",
  ...over,
});
const raw = (over = {}) => ({
  topic: "My weekend",
  words: ["went", "saw", "ate"],
  goal: "Talk about last weekend with went, saw, ate",
  approach: "Talk first, then practise the forms",
  objectives: [objective({ id: "n1" })],
  skills: ["Past simple"],
  prerequisites: [],
  activities: [activity()],
  ...over,
});

const clean = (r, opts = {}) => cleanBlueprint(r, { minutes: 30, now: NOW, newId: counter(), ...opts });

// ---------------------------------------------------------------------------
// Cleaning and validation
// ---------------------------------------------------------------------------

test("the schema can be shown to the model as JSON Schema, as llm.ts does", () => {
  const json = z.toJSONSchema(BlueprintSchema, { io: "output" });
  assert.ok(json.properties.activities && json.properties.objectives);
});

test("the schema takes a model's answer, with loose fields caught instead of failing", () => {
  const parsed = BlueprintSchema.parse(raw({ activities: [{ ...activity(), type: "dance-off", minutes: "ten", practice: "mastery" }] }));
  assert.equal(parsed.activities[0].type, "independent_practice");
  assert.equal(parsed.activities[0].minutes, 0);
  assert.equal(parsed.activities[0].practice, null);
});

test("a clean blueprint: unique ids, every activity tied to an objective, planned not taught", () => {
  const bp = clean(
    raw({
      objectives: [objective({ id: "n1" }), objective({ id: "n2", text: "Say went, saw and ate without help", skill: "Irregular past verbs" })],
      activities: [
        activity({ objectives: ["n2"], title: "Picture flash", type: "game", minutes: 8 }),
        activity({ objectives: ["n1", "n2"] }),
        activity({ objectives: ["n1"], title: "Draw and tell", type: "storytelling", minutes: 8 }),
      ],
    }),
  );
  const ids = [...bp.objectives.map((o) => o.id), ...bp.activities.map((a) => a.id)];
  assert.equal(new Set(ids).size, ids.length);
  const known = new Set(bp.objectives.map((o) => o.id));
  assert.ok(bp.activities.every((a) => a.objectives.length && a.objectives.every((r) => known.has(r))));
  assert.equal(bp.version, 1);
  assert.equal(bp.minutes, 30);
  // A plan, not a record: nothing on it says taught, done or learnt.
  assert.ok(!JSON.stringify(bp).match(/"(done|taught|learnt|status)"/));
  // The skill on the taxonomy list is filed under its concept.
  assert.equal(bp.objectives[1].concept, "grammar.past-simple.irregular");
  assert.equal(bp.objectives[1].domain, "grammar");
});

test("a concept the list does not have is dropped, never kept as made up", () => {
  const bp = clean(raw({ objectives: [objective({ id: "n1", concept: "grammar.time-travel", skill: "Weekend chat" })] }));
  assert.equal(bp.objectives[0].concept, undefined);
});

test("an activity for no objective is left out and said; an objective with no activity is left out and said", () => {
  const bp = clean(
    raw({
      objectives: [objective({ id: "n1" }), objective({ id: "n2", text: "Write three sentences about Sunday" })],
      activities: [activity({ objectives: ["n1"] }), activity({ objectives: ["n9"], title: "Song" })],
    }),
  );
  assert.deepEqual(bp.activities.map((a) => a.title), ["Weekend interviews"]);
  assert.deepEqual(bp.objectives.map((o) => o.text), ["Ask and answer about last weekend"]);
  assert.ok(bp.issues.some((i) => i.includes('"Song" was left out')));
  assert.ok(bp.issues.some((i) => i.includes("Write three sentences about Sunday") && i.includes("no activity")));
});

test("one objective: an activity without a reference serves it", () => {
  const bp = clean(raw({ activities: [activity({ objectives: [] })] }));
  assert.deepEqual(bp.activities[0].objectives, [bp.objectives[0].id]);
});

test("nothing that fits together: the build fails rather than store an empty plan", () => {
  assert.throws(() => clean(raw({ activities: [activity({ objectives: ["x"] })], objectives: [objective({ id: "n1" }), objective({ id: "n2", text: "Something else entirely" })] })));
});

test("missing checks and an objective only in an extension are flagged for the tutor", () => {
  const bp = clean(
    raw({
      objectives: [objective({ id: "n1" }), objective({ id: "n2", text: "Tell a short story about Saturday" })],
      activities: [activity({ check: "" }), activity({ objectives: ["n2"], title: "Story time", optional: true })],
    }),
  );
  assert.ok(bp.issues.some((i) => i.startsWith("No check of understanding") && i.includes("last weekend")));
  assert.ok(bp.issues.some((i) => i.includes("Tell a short story") && i.includes("only in an extension")));
});

test("review objectives only when the practice record was sent", () => {
  const r = raw({ objectives: [objective({ id: "n1" }), objective({ id: "n2", text: "Went, not goed", review: true })], activities: [activity({ objectives: ["n1", "n2"] })] });
  assert.equal(clean(r).objectives[1].review, true);
  assert.equal(clean(r, { noRecord: true }).objectives[1].review, undefined);
  assert.deepEqual(reviewLines(clean(r)), ["Weekend interviews: Went, not goed"]);
});

test("recognised but not produced, and nothing asks for production: flagged", () => {
  const r = raw({ activities: [activity({ practice: "recognition" })] });
  assert.ok(clean(r, { needsProduction: true }).issues?.some((i) => i.includes("not yet produced")));
  assert.ok(!(clean(raw(), { needsProduction: true }).issues ?? []).some((i) => i.includes("not yet produced")));
});

// ---------------------------------------------------------------------------
// Timing
// ---------------------------------------------------------------------------

for (const minutes of [30, 45, 60]) {
  test(`a plan too long for ${minutes} minutes is cut to fit, changeovers included`, () => {
    const acts = [12, 15, 20, 10, 9].map((m, i) => ({ title: `A${i}`, minutes: m }));
    const { activities, issues } = fitTiming(acts, minutes);
    assert.ok(plannedMinutes(activities) <= minutes, `${plannedMinutes(activities)} > ${minutes}`);
    assert.equal(activities.reduce((n, a) => n + a.minutes, 0), activityBudget(minutes, 5));
    assert.ok(activities.every((a) => a.minutes >= 2));
    assert.equal(issues.length, 1);
  });
}

test("too many activities for the time: said, not hidden", () => {
  const acts = Array.from({ length: 14 }, (_, i) => ({ title: `A${i}`, minutes: 5 }));
  const { issues } = fitTiming(acts, 30);
  assert.ok(issues[0].includes("too many activities"));
});

test("a plan that fits is left as it is; extensions are not counted and at most three are kept", () => {
  const acts = [
    { title: "Warm", minutes: 5 },
    { title: "Main", minutes: 20 },
    { title: "Wrap", minutes: 3 },
    ...Array.from({ length: 5 }, (_, i) => ({ title: `Ext${i}`, minutes: 5, optional: true })),
  ];
  const { activities, issues } = fitTiming(acts, 30);
  assert.deepEqual(activities.filter((a) => !a.optional).map((a) => a.minutes), [5, 20, 3]);
  assert.equal(activities.filter((a) => a.optional).length, 3);
  assert.deepEqual(issues, []);
  assert.equal(plannedMinutes(activities), 29);
});

test("much too short: the free minutes are said, pointing at the extensions", () => {
  const { issues } = fitTiming([{ title: "Main", minutes: 10 }, { title: "Ext", minutes: 5, optional: true }], 45);
  assert.ok(issues[0].includes("minutes are free") && issues[0].includes("extensions"));
});

test("only extensions: they become the lesson", () => {
  const { activities } = fitTiming([{ title: "A", minutes: 10, optional: true }], 30);
  assert.equal(activities[0].optional, false);
});

test("no fixed slide count: the cap grows with the lesson", () => {
  assert.ok(slidesMax(30) < slidesMax(45) && slidesMax(45) < slidesMax(60));
  assert.ok(slidesMax(90) <= 24);
});

// ---------------------------------------------------------------------------
// Ids across a rebuild, and versions
// ---------------------------------------------------------------------------

test("a rebuild keeps the ids of what stays and gives new ones to what is new", () => {
  const first = clean(
    raw({
      objectives: [objective({ id: "n1" }), objective({ id: "n2", text: "Say went, saw and ate without help", skill: "Irregular past verbs" })],
      activities: [activity({ objectives: ["n1"] }), activity({ id: "a2", objectives: ["n2"], title: "Picture flash", minutes: 8 })],
    }),
    { newId: counter() },
  );
  const [o1, o2] = first.objectives.map((o) => o.id);
  const [a1, a2] = first.activities.map((a) => a.id);

  const second = clean(
    raw({
      objectives: [
        // Claimed by id, reworded.
        objective({ id: o1, text: "Ask and answer questions about the weekend" }),
        // Not claimed, but the only earlier objective on the same concept.
        objective({ id: "n7", text: "Use went, saw, ate in sentences", skill: "Irregular past verbs" }),
        // New.
        objective({ id: "n8", text: "Ask when: what time did you get up?" }),
      ],
      activities: [
        activity({ id: a1, objectives: [o1] }),
        activity({ objectives: ["n7"], title: "Picture flash", minutes: 8 }),
        activity({ objectives: ["n8"], title: "Timeline", minutes: 8 }),
      ],
    }),
    { previous: first, newId: (k) => `${k}-second` },
  );
  assert.deepEqual(second.objectives.map((o) => o.id), [o1, o2, "o-second"]);
  assert.deepEqual(second.activities.map((a) => a.id), [a1, a2, "a-second"]);
  assert.deepEqual(second.activities[1].objectives, [o2]);
  assert.equal(second.version, 2);
});

test("an id claimed twice, or one that never existed, is not reused", () => {
  const first = clean(raw());
  const o1 = first.objectives[0].id;
  const second = clean(
    raw({
      objectives: [objective({ id: o1 }), objective({ id: o1, text: "Something new about Sunday" }), objective({ id: "o-ghost", text: "Another new one" })],
      activities: [activity({ objectives: [o1] })],
    }),
    { previous: first, newId: counter() },
  );
  // The second claim's references go to the first: activities point at the kept one.
  const ids = second.objectives.map((o) => o.id);
  assert.equal(ids[0], o1);
  assert.equal(new Set(ids).size, ids.length);
  assert.ok(!ids.includes("o-ghost"));
});

test("history keeps the newest three and every approved version", () => {
  const v = (n, approved) => ({ version: n, ...(approved && { approvedAt: NOW }) });
  assert.equal(keepHistory(undefined, undefined), undefined);
  assert.deepEqual(keepHistory(undefined, v(1)).map((b) => b.version), [1]);
  const history = keepHistory([v(1, true), v(2), v(3), v(4)], v(5));
  assert.deepEqual(history.map((b) => b.version), [1, 3, 4, 5]);
});

// ---------------------------------------------------------------------------
// The plan check: old cards as before, new ones by id
// ---------------------------------------------------------------------------

const oldCard = { goal: "Talk about animals, use can", words: ["cat", "dog"], carried: ["the word \"fish\""] };

test("a card without a blueprint gives exactly the points it always gave", () => {
  assert.deepEqual(
    cardPoints(oldCard).map((p) => p.text),
    ["Talk about animals, use can", wordPoint("cat"), wordPoint("dog"), 'the word "fish"'],
  );
  assert.ok(cardPoints(oldCard).every((p) => !p.ref));
  assert.deepEqual(cardPoints({ goal: "", words: [] }), []);
  // A Bible story: its facts, then the habit.
  assert.deepEqual(cardPoints({ goal: "Be kind", words: [] }, { facts: ["Noah built a boat", ""] }).map((p) => p.text), ["Noah built a boat", "Be kind"]);
});

test("a card with a blueprint is checked by its objectives and core activities, each by id", () => {
  const bp = clean(
    raw({ activities: [activity({ objectives: ["n1"] }), activity({ objectives: ["n1"], title: "Bonus quiz", optional: true })] }),
  );
  const card = { goal: "Talk about last weekend", words: ["went"], blueprint: bp };
  const points = cardPoints(card);
  assert.deepEqual(points.map((p) => p.text), [
    "Ask and answer about last weekend",
    activityPoint("Weekend interviews"),
    wordPoint("went"),
  ]);
  assert.deepEqual(points.map((p) => p.ref).filter(Boolean), [bp.objectives[0].id, bp.activities[0].id]);
  assert.ok(isActivityPoint(points[1].text) && !isActivityPoint(points[0].text));

  const byRef = verdictsByRef(points, { done: [points[0].text], partial: [], missed: [points[1].text], unclear: [] });
  assert.deepEqual(byRef, { [bp.objectives[0].id]: "done", [bp.activities[0].id]: "missed" });
  assert.equal(verdictsByRef(cardPoints(oldCard), { done: [], partial: [], missed: [], unclear: [] }), undefined);
});

// ---------------------------------------------------------------------------
// Learner context (T03)
// ---------------------------------------------------------------------------

const day = (n) => new Date(Date.parse(NOW) + n * 86_400_000).toISOString();
const skill = (topic, kind, right, total) => ({
  topic,
  status: "improving",
  note: "",
  firstSeen: day(-20),
  lastSeen: day(-10),
  lessonIds: ["l1"],
  reviewAt: day(-1),
  evidence: [
    { at: day(-5), source: "homework", lessonId: "h1", kind, right, total },
    { at: day(-3), source: "homework", lessonId: "h2", kind, right, total },
  ],
});

test("picked out but not produced: the planner is told, and production is asked for", () => {
  const picks = childMemory([skill("Weather words", "choose", 4, 4)], { now: NOW }, rules);
  const point = [...picks.weak, ...picks.along][0];
  assert.deepEqual(point.shown, ["recognition"]);
  assert.match(describeMemory([picks]), /picks it out from options, not yet seen producing it/);
  assert.equal(needsProduction([{ memory: picks }]), true);

  const says = childMemory([skill("Weather words", "speak", 4, 4)], { now: NOW }, rules);
  assert.equal(needsProduction([{ memory: says }]), false);
  assert.doesNotMatch(describeMemory([says]), /not yet seen/);
  // No record: nothing assumed.
  assert.equal(needsProduction([{}]), false);
});

test("the stage of the learners: young children, teens, adults, and unknown said as unknown", () => {
  assert.match(stageLine([{ age: 6 }]), /young children/);
  assert.match(stageLine([{ age: 10 }]), /Age group: children/);
  assert.match(stageLine([{ age: 15 }]), /teenagers/);
  assert.match(stageLine([{ age: 34 }]), /adults/);
  assert.match(stageLine([{}]), /not given/);
  assert.match(stageLine([{ age: 7 }, { age: 15 }]), /ages vary/);
});
