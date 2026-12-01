/**
 * Group lessons (F03-T04, LD-06): one shared lesson with per-learner support
 * by anonymous letter, pitched at the group's typical level rather than the
 * weakest, unknown levels said as unknown. Fictional data only, no model
 * calls. Run with `npm test`.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { BlueprintSchema, cleanBlueprint } from "../src/lib/blueprint.ts";
import {
  cleanSupport,
  describeGroupLearners,
  learnerRefs,
  letterOf,
  pitchOf,
  placeOf,
} from "../src/lib/differentiation.ts";
import { describeLearners, learnerFacts, plannerLearner, typicalLevel } from "../src/lib/learnerContext.ts";

const NOW = "2026-12-01T10:00:00.000Z";
const counter = () => {
  let n = 0;
  return (kind) => `${kind}-new${++n}`;
};
const learner = (profile, memory) => plannerLearner(learnerFacts(profile), memory);

// Three fictional children in one group, by id only.
const KIDS = [
  { id: "stu-aaa", level: "beginner" },
  { id: "stu-bbb", level: "elementary" },
  { id: "stu-ccc", level: "intermediate" },
];

test("the typical level is the middle of the levels given, not the weakest", () => {
  assert.equal(typicalLevel(["beginner", "elementary", "elementary"]), "elementary");
  assert.equal(typicalLevel(["beginner", "elementary", "intermediate"]), "elementary");
  assert.equal(typicalLevel(["beginner", "intermediate"]), "elementary");
  // An even split one step apart: the lower, where both can work, with stretch for the other.
  assert.equal(typicalLevel(["beginner", "elementary"]), "beginner");
  // Unknown levels are left out, never guessed.
  assert.equal(typicalLevel(["intermediate", undefined, undefined]), "intermediate");
  assert.equal(typicalLevel([undefined, undefined]), undefined);
});

test("no weakest-only default: a mostly-A2 group is pitched at A2, the A1 child supported", () => {
  const text = describeLearners([
    learner({ age: 8, level: "beginner" }),
    learner({ age: 9, level: "elementary" }),
    learner({ age: 9, level: "elementary" }),
  ]);
  assert.ok(text.includes("typical level, Elementary (A2)"));
  assert.ok(text.includes("Do not lower the whole lesson to the weakest learner"));
  assert.ok(text.includes("down to Beginner (A1)") && text.includes("support"));
  assert.ok(!text.includes("for the weakest"));
});

test("a group with a learner whose level is not given says so and guesses nothing", () => {
  const text = describeLearners([learner({ level: "beginner" }), learner({ level: "intermediate" }), learner({})]);
  assert.ok(text.includes("one learner's level not given - do not guess it"));
});

test("learner letters map to student ids in order, with each level's place", () => {
  const refs = learnerRefs(KIDS);
  assert.deepEqual(
    refs.map((r) => [r.ref, r.studentId, r.place]),
    [
      ["A", "stu-aaa", "below"],
      ["B", "stu-bbb", "at"],
      ["C", "stu-ccc", "above"],
    ],
  );
  assert.equal(learnerRefs([KIDS[0]]), undefined, "one learner needs no letters");
  assert.equal(learnerRefs([{ id: "x" }, { id: "y", level: "elementary" }])[0].place, "unknown");
  assert.equal(placeOf(undefined, "elementary"), "unknown");
  assert.deepEqual(pitchOf(["beginner", "intermediate"]), { level: "elementary", basis: "typical" });
  assert.deepEqual(pitchOf([undefined]), { basis: "unknown" });
});

test("the per-learner block has letters, no ids or names, and their own record only when sent", () => {
  const refs = learnerRefs(KIDS);
  const learners = [
    learner({ age: 7, level: "beginner" }, { weak: [{ key: "k1", topic: "Past simple", results: [], mistakes: [], state: "needs_review", due: true }], along: [], solid: [] }),
    learner({ age: 8, level: "elementary" }),
    learner({ age: 9, level: "intermediate" }),
  ];
  const text = describeGroupLearners(learners, refs, { memory: true });
  assert.ok(text.includes("- Learner A: age 7; level Beginner (A1), below the group's typical level"));
  assert.ok(text.includes("Their own weak points from practice: Past simple."));
  assert.ok(text.includes("- Learner C:") && text.includes("above the group's typical level"));
  assert.ok(text.includes("never put a letter"));
  for (const k of KIDS) assert.ok(!text.includes(k.id), "no student id goes to the model");
  const without = describeGroupLearners(learners, refs, { memory: false });
  assert.ok(!without.includes("Past simple") && !without.includes("practice record"));
});

test("support is kept only for letters the lesson has, known kinds and real text", () => {
  const refs = learnerRefs(KIDS);
  assert.equal(letterOf("learner b"), "B");
  assert.equal(letterOf("Mia"), "");
  const out = cleanSupport(
    [
      { learner: "A", kind: "scaffolding", text: "Give a sentence frame: I went to ___.", check: "" },
      { learner: "learner c", kind: "extension", text: "Add a reason with because.", check: "Uses because once" },
      { learner: "D", kind: "focus", text: "There is no learner D." },
      { learner: "B", kind: "mastery", text: "Not a kind." },
      { learner: "B", kind: "focus", text: "   " },
    ],
    refs,
  );
  assert.deepEqual(out, [
    { learner: "A", kind: "scaffolding", text: "Give a sentence frame: I went to ___." },
    { learner: "C", kind: "extension", text: "Add a reason with because.", check: "Uses because once" },
  ]);
  assert.deepEqual(cleanSupport(out, undefined), [], "one learner: none");
});

const raw = (support) => ({
  topic: "My weekend",
  words: ["went", "saw", "ate"],
  goal: "Talk about last weekend",
  approach: "Talk first",
  objectives: [{ id: "n1", text: "Ask and answer about last weekend", skill: "", concept: "", review: false }],
  skills: [],
  prerequisites: [],
  activities: [
    {
      id: "a1",
      type: "conversation",
      title: "Weekend interviews",
      minutes: 12,
      objectives: ["n1"],
      instructions: "Model two questions, then pairs ask each other.",
      materials: [],
      differentiation: "",
      check: "Each answers in a full sentence.",
      practice: "application",
      optional: false,
      ifShort: "One round.",
      ...(support && { support }),
    },
  ],
});

test("a group blueprint keeps support by letter, the letter map and the pitch", () => {
  const refs = learnerRefs(KIDS);
  const parsed = BlueprintSchema.parse(
    raw([
      { learner: "A", kind: "scaffolding", text: "Point to the picture first." },
      { learner: "C", kind: "difficulty", text: "Answer with two sentences." },
      { learner: "B", kind: "dance", text: "A broken entry is dropped alone." },
    ]),
  );
  const bp = cleanBlueprint(parsed, { minutes: 30, now: NOW, newId: counter(), learners: refs, pitch: pitchOf(KIDS.map((k) => k.level)) });
  assert.deepEqual(bp.activities[0].support.map((s) => s.learner), ["A", "C"]);
  assert.deepEqual(bp.learners.map((l) => l.studentId), ["stu-aaa", "stu-bbb", "stu-ccc"]);
  assert.deepEqual(bp.pitch, { level: "elementary", basis: "typical" });
});

test("one learner: the blueprint is exactly as before - no letters, no support, no pitch", () => {
  const parsed = BlueprintSchema.parse(raw([{ learner: "A", kind: "scaffolding", text: "Ignored for one child." }]));
  const bp = cleanBlueprint(parsed, { minutes: 30, now: NOW, newId: counter() });
  assert.ok(!("support" in bp.activities[0]));
  assert.ok(!("learners" in bp) && !("pitch" in bp));
  const old = cleanBlueprint(BlueprintSchema.parse(raw()), { minutes: 30, now: NOW, newId: counter() });
  assert.deepEqual(Object.keys(old).sort(), ["activities", "approach", "issues", "madeAt", "minutes", "objectives", "prerequisites", "skills", "version"]);
});
