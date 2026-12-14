/**
 * FF-008 in the Copilot: "find materials" is the app's own search, not the
 * model's. The model only names the topic; the reply names no resource, so
 * titles and text are never sent to it - not in this turn and not with the
 * chat's history later. Resources closed: it says so. Fictional records only;
 * `fetch` is stubbed, no real model call happens.
 */
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, test } from "node:test";

const ROOT = mkdtempSync(path.join(tmpdir(), "aloudli-copilot-materials-"));
process.chdir(ROOT);
process.env.DEEPSEEK_API_KEY = "test-only";
process.env.DEEPSEEK_BASE_URL = "http://deepseek.invalid";

const store = await import("../src/lib/store.ts");
const answer = await import("../src/lib/copilot/answer.ts");
const resources = await import("../src/lib/resources.ts");

let turnReply = () => ({ answer: "Nothing to do." });
let prompts = [];
const realFetch = globalThis.fetch;
globalThis.fetch = async (_url, init) => {
  const body = JSON.parse(String(init.body));
  prompts.push(body.messages.map((m) => m.content).join("\n"));
  return new Response(
    JSON.stringify({
      choices: [{ message: { content: JSON.stringify(turnReply()) }, finish_reason: "stop" }],
      usage: { prompt_tokens: 100, completion_tokens: 20 },
    }),
    { status: 200, headers: { "content-type": "application/json" } },
  );
};
after(() => {
  globalThis.fetch = realFetch;
});

const tutor = await store.createTutor({ email: "materials@example.test", name: "Tutor M", passwordHash: "x" });
process.env.COPILOT_TUTORS = tutor.id;
process.env.LESSON_PLANS_TUTORS = tutor.id;
process.env.LEARNING_TUTORS = tutor.id;

const student = await store.createStudent("Pipwick Fernhollow", tutor.id);
const plan = await store.createPlan({ tutorId: tutor.id, studentId: student.id, durationMinutes: 45 });
await store.updatePlan(plan.id, {
  cards: [{ id: "c-next", topic: "Farm animals", words: ["cow"], goal: "Name farm animals", source: "tutor", status: "planned", updatedAt: "2026-12-01T00:00:00.000Z" }],
});
const added = await resources.addResource({
  tutorId: tutor.id,
  bytes: new Uint8Array(Buffer.from("Unit 3: Farm animals\nA cow says moo. A hen lays eggs. SECRET-WORKSHEET-LINE")),
  name: "barnyard.txt",
  meta: { title: "Barnyard Book Zeta", kind: "textbook" },
  scope: { kind: "tutor", id: tutor.id },
  rightsConfirmed: true,
});
assert.equal(added.ok, true);

const turn = (body) => answer.handleCopilotTurn(tutor.id, { studentId: student.id, today: "2026-12-14", ...body });

test("find materials: the app searches, the model never sees a title or the text", async () => {
  turnReply = () => ({ answer: "Looking.", intent: "find_materials", find: { topic: "farm animals" } });
  prompts = [];
  const res = await turn({ question: "find me something on farm animals" });
  assert.equal(res.status, 200);
  const m = res.body.materials;
  assert.ok(m, "the result comes with what was found");
  assert.deepEqual(m.resources.map((r) => r.id), [added.resource.id]);
  assert.equal(m.next.cardId, "c-next", "the next lesson is offered as where to use it");
  assert.doesNotMatch(res.body.answer, /Barnyard/, "the reply names no resource");
  assert.match(res.body.answer, /1 resource/);
  assert.equal(prompts.length, 1, "one model call: the interpretation");
  assert.doesNotMatch(prompts[0], /Barnyard|SECRET-WORKSHEET-LINE/);

  // The next turn carries the history to the model: still no title in it.
  turnReply = () => ({ answer: "Fine." });
  prompts = [];
  await turn({ question: "thanks", conversationId: res.body.conversationId });
  assert.doesNotMatch(prompts[0], /Barnyard|SECRET-WORKSHEET-LINE/);
});

test("no topic asks back; nothing found says so; resources closed says so", async () => {
  turnReply = () => ({ answer: "Looking.", intent: "find_materials", find: { topic: "" } });
  assert.match((await turn({ question: "find materials" })).body.answer, /What should I look for/);

  turnReply = () => ({ answer: "Looking.", intent: "find_materials", find: { topic: "volcano eruption" } });
  const none = await turn({ question: "anything on volcanoes?" });
  assert.match(none.body.answer, /Nothing in your resources or lessons matches/);
  assert.equal(none.body.materials, undefined);

  process.env.LEARNING_TUTORS = "";
  turnReply = () => ({ answer: "Looking.", intent: "find_materials", find: { topic: "farm animals" } });
  const closed = await turn({ question: "find farm animals" });
  assert.match(closed.body.answer, /Resources are not open/);
  assert.equal(closed.body.materials, undefined);
  process.env.LEARNING_TUTORS = tutor.id;
});
