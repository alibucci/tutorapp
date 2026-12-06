/**
 * A plan's approved objectives reach the lesson's own build (F08-T02, part 4):
 * the card says which of them it works on, and the design is asked to serve
 * them - not to invent a lesson next to them. A lesson with no such card is
 * asked exactly as before. Fictional data only, model stubbed.
 *
 * Run with `npm test`.
 */
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

process.chdir(mkdtempSync(path.join(tmpdir(), "aloudli-lesson-objectives-")));
process.env.DEEPSEEK_API_KEY = "test-only";

const sent = [];
const answer = {
  topic: "Last weekend",
  words: ["went", "saw", "ate"],
  goal: "Tell a short story about last weekend",
  approach: "Pictures, then the learners tell it back.",
  objectives: [{ id: "n1", text: "Say what they did at the weekend with went, saw and ate", skill: "Past simple", concept: "", review: false }],
  skills: ["Past simple"],
  prerequisites: [],
  activities: [
    {
      id: "a1",
      type: "conversation",
      title: "What did you do?",
      minutes: 20,
      objectives: ["n1"],
      instructions: "Ask each learner one question about the weekend; they answer with went, saw or ate.",
      materials: ["slides"],
      differentiation: "Give the first word when someone is stuck.",
      check: "Each learner says one true sentence.",
      practice: "recall",
      optional: false,
      ifShort: "Two learners only.",
    },
  ],
};
globalThis.fetch = async (_url, init) => {
  const body = JSON.parse(String(init?.body ?? "{}"));
  sent.push(body);
  return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(answer) } }], usage: {} }), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  });
};

const { cardObjectives } = await import("../src/lib/planObjectives.ts");
const { buildBlueprint } = await import("../src/lib/lessonPlan.ts");

const card = { topic: "Last weekend", words: ["went", "saw", "ate"], goal: "Tell a short story", carried: [] };
const learner = { age: 12, level: "beginner", goal: "school", interests: "dragons", shortTasks: false };

const plan = {
  objectives: [
    { id: "o1", text: "Talk about last weekend", successCriteria: "three true sentences", mandatory: true },
    { id: "o2", text: "Say what they ate", successCriteria: "", mandatory: false },
    { id: "o3", text: "An old goal", successCriteria: "", mandatory: false, retiredAt: "2026-12-01T00:00:00.000Z" },
  ],
};

test("a card's objectives are its own, in its order, and retired ones are left out", () => {
  assert.deepEqual(cardObjectives({ objectiveIds: ["o2", "o1", "o3", "gone"] }, plan), [
    { text: "Say what they ate" },
    { text: "Talk about last weekend", successCriteria: "three true sentences" },
  ]);
  assert.deepEqual(cardObjectives({}, plan), [], "no structure on the card: nothing to serve");
});

test("the lesson's design is asked to serve the plan's objectives", async () => {
  sent.length = 0;
  await buildBlueprint({
    learners: [learner],
    minutes: 30,
    card,
    had: [],
    objectives: cardObjectives({ objectiveIds: ["o1", "o2"] }, plan),
  });
  const call = sent.at(-1);
  const user = call.messages[1].content;
  const system = call.messages[0].content;
  assert.match(user, /This lesson serves these objectives from the plan/);
  assert.match(user, /- Talk about last weekend - check: three true sentences/);
  assert.match(user, /- Say what they ate/);
  assert.match(system, /already\s+approved/);
  assert.match(system, /must serve them/);
});

test("a lesson with no objectives on its card is asked exactly as before", async () => {
  sent.length = 0;
  await buildBlueprint({ learners: [learner], minutes: 30, card, had: [], objectives: [] });
  const call = sent.at(-1);
  assert.doesNotMatch(call.messages[1].content, /serves these objectives/);
  assert.doesNotMatch(call.messages[0].content, /already\s+approved/);
});
