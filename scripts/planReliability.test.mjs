/**
 * The lesson plan step holds (F04-T06, H019): wording a little over a limit is
 * cut and said, never the whole plan thrown away; an answer cut off at the
 * token limit is asked again shorter and then handed to the fallback model;
 * a failure is named by kind, and the tutor is told what happened in plain
 * words. Fictional data only; the model is a stub, nothing is paid for.
 * Run with `npm test`.
 */
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { BLUEPRINT_TOPIC_MAX, BlueprintSchema, clip, wasClipped } from "../src/lib/blueprint.ts";
import { InvalidOutput, MODEL, MODEL_FAST, ModelUnavailable, WRITING, complete, failureKind } from "../src/lib/llm.ts";
import { TOPIC_MAX } from "../src/lib/planShared.ts";
import { planFailure } from "../src/lib/plans.ts";
import { z } from "zod";

// The usage log is written under the working directory: keep it out of the repo.
process.chdir(mkdtempSync(path.join(tmpdir(), "aloudli-plan-")));
process.env.DEEPSEEK_API_KEY = "test-only";

const objective = (over = {}) => ({ id: "n1", text: "Ask and answer about last weekend", skill: "", concept: "", review: false, ...over });
const activity = (over = {}) => ({
  id: "a1",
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
  objectives: [objective()],
  skills: ["Past simple"],
  prerequisites: [],
  activities: [activity()],
  ...over,
});
const long = (n) => Array.from({ length: n }, (_, i) => `word${i}`).join(" ").slice(0, n);

// --- the plan's limits --------------------------------------------------------

test("a card's topic always fits the plan: both allow the same length", () => {
  assert.equal(BLUEPRINT_TOPIC_MAX, TOPIC_MAX);
  // The audit's scenario D: 62 characters, which the plan used to refuse.
  const topic = "Communicating with international clients: emails and meetings";
  assert.equal(BlueprintSchema.safeParse(raw({ topic })).data?.topic, topic);
});

test("wording over a limit is cut at a word and marked, not the whole plan refused", () => {
  const r = BlueprintSchema.safeParse(
    raw({
      topic: long(200),
      goal: long(300),
      objectives: [objective({ text: long(400) })],
      activities: [activity({ title: long(150), instructions: long(2000), differentiation: long(900), check: long(500) })],
    }),
  );
  assert.ok(r.success, JSON.stringify(r.error?.issues));
  const b = r.data;
  assert.ok(b.topic.length <= BLUEPRINT_TOPIC_MAX && wasClipped(b.topic));
  assert.ok(b.goal.length <= 140 && wasClipped(b.goal));
  assert.ok(b.objectives[0].text.length <= 200);
  assert.ok(b.activities[0].title.length <= 80);
  assert.ok(b.activities[0].instructions.length <= 900);
  // Optional text used to become "" when too long: now it is kept, cut.
  assert.ok(b.activities[0].differentiation.length > 0 && b.activities[0].differentiation.length <= 400);
  assert.ok(b.activities[0].check.length > 0);
});

test("too many objectives or activities: the first ones are kept", () => {
  const objectives = Array.from({ length: 9 }, (_, i) => objective({ id: `n${i + 1}` }));
  const activities = Array.from({ length: 20 }, (_, i) => activity({ id: `a${i + 1}` }));
  const r = BlueprintSchema.safeParse(raw({ objectives, activities }));
  assert.ok(r.success);
  assert.equal(r.data.objectives.length, 6);
  assert.equal(r.data.activities.length, 14);
});

test("a 'word' too long to be one is dropped, not cut in half", () => {
  const r = BlueprintSchema.safeParse(raw({ words: ["went", "saw", "ate", "communicate with clients by email"] }));
  assert.deepEqual(r.data?.words, ["went", "saw", "ate"]);
});

test("what is still wrong is still refused: no topic, no objectives", () => {
  assert.equal(BlueprintSchema.safeParse(raw({ topic: "" })).success, false);
  assert.equal(BlueprintSchema.safeParse(raw({ objectives: [] })).success, false);
});

test("clip: short text untouched; long text cut at a word boundary with one mark", () => {
  assert.equal(clip("Past simple", 60), "Past simple");
  const c = clip("Ask and answer questions about last weekend with went, saw and ate", 30);
  assert.ok(c.length <= 30 && c.endsWith("…") && !c.endsWith(" …"));
  assert.equal(c.split("…").length, 2);
  assert.equal(clip(undefined, 10), "");
});

test("the plan's JSON Schema still tells the model its limits", () => {
  const schema = z.toJSONSchema(BlueprintSchema, { io: "output" });
  assert.equal(schema.properties.goal.maxLength, 140);
  assert.equal(schema.properties.topic.maxLength, BLUEPRINT_TOPIC_MAX);
});

// --- the model call -----------------------------------------------------------

const Small = z.object({ answer: z.string().min(1).max(20) });

/** A stub DeepSeek: each call takes the next reply; records what was sent. */
function stub(replies) {
  const sent = [];
  globalThis.fetch = async (_url, init) => {
    const body = JSON.parse(String(init.body));
    sent.push(body);
    const next = replies.shift();
    if (next instanceof Error) throw next;
    const { content, finish = "stop" } = next;
    return new Response(
      JSON.stringify({ choices: [{ message: { content }, finish_reason: finish }], usage: { prompt_tokens: 100, completion_tokens: 50 } }),
      { status: 200, headers: { "Content-Type": "application/json" } },
    );
  };
  return sent;
}

const call = (over = {}) => complete({ system: "Test.", user: "Answer.", schema: Small, schemaName: "Small", model: "pro", ...over });

test("an answer cut off at the token limit is asked again shorter, without resending the cut text", async () => {
  const sent = stub([{ content: '{"answer": "a very lo', finish: "length" }, { content: '{"answer": "ok"}' }]);
  assert.deepEqual(await call(), { answer: "ok" });
  const second = sent[1].messages;
  assert.match(second.at(-1).content, /cut off/);
  assert.ok(!second.some((m) => m.role === "assistant"), "the cut-off text is not sent back");
});

test("cut off twice: a truncation failure, and the fallback model is asked", async () => {
  const cut = { content: '{"answer": "a very lo', finish: "length" };
  const sent = stub([cut, cut, { content: '{"answer": "ok"}' }]);
  assert.deepEqual(await call({ fallbackModel: "flash" }), { answer: "ok" });
  assert.equal(sent[2].model, "flash");

  stub([cut, cut]);
  await assert.rejects(call(), (e) => e instanceof ModelUnavailable && failureKind(e) === "truncated");
});

test("wrong shape twice: invalid; the fallback is asked only where the caller allows it", async () => {
  const bad = { content: '{"answer": ""}' };
  stub([bad, bad]);
  await assert.rejects(call({ fallbackModel: "flash" }), (e) => e instanceof InvalidOutput && failureKind(e) === "invalid");

  const sent = stub([bad, bad, { content: '{"answer": "ok"}' }]);
  assert.deepEqual(await call({ fallbackModel: "flash", fallbackOnInvalid: true }), { answer: "ok" });
  assert.equal(sent[2].model, "flash");
});

test("no answer in time is a timeout, told apart from a cut-off answer", async () => {
  const timeout = new DOMException("The operation timed out.", "TimeoutError");
  stub([timeout]);
  await assert.rejects(call(), (e) => failureKind(e) === "timeout");
  stub([new TypeError("fetch failed")]);
  await assert.rejects(call(), (e) => failureKind(e) === "unreachable");
});

test("lessons and homework are written by the fast model first; the thinking one only when it fails", async () => {
  assert.equal(WRITING.model, MODEL_FAST);
  assert.equal(WRITING.fallbackModel, MODEL);
  assert.ok(WRITING.fallbackTimeoutMs >= 150_000, "the thinking model needs about two minutes for a plan");
  const ok = { content: '{"answer": "ok"}' };
  let sent = stub([ok]);
  await complete({ system: "T.", user: "A.", schema: Small, schemaName: "Small", ...WRITING });
  assert.deepEqual(sent.map((b) => b.model), [MODEL_FAST]);
  sent = stub([new DOMException("timed out", "TimeoutError"), ok]);
  await complete({ system: "T.", user: "A.", schema: Small, schemaName: "Small", ...WRITING });
  assert.deepEqual(sent.map((b) => b.model), [MODEL_FAST, MODEL]);
});

// --- what the tutor is told ---------------------------------------------------

test("each kind of failure is said in plain words, with what to do; nothing internal", () => {
  const busy = planFailure(new ModelUnavailable("pro took longer than 90 s", "timeout"));
  assert.match(busy, /busy or did not answer in time/);
  assert.match(planFailure(new ModelUnavailable("cut", "truncated")), /too long to finish/);
  assert.match(planFailure(new InvalidOutput("Model could not produce valid output: goal: Too big")), /shape the app could not use/);
  assert.ok(!planFailure(new InvalidOutput("goal: Too big")).includes("goal"), "no schema talk for the tutor");
});
