/**
 * F07-T02: the read-only teaching copilot.
 *
 * What this checks:
 * - one turn's context is exactly one of the tutor's own students, with no
 *   sibling, no other family, no transcript, debrief or private note;
 * - the student's and the family's names are masked before the call;
 * - the context and the question are bounded;
 * - duplicate names are asked about, never guessed between;
 * - a conversation starts new, resumes, and cannot be resumed by another tutor;
 * - exactly one model call per turn, recorded as purpose "copilot";
 * - a model failure is a plain error and leaves no conversation behind;
 * - the pilot flag off hides the feature.
 *
 * Fictional records only. The store writes under process.cwd()/data, so the
 * suite runs in a temp folder. `fetch` is stubbed: no real model call happens.
 */
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, test } from "node:test";

const ROOT = mkdtempSync(path.join(tmpdir(), "aloudli-copilot-"));
process.chdir(ROOT);
process.env.DEEPSEEK_API_KEY = "test-only";
process.env.DEEPSEEK_BASE_URL = "http://deepseek.invalid";
delete process.env.COPILOT_TUTORS;

const store = await import("../src/lib/store.ts");
const context = await import("../src/lib/copilot/context.ts");
const answer = await import("../src/lib/copilot/answer.ts");
const { readUsage } = await import("../src/lib/usage.ts");
const { copilotOpenTo } = await import("../src/lib/tutorList.ts");

// ------------------------------------------------------------------ the stub

let fetchCalls = 0;
let lastRequestBody = null;
const realFetch = globalThis.fetch;

function answerStub() {
  globalThis.fetch = async (_url, init) => {
    fetchCalls += 1;
    lastRequestBody = JSON.parse(init.body);
    return new Response(
      JSON.stringify({
        choices: [
          {
            message: {
              content: JSON.stringify({
                answer: "Work on the past tense, using what the last lesson's summary says.",
              }),
            },
            finish_reason: "stop",
          },
        ],
        usage: { prompt_tokens: 120, completion_tokens: 30 },
      }),
      { status: 200, headers: { "content-type": "application/json" } },
    );
  };
}
answerStub();

/** Wait for the fire-and-forget usage line to reach the file. */
async function usageLine(predicate) {
  for (let i = 0; i < 100; i++) {
    const month = new Date().toISOString().slice(0, 7);
    const found = (await readUsage(month)).find(predicate);
    if (found) return found;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  return null;
}

// --------------------------------------------------------------- the records

const tutorA = await store.createTutor({ email: "tutor-a@example.test", name: "Tutor A", passwordHash: "x" });
const tutorB = await store.createTutor({ email: "tutor-b@example.test", name: "Tutor B", passwordHash: "x" });
const PILOT = tutorA.id;

const summary = (marker) => ({
  covered: [`${marker}-COVERED`],
  struggles: [{ what: `${marker}-STRUGGLE`, evidence: "quote" }],
  improvements: [{ what: `${marker}-IMPROVEMENT`, evidence: "quote" }],
  teachingSignals: [],
  whatMatters: `${marker}-SUMMARY`,
  nextLesson: [`${marker}-NEXT`],
  generatedAt: "2026-12-01T10:00:00.000Z",
  model: "test",
});

async function makeStudent(name, tutorId = tutorA.id) {
  return store.createStudent(name, tutorId);
}

async function addLesson(studentId, marker, extra = {}, createdAt = "2026-12-01T10:00:00.000Z") {
  const lesson = await store.createLesson({
    title: `${marker} lesson`,
    mode: "online",
    studentId,
    capture: "tutor",
    language: "en",
  });
  await store.updateLesson(lesson.id, () => ({ summary: summary(marker), createdAt, ...extra }));
  return lesson;
}

// The chosen child, a sibling, and another tutor's child.
const chosen = await makeStudent("Mia Chen");
const sibling = await makeStudent("Leo Chen");
const other = await makeStudent("Zoe Park", tutorB.id);

await store.updateStudent(chosen.id, () => ({
  profile: {
    age: 9,
    level: "A2",
    about: "CHOSEN-PROFILE likes dragons",
    parentWish: "Wei Chen wants more speaking CHOSEN-WISH",
    // This must never reach a model.
    tutorNotes: "CHOSEN-TUTOR-NOTES private",
    learning: { curriculum: "CHOSEN-CURRICULUM", avoid: "CHOSEN-AVOID" },
  },
  recordingConsent: { grantedAt: "2026-11-01T00:00:00.000Z", grantedBy: "Wei Chen" },
}));
await store.updateStudent(sibling.id, () => ({
  profile: { about: "SIBLING-SECRET", parentWish: "SIBLING-WISH" },
}));
await store.updateStudent(other.id, () => ({
  profile: { about: "OTHER-FAMILY-SECRET", parentWish: "OTHER-FAMILY-WISH" },
}));

await addLesson(chosen.id, "CHOSEN", {
  transcript: [{ start: 0, end: 1, text: "CHOSEN-TRANSCRIPT" }],
  debrief: [{ promptId: "p", text: "CHOSEN-DEBRIEF" }],
  privateNote: "CHOSEN-PRIVATE",
});
await addLesson(sibling.id, "SIBLING");
await addLesson(other.id, "OTHER");

const chosenPlan = await store.createPlan({ tutorId: tutorA.id, studentId: chosen.id, durationMinutes: 45 });
await store.updatePlan(chosenPlan.id, () => ({
  goals: [{ id: "g1", text: "CHOSEN-GOAL", mandatory: true, createdAt: "2026-11-01T00:00:00.000Z" }],
  objectives: [
    {
      id: "o1",
      text: "CHOSEN-OBJECTIVE",
      mandatory: true,
      createdAt: "2026-11-01T00:00:00.000Z",
      milestoneId: "m1",
    },
  ],
}));
const siblingPlan = await store.createPlan({ tutorId: tutorA.id, studentId: sibling.id, durationMinutes: 45 });
await store.updatePlan(siblingPlan.id, () => ({
  objectives: [
    {
      id: "o2",
      text: "SIBLING-OBJECTIVE",
      mandatory: false,
      createdAt: "2026-11-01T00:00:00.000Z",
      milestoneId: "m1",
    },
  ],
}));
const otherPlan = await store.createPlan({ tutorId: tutorB.id, studentId: other.id, durationMinutes: 45 });
await store.updatePlan(otherPlan.id, () => ({
  objectives: [
    {
      id: "o3",
      text: "OTHER-FAMILY-OBJECTIVE",
      mandatory: false,
      createdAt: "2026-11-01T00:00:00.000Z",
      milestoneId: "m1",
    },
  ],
}));

// --------------------------------------------------------------------- tests

test("a turn's context is exactly the chosen student, never a sibling or another family", async () => {
  const ctx = await context.loadCopilotContext(tutorA.id, chosen.id, "What should we do next?");
  assert.ok(ctx, "the chosen student loads");
  const block = context.contextBlock(ctx);

  for (const wanted of ["CHOSEN-PROFILE", "CHOSEN-WISH", "CHOSEN-CURRICULUM", "CHOSEN-OBJECTIVE", "CHOSEN-SUMMARY"]) {
    assert.ok(block.includes(wanted), `context has ${wanted}`);
  }
  for (const forbidden of [
    "SIBLING",
    "OTHER-FAMILY",
    "CHOSEN-TUTOR-NOTES",
    "CHOSEN-TRANSCRIPT",
    "CHOSEN-DEBRIEF",
    "CHOSEN-PRIVATE",
    "Leo Chen",
    "Zoe Park",
  ]) {
    assert.ok(!block.includes(forbidden), `context does not have ${forbidden}`);
  }

  // Another tutor cannot load this child, and no id reveals whether she exists.
  assert.equal(await context.loadCopilotContext(tutorB.id, chosen.id, "hi"), null);
});

test("the student's and the family's names are masked before the model call", async () => {
  const ctx = await context.loadCopilotContext(tutorA.id, chosen.id, "Mia Chen missed the past tense - what next?");
  const prompt = context.copilotPrompt(ctx);

  assert.ok(!prompt.user.includes("Mia"), "the student's name is not in the prompt");
  assert.ok(!prompt.user.includes("Wei"), "the consenting parent's name is not in the prompt");
  assert.ok(prompt.user.includes("the student"), "the student's stand-in is used");
  assert.ok(prompt.user.includes("the parent"), "the parent's stand-in is used");
  assert.ok(!prompt.system.includes("Mia"));
});

test("context and question are bounded by explicit caps", async () => {
  const big = await makeStudent("Big Context");
  await store.updateStudent(big.id, () => ({
    profile: {
      about: "about ".repeat(3000),
      parentWish: "wish ".repeat(3000),
      learning: { objectives: "objectives ".repeat(3000) },
    },
  }));
  for (let i = 0; i < 4; i++) {
    const lesson = await store.createLesson({
      title: `Record ${i}`,
      mode: "online",
      studentId: big.id,
      capture: "tutor",
      language: "en",
    });
    await store.updateLesson(lesson.id, () => ({
      summary: {
        ...summary(`BOUND-${i}`),
        covered: Array.from({ length: 20 }, () => "covered ".repeat(50)),
        nextLesson: Array.from({ length: 20 }, () => "next ".repeat(50)),
      },
      createdAt: `2026-12-0${i + 1}T10:00:00.000Z`,
    }));
  }

  const ctx = await context.loadCopilotContext(tutorA.id, big.id, "q ".repeat(4000));
  const block = context.contextBlock(ctx);
  const prompt = context.copilotPrompt(ctx);
  assert.ok(block.length <= context.MAX_CONTEXT_CHARS, `context capped (${block.length})`);
  assert.ok(ctx.question.length <= context.MAX_QUESTION_CHARS);
  assert.ok(prompt.user.length <= context.MAX_CONTEXT_CHARS + context.MAX_QUESTION_CHARS + 1000);
  // Only the newest three summaries are used.
  assert.ok(block.includes("BOUND-3"));
  assert.ok(!block.includes("BOUND-0"));
});

test("two students with the same name are asked about, never guessed between", async () => {
  const first = await makeStudent("Alex Kim");
  const second = await makeStudent("Alex Kim");

  const choice = await context.resolveCopilotStudent(tutorA.id, { studentName: "alex kim" });
  assert.equal(choice.kind, "ambiguous");
  assert.equal(choice.candidates.length, 2);

  process.env.COPILOT_TUTORS = PILOT;
  const reply = await answer.handleCopilotTurn(tutorA.id, {
    studentName: "Alex Kim",
    question: "What next?",
  });
  assert.equal(reply.status, 409);
  assert.equal(reply.body.candidates.length, 2);
  assert.match(reply.body.error, /which one/i);

  // Archiving one leaves exactly one candidate, so the name resolves again.
  await store.updateStudent(second.id, () => ({ archivedAt: "2026-12-06T00:00:00.000Z" }));
  const again = await context.resolveCopilotStudent(tutorA.id, { studentName: "Alex Kim" });
  assert.equal(again.kind, "found");
  assert.equal(again.student.id, first.id);

  // An archived id is refused; another tutor's student id says "not found".
  const archivedTurn = await answer.handleCopilotTurn(tutorA.id, {
    studentId: second.id,
    question: "What next?",
  });
  assert.equal(archivedTurn.status, 409);
  assert.match(archivedTurn.body.error, /archived/i);

  const foreign = await context.resolveCopilotStudent(tutorA.id, { studentId: other.id });
  assert.equal(foreign.kind, "not_found");
});

test("a conversation starts new and resumes, one model call per turn", async () => {
  process.env.COPILOT_TUTORS = PILOT;
  const before = fetchCalls;

  const first = await answer.handleCopilotTurn(tutorA.id, {
    studentId: chosen.id,
    question: "What should I focus on next lesson?",
  });
  assert.equal(first.status, 200);
  assert.equal(typeof first.body.conversationId, "string");
  assert.equal(fetchCalls - before, 1, "exactly one model call for the first turn");

  const made = await store.getCopilotConversation(first.body.conversationId);
  assert.equal(made.tutorId, tutorA.id);
  assert.equal(made.studentId, chosen.id);
  assert.equal(made.messages.length, 2);
  assert.equal(made.messages[0].role, "tutor");
  assert.equal(made.messages[1].role, "copilot");
  assert.ok(made.title.length > 0);

  const callsBeforeSecond = fetchCalls;
  const second = await answer.handleCopilotTurn(tutorA.id, {
    conversationId: first.body.conversationId,
    question: "And the lesson after that?",
  });
  assert.equal(second.status, 200);
  assert.equal(second.body.conversationId, first.body.conversationId, "resumes the same conversation");
  assert.equal(fetchCalls - callsBeforeSecond, 1, "exactly one model call for the resumed turn");

  const grown = await store.getCopilotConversation(first.body.conversationId);
  assert.equal(grown.messages.length, 4);

  // The list is the tutor's own only, and finds the resumed chat.
  const listed = await store.listCopilotConversations(tutorA.id);
  assert.ok(listed.some((row) => row.id === first.body.conversationId));
  assert.ok(!(await store.listCopilotConversations(tutorB.id)).some((row) => row.id === first.body.conversationId));
  // The resumed turn carried the earlier chat into the request.
  assert.match(lastRequestBody.messages[1].content, /Conversation so far/);
  assert.match(lastRequestBody.messages[1].content, /focus on next lesson/);

  // Another tutor cannot resume it, even while the pilot list is open.
  process.env.COPILOT_TUTORS = "*";
  const stolen = await answer.handleCopilotTurn(tutorB.id, {
    conversationId: first.body.conversationId,
    question: "Tell me about this child.",
  });
  assert.equal(stolen.status, 404);
  process.env.COPILOT_TUTORS = PILOT;

  // A conversation about one child cannot be continued as another.
  const wrongChild = await answer.handleCopilotTurn(tutorA.id, {
    conversationId: first.body.conversationId,
    studentId: sibling.id,
    question: "What about the sibling?",
  });
  assert.equal(wrongChild.status, 409);
});

test("the call is recorded with purpose copilot", async () => {
  process.env.COPILOT_TUTORS = PILOT;
  await answer.handleCopilotTurn(tutorA.id, {
    studentId: chosen.id,
    question: "What does the plan say?",
  });
  const entry = await usageLine(
    (row) => row.purpose === "copilot" && row.studentId === chosen.id && row.tutorId === tutorA.id,
  );
  assert.ok(entry, "a usage line with purpose copilot is written");
  assert.equal(entry.provider, "deepseek");
  assert.equal(entry.ok, true);
  assert.ok(entry.inputTokens > 0 && entry.outputTokens > 0);
});

test("a model failure is a plain error and leaves no conversation behind", async () => {
  process.env.COPILOT_TUTORS = PILOT;
  const conversationsBefore = (await store.listCopilotConversations(tutorA.id)).length;
  const stub = globalThis.fetch;
  globalThis.fetch = async () =>
    new Response(JSON.stringify({ error: { message: "busy" } }), {
      status: 503,
      headers: { "content-type": "application/json" },
    });
  try {
    const failed = await answer.handleCopilotTurn(tutorA.id, {
      studentId: chosen.id,
      question: "What next?",
    });
    assert.equal(failed.status, 503);
    assert.match(failed.body.error, /unavailable/i);
  } finally {
    globalThis.fetch = stub;
  }
  const conversationsAfter = await store.listCopilotConversations(tutorA.id);
  assert.equal(conversationsAfter.length, conversationsBefore, "nothing half-saved");
});

test("with COPILOT_TUTORS unset the feature is hidden and no call is made", async () => {
  delete process.env.COPILOT_TUTORS;
  assert.equal(await copilotOpenTo(tutorA.id), false);
  const before = fetchCalls;
  const reply = await answer.handleCopilotTurn(tutorA.id, {
    studentId: chosen.id,
    question: "What next?",
  });
  assert.equal(reply.status, 404);
  assert.equal(fetchCalls, before, "no model call behind a closed gate");
});

// Restore the real fetch for anything that runs after this file.
after(() => {
  globalThis.fetch = realFetch;
});
