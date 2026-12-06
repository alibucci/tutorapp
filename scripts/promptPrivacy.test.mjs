/**
 * What every model call built from a learner's record carries (F01-T13
 * privacy pass). DeepSeek is replaced by a stub that records each request
 * body, as in privacy.test.mjs; nothing leaves the machine and no key is
 * needed. The learner is fictional and carries a marked secret in each place
 * that is the tutor's alone: the private notes, the suggestion queue (reasons
 * and quoted words), the memory's change log, removed evidence, the reason a
 * mistake was called a slip, the reason a lesson's changes were undone, and
 * the private note written with a lesson's debrief, and where the debrief and
 * the recording were found to disagree (F10-T03).
 *
 * None of those may appear in any request. The child's real name may not
 * appear where name masking applies: the lesson summary, the brief, the skill
 * proposals (masked by their route, as here), the weekly note and the lesson
 * planner.
 * Run with `npm test`.
 */
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

const DAY = 86_400_000;
const NOW = Date.now();
const ago = (d) => new Date(NOW - d * DAY).toISOString();

const SECRETS = {
  tutorNotes: "SECRET-NOTES-9137",
  suggestionQuote: "SECRET-QUOTE-2281",
  suggestionReason: "SECRET-SUGGEST-5512",
  memoryLogReason: "SECRET-LOGWHY-6603",
  memoryLogSummary: "SECRET-LOGSUM-7714",
  removedReason: "SECRET-REMOVED-8825",
  slipReason: "SECRET-SLIP-9936",
  undoReason: "SECRET-UNDO-1047",
  lessonNote: "SECRET-LESSONNOTE-2158",
  conflict: "SECRET-CONFLICT-3269",
};
const NAME = "Quilla Fernsby";

function learner() {
  return {
    id: "stu-q",
    tutorId: "tutor-q",
    name: NAME,
    createdAt: ago(60),
    studentKey: "k1",
    parentKey: "k2",
    profile: {
      age: 10,
      level: "elementary",
      goal: "speaking",
      interests: "kites",
      about: "Likes kites and comics",
      tutorNotes: SECRETS.tutorNotes,
      parentWish: "more speaking",
      learning: { avoid: "spiders", objectives: "Tell a story in the past" },
    },
    skills: [
      {
        id: "sk-past",
        topic: "Past simple",
        area: "grammar",
        status: "struggling",
        note: "Use went and saw",
        firstSeen: ago(40),
        lastSeen: ago(2),
        lessonIds: ["les-q1", "les-q2"],
        evidence: [
          { at: ago(20), source: "lesson", lessonId: "les-q1", status: "struggling" },
          { at: ago(10), source: "homework", lessonId: "les-q2", kind: "choose", right: 1, total: 5 },
          { at: ago(6), source: "homework", lessonId: "les-q2", kind: "build", right: 2, total: 6 },
        ],
        mistakes: [
          { at: ago(10), lessonId: "les-q2", asked: "Yesterday I ___ home.", answered: "goed", correct: "went", kind: "choose" },
          { at: ago(6), lessonId: "les-q2", asked: "We ___ a film.", answered: "seed", correct: "saw", kind: "build" },
          { at: ago(6), lessonId: "les-q2", asked: "She ___ cake.", answered: "eated", correct: "ate", type: "slip", typedBy: { at: ago(5), by: "tutor-q", reason: SECRETS.slipReason } },
        ],
        removed: [{ at: ago(4), by: "tutor-q", reason: SECRETS.removedReason, evidence: { at: ago(8), source: "homework", lessonId: "les-q9", right: 0, total: 4 } }],
      },
      // The same skill under its other name, so the merge proposal has something to ask about.
      { id: "sk-past2", topic: "Simple past", area: "grammar", status: "improving", note: "Say what happened", firstSeen: ago(30), lastSeen: ago(3), lessonIds: ["les-q1"], evidence: [{ at: ago(3), source: "tutor", lessonId: "", status: "improving", by: "tutor-q", note: "WHY-CORRECTION-3321", assessment: "observation" }] },
    ],
    memoryLog: [{ id: "c1", at: ago(5), studentId: "stu-q", source: "correction", write: "mistake_type", by: "tutor-q", summary: SECRETS.memoryLogSummary, reason: SECRETS.memoryLogReason }],
    suggestions: [
      { id: "g1", kind: "interest", key: "interest:dragons", proposed: "dragons", reason: SECRETS.suggestionReason, basis: "learner", source: "lesson_summary", evidence: [{ at: ago(3), lessonId: "les-q1", quote: SECRETS.suggestionQuote }], state: "pending", createdAt: ago(3), updatedAt: ago(3) },
    ],
  };
}

function lesson(over = {}) {
  return {
    id: "les-q1",
    title: "Weekend stories",
    studentId: "stu-q",
    mode: "online",
    language: "en",
    capture: "both",
    createdAt: new Date(NOW - 2 * 3600_000).toISOString(),
    startedAt: ago(0),
    endedAt: ago(0),
    interruptions: [],
    transcript: [{ t: 0, text: "Quilla, what did you do at the weekend?", speaker: "tutor" }, { t: 4000, text: "I goed to the park", speaker: "student" }],
    debrief: [{ promptId: "went", text: "Quilla mixed up went and goed" }],
    debriefTranscript: [],
    privateNote: SECRETS.lessonNote,
    conflicts: [{ what: "went", debrief: SECRETS.conflict, lesson: "goed" }],
    summary: { covered: ["Past simple"], struggles: [{ what: "past simple", evidence: "I goed" }], improvements: [], teachingSignals: [], whatMatters: "Past forms", nextLesson: ["More stories"], homeworkFocus: "went, saw", generatedAt: ago(0), model: "m" },
    skillsUndone: { at: ago(1), by: "tutor-q", reason: SECRETS.undoReason },
    homework: { focus: "Past simple", exercises: [] },
    ...over,
  };
}

// One stub for the whole file: every request body is kept with the label of
// the generator being run.
const sent = [];
let current = "";
process.chdir(mkdtempSync(path.join(tmpdir(), "aloudli-prompts-")));
process.env.DEEPSEEK_API_KEY = "test-only";
globalThis.fetch = async (_url, init) => {
  sent.push({ label: current, body: String(init?.body ?? "") });
  return new Response(JSON.stringify({ choices: [{ message: { content: "{}" } }], usage: {} }), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  });
};

async function run(label, fn) {
  current = label;
  const before = sent.length;
  await Promise.resolve().then(fn).catch(() => {});
  return sent.slice(before);
}

function secretsIn(bodies) {
  return Object.entries(SECRETS)
    .filter(([, s]) => bodies.some((b) => b.body.includes(s)))
    .map(([k]) => k);
}

const masked = new Set();
const calls = [];

test("the generators run against the stub and each sends at least one request", async () => {
  const { summarizeLesson } = await import("../src/lib/summarize.ts");
  const { writeBrief } = await import("../src/lib/brief.ts");
  const { proposeSkillChanges, proposeMerges } = await import("../src/lib/skills.ts");
  const { maskNameDeep } = await import("../src/lib/redact.ts");
  const { makeTheme } = await import("../src/lib/themeGen.ts");
  const { draftParentReport } = await import("../src/lib/parentReport.ts");
  const { writeParentMessage } = await import("../src/lib/parentMessage.ts");
  const { buildExercises } = await import("../src/lib/exercises.ts");
  const { writeScene } = await import("../src/lib/scenePrompt.ts");
  const { buildBlueprint, buildMaterials } = await import("../src/lib/lessonPlan.ts");
  const { learnersOf, refsOf } = await import("../src/lib/plans.ts");
  const { styleFor } = await import("../src/lib/gameStyles.ts");
  const { checkPlan } = await import("../src/lib/planCheck.ts");

  const s = learner();
  const l = lesson();
  const card = { topic: "Last weekend", words: ["went", "saw"], goal: "Tell a short story" };
  const learners = await learnersOf([s]);

  const runs = [
    ["summary", true, () => summarizeLesson(l, s)],
    ["brief", true, () => writeBrief(s, [l])],
    // As the route sends it (api/lessons/[id]/skills): the name masked first.
    ["skill proposals", true, () => proposeSkillChanges(maskNameDeep(l, s.name), { ...s, name: "Learner", skills: maskNameDeep(s.skills, s.name) })],
    ["lesson blueprint", true, () => buildBlueprint({ learners, minutes: 45, card, had: [], refs: refsOf([s]) })],
    ["lesson materials", true, () => buildMaterials({ learners, minutes: 45, card })],
    ["skill merges", false, () => proposeMerges(s)],
    ["theme", false, () => makeTheme(s)],
    ["weekly note", true, () => draftParentReport(s, [l], ago(7).slice(0, 10), ago(0).slice(0, 10))],
    ["parent message", false, () => writeParentMessage(l, s)],
    ["homework", false, () => buildExercises(l, s)],
    ["homework picture", false, () => writeScene(l, styleFor(s), undefined, s.profile)],
    ["plan check", false, () => checkPlan(l, [{ text: "Tell a short story", kind: "goal" }])],
  ];
  for (const [label, mask, fn] of runs) {
    const bodies = await run(label, fn);
    calls.push({ label, bodies });
    if (mask) masked.add(label);
  }
  const silent = calls.filter((c) => c.bodies.length === 0).map((c) => c.label);
  assert.deepEqual(silent, [], `these sent nothing, so they were not checked: ${silent.join(", ")}`);
});

test("no request carries private notes, suggestion quotes or reasons, the change log, or removal, slip and undo reasons", () => {
  assert.ok(calls.length > 0);
  const found = calls.map((c) => ({ label: c.label, secrets: secretsIn(c.bodies) })).filter((c) => c.secrets.length);
  assert.deepEqual(found, []);
});

test("the child's real name stays out where name masking applies", () => {
  const named = calls
    .filter((c) => masked.has(c.label))
    .filter((c) => c.bodies.some((b) => b.body.includes("Quilla") || b.body.includes("Fernsby")))
    .map((c) => c.label);
  assert.deepEqual(named, []);
});

test("where the tutor's private 'why' on a status correction goes (reported, not enforced)", (t) => {
  const carrying = calls.filter((c) => c.bodies.some((b) => b.body.includes("WHY-CORRECTION-3321"))).map((c) => c.label);
  t.diagnostic(`correction reason reaches: ${carrying.join(", ") || "no request"}`);
});

test("the weekly note: a stand-in goes to the model, the real name comes back in the draft", async () => {
  const { draftParentReport } = await import("../src/lib/parentReport.ts");
  const saved = globalThis.fetch;
  const bodies = [];
  globalThis.fetch = async (_url, init) => {
    bodies.push(String(init?.body ?? ""));
    const body = { trajectory: "Learner told a story in the past.", strengths: ["Learner speaks up"], wins: [], working: [], atHome: [] };
    return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(body) } }], usage: {} }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  };
  try {
    const report = await draftParentReport(learner(), [lesson()], ago(7).slice(0, 10), ago(0).slice(0, 10));
    assert.ok(bodies.length > 0 && bodies.every((b) => !b.includes("Quilla")), "the request names the child");
    assert.equal(report.body.trajectory, `${NAME} told a story in the past.`);
    assert.equal(report.body.strengths[0], `${NAME} speaks up`);
  } finally {
    globalThis.fetch = saved;
  }
});
