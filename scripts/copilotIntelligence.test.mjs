/**
 * F07-T04: student intelligence, memory and teaching recommendations.
 *
 * What this checks:
 * - the brief is exactly one tutor's one student - no sibling, no other
 *   family, no transcript, private note, debrief transcript or profile
 *   `tutorNotes`, and no names inside the model prompt;
 * - observed evidence, tutor observation and AI interpretation are separate
 *   in the structured answer, each with its own kind, and never mixed;
 * - every observed statement carries a source and a real date;
 * - insufficient evidence means no recommendation and a question instead,
 *   even when the model claims a recommendation - the deterministic gate wins;
 * - absence is not treated as weakness: an unrecorded skill is a gap, not a
 *   finding, and it cannot ground a recommendation;
 * - building the brief makes no model call and changes no record (no memory
 *   write; F01 stays the system of record);
 * - exactly one model call per intelligence turn, recorded as purpose
 *   "copilot";
 * - with either pilot off the mode is hidden/inert: an explicit request is a
 *   404 with no model call, and a plainly-worded question falls back to the
 *   ordinary copilot.
 *
 * Fictional records only. The store writes under process.cwd()/data, so the
 * suite runs in a temp folder. `fetch` is stubbed: no real model call happens.
 */
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, test } from "node:test";

const ROOT = mkdtempSync(path.join(tmpdir(), "aloudli-copilot-intelligence-"));
process.chdir(ROOT);
process.env.DEEPSEEK_API_KEY = "test-only";
process.env.DEEPSEEK_BASE_URL = "http://deepseek.invalid";
delete process.env.HOMEWORK_PICTURE_AI;
delete process.env.COPILOT_TUTORS;
delete process.env.LEARNING_TUTORS;

const store = await import("../src/lib/store.ts");
const intelligence = await import("../src/lib/copilot/intelligence.ts");
const answer = await import("../src/lib/copilot/answer.ts");
const { copilotIntelligenceOpenTo } = await import("../src/lib/tutorList.ts");
const { readUsage } = await import("../src/lib/usage.ts");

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

// ------------------------------------------------------------------ the stub

/** One reply per turn; a test swaps it before its own call. */
let reply = () => ({ answer: "Nothing to say." });
let calls = [];
const realFetch = globalThis.fetch;

globalThis.fetch = async (_url, init) => {
  const body = JSON.parse(String(init.body));
  calls.push(body);
  const system = body.messages[0].content;
  let content;
  if (system.includes('"CopilotIntelligence"')) content = reply();
  else if (system.includes('"CopilotTurn"')) content = { answer: "Ordinary copilot answer." };
  else throw new Error(`unexpected model call: ${system.slice(0, 140)}`);
  return new Response(
    JSON.stringify({
      choices: [{ message: { content: JSON.stringify(content) }, finish_reason: "stop" }],
      usage: { prompt_tokens: 120, completion_tokens: 30 },
    }),
    { status: 200, headers: { "content-type": "application/json" } },
  );
};

// --------------------------------------------------------------- the records

const tutorA = await store.createTutor({ email: "intel-a@example.test", name: "Tutor A", passwordHash: "x" });
const tutorB = await store.createTutor({ email: "intel-b@example.test", name: "Tutor B", passwordHash: "x" });
const PILOT = tutorA.id;
process.env.COPILOT_TUTORS = PILOT;
process.env.LEARNING_TUTORS = PILOT;

const AT = {
  profile: "2026-11-01T09:00:00.000Z",
  lesson: "2026-12-01T10:00:00.000Z",
  summary: "2026-12-01T12:00:00.000Z",
  check: "2026-12-01T13:00:00.000Z",
  homeworkSent: "2026-12-02T10:00:00.000Z",
  homeworkDone: "2026-12-03T10:00:00.000Z",
};

const mia = await store.createStudent("Mia Chen", tutorA.id);
const sibling = await store.createStudent("Leo Chen", tutorA.id);
const other = await store.createStudent("Zoe Park", tutorB.id);

// A real lesson for Mia: debrief (tutor's words), summary (the recorded
// summary), a plan check (observed), homework and its marked result.
const lesson = await store.createLesson({
  title: "Mia's lesson",
  mode: "online",
  studentId: mia.id,
  capture: "tutor",
  language: "en",
});
await store.updateLesson(lesson.id, () => ({
  createdAt: AT.lesson,
  debriefAt: "2026-12-01T11:00:00.000Z",
  debrief: [
    { promptId: "p1", text: "MIA-DEBRIEF-SPOKE-MORE", source: "typed" },
    { promptId: "p2", text: "" },
  ],
  // Never sent to a model.
  privateNote: "MIA-PRIVATE-NOTE",
  transcript: [{ start: 0, end: 1, text: "MIA-TRANSCRIPT" }],
  debriefTranscript: [{ start: 0, end: 1, text: "MIA-DEBRIEF-TRANSCRIPT" }],
  summary: {
    covered: ["MIA-SUMMARY-COVERED"],
    struggles: [{ what: "MIA-SUMMARY-STRUGGLE", evidence: "quote" }],
    improvements: [{ what: "MIA-SUMMARY-IMPROVEMENT", evidence: "quote" }],
    teachingSignals: [],
    whatMatters: "MIA-SUMMARY-MATTERS",
    nextLesson: ["MIA-SUMMARY-NEXT"],
    generatedAt: AT.summary,
    model: "test",
  },
  planCheck: { done: ["MIA-CHECK-DONE"], partial: [], missed: ["MIA-CHECK-MISSED"], unclear: [], at: AT.check },
  homework: {
    focus: "MIA-HOMEWORK-FOCUS",
    sentAt: AT.homeworkSent,
    exercises: [{ kind: "choose", title: "MIA-GAME", topic: "Past simple", rounds: [] }],
    results: [
      {
        kind: "choose",
        index: 0,
        topic: "Past simple",
        right: 3,
        total: 4,
        firstRight: 3,
        firstTotal: 4,
        finishedAt: AT.homeworkDone,
      },
    ],
  },
}));

const plan = await store.createPlan({ tutorId: tutorA.id, studentId: mia.id, durationMinutes: 45 });
await store.updatePlan(plan.id, () => ({
  goals: [{ id: "g1", text: "MIA-GOAL", mandatory: true, createdAt: AT.profile }],
  milestones: [{ id: "m1", text: "MIA-MILESTONE", mandatory: true, createdAt: AT.profile }],
  objectives: [
    { id: "o1", text: "MIA-OBJECTIVE-WORKED-ON", mandatory: true, createdAt: AT.profile, milestoneId: "m1" },
    { id: "o2", text: "MIA-OBJECTIVE-UNCHECKED", mandatory: false, createdAt: AT.profile, milestoneId: "m1" },
  ],
  cards: [
    {
      id: "card-1",
      topic: "MIA-CARD",
      words: ["dragon"],
      goal: "MIA-CARD-GOAL",
      source: "tutor",
      status: "done",
      updatedAt: AT.lesson,
      createdAt: AT.profile,
      lessonId: lesson.id,
      objectiveIds: ["o1"],
    },
  ],
}));

await store.updateStudent(mia.id, () => ({
  profile: {
    age: 9,
    level: "A2",
    about: "MIA-ABOUT likes dragons",
    parentWish: "MIA-WISH more speaking",
    interests: "MIA-INTEREST drawing",
    // Private: never sent to a model.
    tutorNotes: "MIA-PRIVATE-NOTES",
    changed: { at: AT.profile, by: tutorA.id },
    learning: { curriculum: "MIA-CURRICULUM", avoid: "MIA-AVOID" },
  },
  recordingConsent: { grantedAt: AT.profile, grantedBy: "Wei Chen" },
  skills: [
    {
      id: "skill-past",
      topic: "Past simple",
      status: "improving",
      note: "MIA-SKILL-NOTE",
      firstSeen: AT.profile,
      lastSeen: AT.lesson,
      lessonIds: [lesson.id],
      reviewAt: "2026-12-20T00:00:00.000Z",
      evidence: [
        {
          at: AT.lesson,
          source: "lesson",
          lessonId: lesson.id,
          status: "improving",
          assessment: "observation",
          progression: "taught",
        },
        {
          at: AT.homeworkDone,
          source: "homework",
          lessonId: lesson.id,
          right: 3,
          total: 4,
          kind: "choose",
          assessment: "recognition",
          progression: "practised",
        },
      ],
    },
    // No recorded result at all: a gap, never a weakness.
    { id: "skill-conditional", topic: "Conditionals", status: "struggling", note: "MIA-NO-EVIDENCE", firstSeen: AT.profile, lastSeen: AT.profile, lessonIds: [] },
  ],
}));

await store.updateStudent(sibling.id, () => ({ profile: { about: "SIBLING-SECRET" } }));
const siblingLesson = await store.createLesson({
  title: "Sibling lesson",
  mode: "online",
  studentId: sibling.id,
  capture: "tutor",
  language: "en",
});
await store.updateLesson(siblingLesson.id, () => ({
  summary: {
    covered: ["SIBLING-LESSON-SECRET"],
    struggles: [],
    improvements: [],
    teachingSignals: [],
    whatMatters: "SIBLING-SUMMARY-SECRET",
    nextLesson: [],
    generatedAt: AT.summary,
    model: "test",
  },
}));
await store.updateStudent(other.id, () => ({
  profile: { about: "OTHER-FAMILY-SECRET", parentWish: "OTHER-FAMILY-WISH" },
}));

/** A student with nothing recorded: no lesson, no plan, no evidence. */
const blank = await store.createStudent("Blank Record", tutorA.id);
await store.updateStudent(blank.id, () => ({ profile: { about: "BLANK-ABOUT" } }));

// --------------------------------------------------------------------- tests

function goodReply(brief) {
  const skill = brief.observed.find((item) => item.source === "Skill status" && item.strength === "result");
  const result = brief.observed.find((item) => item.source === "Homework result");
  const uses = [skill?.id, result?.id].filter(Boolean);
  return {
    answer: "The record supports a short review of the past simple next.",
    sufficient: true,
    interpretation: "AI-INTERPRETATION: the past simple is developing and the homework supports another short review.",
    confidence: "medium",
    uses,
    missing: ["A newer marked game would make this firmer."],
    question: "",
    recommendation: {
      activity: "Smart Review",
      text: "AI-RECOMMENDATION: a 10-minute Smart Review on the past simple.",
      uses,
    },
  };
}

function inventedReply() {
  return {
    answer: "INVENTED-ANSWER: the student has mastered everything.",
    sufficient: true,
    interpretation: "INVENTED-INTERPRETATION",
    confidence: "high",
    uses: ["skill:invented"],
    missing: [],
    question: "",
    recommendation: { activity: "Curriculum change", text: "INVENTED-RECOMMENDATION", uses: ["skill:invented"] },
  };
}

test("the brief is one tutor's one student, with no sibling, private note or transcript", async () => {
  const brief = await intelligence.loadIntelligenceBrief(tutorA.id, mia.id);
  assert.ok(brief, "the chosen student's brief loads");
  const text = JSON.stringify(brief);

  for (const wanted of [
    "MIA-ABOUT",
    "MIA-WISH",
    "MIA-CURRICULUM",
    "MIA-DEBRIEF-SPOKE-MORE",
    "MIA-OBJECTIVE-WORKED-ON",
    "MIA-SUMMARY-COVERED",
    "MIA-CHECK-DONE",
    "Past simple",
  ]) {
    assert.ok(text.includes(wanted), `the brief has ${wanted}`);
  }
  for (const forbidden of [
    "SIBLING",
    "OTHER-FAMILY",
    "MIA-PRIVATE-NOTES",
    "MIA-PRIVATE-NOTE",
    "MIA-TRANSCRIPT",
    "MIA-DEBRIEF-TRANSCRIPT",
    "Wei Chen",
    "Mia Chen",
    "Leo Chen",
    "Zoe Park",
  ]) {
    assert.ok(!text.includes(forbidden), `the brief does not have ${forbidden}`);
  }

  // Another tutor cannot load this child, and no id reveals whether she exists.
  assert.equal(await intelligence.loadIntelligenceBrief(tutorB.id, mia.id), null);
  assert.equal(await intelligence.loadIntelligenceBrief(tutorA.id, other.id), null);
});

test("the brief is built from records with no model call and no write", async () => {
  const beforeCalls = calls.length;
  const beforeStudent = JSON.stringify(await store.getStudent(mia.id));
  const beforePlan = JSON.stringify(await store.getPlan(plan.id));
  const beforeLessons = JSON.stringify(await store.listLessons(mia.id));

  const brief = await intelligence.loadIntelligenceBrief(tutorA.id, mia.id);
  assert.ok(brief);

  assert.equal(calls.length, beforeCalls, "no model call to build the brief");
  assert.equal(JSON.stringify(await store.getStudent(mia.id)), beforeStudent, "no student write");
  assert.equal(JSON.stringify(await store.getPlan(plan.id)), beforePlan, "no plan write");
  assert.equal(JSON.stringify(await store.listLessons(mia.id)), beforeLessons, "no lesson write");
  assert.deepEqual((await store.getStudent(mia.id)).memoryLog ?? [], [], "no memory record is created");
});

test("observed, tutor and AI statements are separate, sourced and dated", async () => {
  const brief = await intelligence.loadIntelligenceBrief(tutorA.id, mia.id);
  assert.ok(brief);
  reply = () => goodReply(brief);
  const before = calls.length;

  const res = await answer.handleCopilotTurn(tutorA.id, {
    studentId: mia.id,
    question: "What does this student need next?",
    mode: "intelligence",
  });
  assert.equal(res.status, 200);
  assert.equal(calls.length - before, 1, "exactly one model call for the turn");

  const result = res.body.intelligence;
  assert.ok(result, "the structured answer comes back");
  assert.ok(result.observed.length > 0, "there is observed evidence");
  assert.ok(result.tutor.length > 0, "there is a tutor observation");
  assert.equal(result.ai.kind, "ai");

  // Three kinds, each labelled by kind, never mixed.
  for (const item of result.observed) {
    assert.equal(item.kind, "observed");
    assert.ok(item.source && item.source.length > 0, "observed evidence names its source");
    assert.ok(item.at && !Number.isNaN(Date.parse(item.at)), `observed evidence has a real date (${item.at})`);
    assert.ok(!item.text.includes("AI-INTERPRETATION"), "an AI reading is not in observed evidence");
    assert.ok(!item.text.includes("AI-RECOMMENDATION"));
  }
  for (const item of result.tutor) {
    assert.equal(item.kind, "tutor");
    assert.ok(item.source && item.source.length > 0);
    assert.ok(!item.text.includes("AI-INTERPRETATION"), "an AI reading is not a tutor observation");
  }
  assert.ok(result.ai.text.includes("AI-INTERPRETATION"));
  assert.ok(!result.observed.some((item) => item.text.includes("AI-INTERPRETATION")));
  assert.ok(!result.tutor.some((item) => item.text.includes("AI-INTERPRETATION")));

  // The recommendation is AI, is grounded in observed ids, and says so.
  assert.equal(result.sufficient, true);
  assert.equal(result.question, null);
  assert.equal(result.limitation, null);
  assert.ok(result.ai.uses.length > 0);
  assert.ok(result.ai.recommendation);
  assert.equal(result.ai.recommendation.activity, "Smart Review");
  assert.ok(result.ai.recommendation.text.includes("AI-RECOMMENDATION"));
  assert.ok(result.ai.recommendation.uses.every((id) => result.observed.some((row) => row.id === id)));
  assert.ok(result.ai.missing.length > 0, "it says what evidence is missing");
  assert.equal(result.ai.confidence, "medium");

  // The prompt keeps the three sections apart and masks names.
  const last = calls.at(-1);
  const prompt = `${last.messages[0].content}\n\n${last.messages[1].content}`;
  assert.match(prompt, /OBSERVED EVIDENCE/);
  assert.match(prompt, /TUTOR OBSERVATION/);
  assert.match(prompt, /AI INTERPRETATION/);
  assert.match(prompt, /NOT RECORDED YET/);
  assert.ok(!prompt.includes("Mia Chen"), "the student's name is masked");
  assert.ok(!prompt.includes("Wei Chen"), "the parent's name is masked");
  assert.ok(prompt.includes("the student"), "the stand-in is used");
  assert.ok(prompt.includes("2026-12-03"), "the homework result's date is quoted");
});

test("insufficient evidence means no recommendation and a question, never an invention", async () => {
  reply = () => inventedReply();
  const before = calls.length;

  const res = await answer.handleCopilotTurn(tutorA.id, {
    studentId: blank.id,
    question: "What does this student need next?",
    mode: "intelligence",
  });
  assert.equal(res.status, 200);
  assert.equal(calls.length - before, 1, "still one model call, so the turn is not guessed around");

  const result = res.body.intelligence;
  assert.ok(result);
  assert.equal(result.sufficient, false, "the deterministic gate refuses an unsupported claim");
  assert.equal(result.ai.recommendation, undefined, "no recommendation comes back");
  assert.ok(result.question, "it asks instead");
  assert.match(result.question, /signal|record|activity|check/i);
  assert.equal(result.ai.confidence, "low");
  assert.ok(
    result.ai.missing.some((item) => /did not cite|Absence of evidence/i.test(item)),
    "it says what is missing",
  );
  assert.ok(!result.ai.text.includes("INVENTED-INTERPRETATION"), "no invented reading on an empty record");

  // The answer the tutor reads never carries the invented recommendation.
  assert.ok(!res.body.answer.includes("INVENTED-RECOMMENDATION"));
  assert.ok(!res.body.answer.includes("mastered everything"));
  assert.ok(/not enough|signal|record/i.test(res.body.answer));
});

test("absence is not treated as weakness and cannot ground a recommendation", async () => {
  const brief = await intelligence.loadIntelligenceBrief(tutorA.id, mia.id);
  assert.ok(brief);

  // Conditionals has no evidence at all: a gap, never a finding.
  const conditional = brief.gaps.find((gap) => gap.topic === "Conditionals");
  assert.ok(conditional, "the unrecorded skill is a gap");
  assert.match(conditional.text, /not a weakness/i);
  assert.ok(!brief.observed.some((item) => item.text.includes("Conditionals")), "it is not presented as observed weakness");
  assert.equal(
    brief.observed.some((item) => item.text.includes("Conditionals") && /needs practice|struggling|weak/i.test(item.text)),
    false,
  );

  // A student with no results at all cannot ground a recommendation, even if
  // the model returns one.
  reply = () => inventedReply();
  const res = await answer.handleCopilotTurn(tutorA.id, {
    studentId: blank.id,
    question: "What is the evidence for this student?",
    mode: "intelligence",
  });
  const result = res.body.intelligence;
  assert.equal(result.sufficient, false);
  assert.equal(result.ai.recommendation, undefined);
  assert.ok(result.question);
  assert.ok(!result.tutor.some((item) => item.text.includes("BLANK-ABOUT") && /weak|struggl/i.test(item.text)));
});

test("a recommendation cannot rest on completion alone when a result exists elsewhere", () => {
  // The brief has a real result elsewhere, so `grounded` is true; the model's
  // recommendation cites only the engagement row. The gate must still drop it.
  const brief = {
    studentId: "synthetic",
    at: "2026-12-07T00:00:00.000Z",
    observed: [
      {
        kind: "observed",
        id: "result:1",
        source: "Skill status",
        at: "2026-12-01T00:00:00.000Z",
        text: "Past simple: developing",
        strength: "result",
      },
      {
        kind: "observed",
        id: "engagement:1",
        source: "Homework",
        at: "2026-12-02T00:00:00.000Z",
        text: "Homework sent and not finished",
        strength: "engagement",
      },
    ],
    tutor: [],
    gaps: [],
    limits: [],
  };
  const raw = {
    answer: "Finish the homework.",
    sufficient: true,
    interpretation: "The child needs to finish.",
    confidence: "high",
    uses: ["engagement:1"],
    missing: [],
    question: "",
    recommendation: {
      activity: "Homework redo",
      text: "Finish the unfinished homework",
      uses: ["engagement:1"],
    },
  };
  const out = intelligence.intelligenceOutcome(brief, raw);
  assert.equal(out.intelligence.sufficient, false);
  assert.equal(out.intelligence.ai.recommendation, undefined, "completion alone cannot ground a recommendation");
  assert.ok(out.intelligence.question, "it asks for a recorded result instead");
});

test("a plainly-worded needs/why/next question uses the mode when both pilots are open", async () => {
  const brief = await intelligence.loadIntelligenceBrief(tutorA.id, mia.id);
  assert.ok(brief);
  reply = () => goodReply(brief);
  const before = calls.length;
  const res = await answer.handleCopilotTurn(tutorA.id, {
    studentId: mia.id,
    question: "What does this student need next?",
  });
  assert.equal(res.status, 200);
  assert.ok(res.body.intelligence, "the intelligence answer comes back without an explicit mode");
  assert.equal(calls.length - before, 1, "still one model call");
  assert.match(calls.at(-1).messages[0].content, /"CopilotIntelligence"/);
});

test("exactly one call per intelligence turn, recorded as purpose copilot", async () => {
  const brief = await intelligence.loadIntelligenceBrief(tutorA.id, mia.id);
  assert.ok(brief);
  reply = () => goodReply(brief);
  const before = calls.length;
  const res = await answer.handleCopilotTurn(tutorA.id, {
    studentId: mia.id,
    question: "Why is this student finding the past simple hard?",
    conversationId: undefined,
    mode: "intelligence",
  });
  assert.equal(res.status, 200);
  assert.equal(calls.length - before, 1, "one model call per turn");
  assert.match(calls.at(-1).messages[0].content, /"CopilotIntelligence"/);

  const entry = await usageLine(
    (row) => row.purpose === "copilot" && row.studentId === mia.id && row.tutorId === tutorA.id,
  );
  assert.ok(entry, "the call is recorded with purpose copilot");
  assert.equal(entry.ok, true);
});

test("an intelligence turn adds no memory record: the student and plan are untouched", async () => {
  const beforeStudent = JSON.stringify(await store.getStudent(mia.id));
  const beforePlan = JSON.stringify(await store.getPlan(plan.id));
  const beforeLessons = JSON.stringify(await store.listLessons(mia.id));
  const beforeBrief = await intelligence.loadIntelligenceBrief(tutorA.id, mia.id);
  assert.ok(beforeBrief);
  reply = () => goodReply(beforeBrief);

  const res = await answer.handleCopilotTurn(tutorA.id, {
    studentId: mia.id,
    question: "What should I teach next?",
    mode: "intelligence",
  });
  assert.equal(res.status, 200);

  assert.equal(JSON.stringify(await store.getStudent(mia.id)), beforeStudent, "no memory write");
  assert.equal(JSON.stringify(await store.getPlan(plan.id)), beforePlan, "no plan write");
  assert.equal(JSON.stringify(await store.listLessons(mia.id)), beforeLessons, "no lesson write");
});

test("with either pilot off the mode is hidden/inert: explicit is 404, a question falls back", async () => {
  const before = calls.length;

  // LEARNING_TUTORS off: the evidence record is not open to this tutor.
  delete process.env.LEARNING_TUTORS;
  try {
    assert.equal(await copilotIntelligenceOpenTo(tutorA.id), false);
    const refused = await answer.handleCopilotTurn(tutorA.id, {
      studentId: mia.id,
      question: "What does this student need next?",
      mode: "intelligence",
    });
    assert.equal(refused.status, 404);
    assert.equal(calls.length, before, "no model call behind the closed gate");
    assert.equal(refused.body.intelligence, undefined);

    // A plainly-worded question is not hijacked: it is the ordinary copilot.
    const plain = await answer.handleCopilotTurn(tutorA.id, {
      studentId: mia.id,
      question: "What does this student need next?",
    });
    assert.equal(plain.status, 200);
    assert.equal(plain.body.intelligence, undefined);
    assert.equal(calls.length - before, 1, "the ordinary copilot call still happens");
  } finally {
    process.env.LEARNING_TUTORS = PILOT;
  }

  // COPILOT_TUTORS off: the whole copilot is hidden, as before.
  const beforeCopilot = calls.length;
  delete process.env.COPILOT_TUTORS;
  try {
    assert.equal(await copilotIntelligenceOpenTo(tutorA.id), false);
    const hidden = await answer.handleCopilotTurn(tutorA.id, {
      studentId: mia.id,
      question: "What does this student need next?",
      mode: "intelligence",
    });
    assert.equal(hidden.status, 404);
    assert.equal(calls.length, beforeCopilot, "no model call behind the closed gate");
  } finally {
    process.env.COPILOT_TUTORS = PILOT;
  }
});

// Restore the real fetch for anything that runs after this file.
after(() => {
  globalThis.fetch = realFetch;
});
