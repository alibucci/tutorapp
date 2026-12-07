/**
 * F08-T06: cross-feature integration, reliability and educational acceptance
 * over the plan engine shipped in F08-T02..T05.
 *
 * This is the verification layer, not new product behaviour. It exercises the
 * REAL modules and covers the fifteen scenarios on the task page:
 *
 *   1. an incomplete profile is planned honestly, never invented;
 *   2. an infeasible deadline is a warning, never a promise;
 *   3. conflicting mandatory requirements are kept apart, in the fixed order;
 *   4. novice and advanced learners get their own objectives and pacing;
 *   5. a mixed-level group with an absent and a new member obeys F08-T05;
 *   6. a covered-but-not-demonstrated point is coverage, never mastery;
 *   7. an assisted response is not an independent one;
 *   8. a corrected record moves a state back, not only forward;
 *   9. a cancelled lesson leaves no coverage and no completion;
 *  10. a paused plan produces and applies no change;
 *  11. a recommendation goes stale when its evidence moves;
 *  12. duplicate generation/event gives one card, link, adaptation, draft;
 *  13. a partial failure leaves nothing half-made and a retry adds no extra;
 *  14. another tutor's plan/group is not readable through the access helpers;
 *  15. a legacy plan/card without the newer fields still reads.
 *
 * It also measures a deterministic cost/latency baseline on a fixed fixture
 * (stub fetch; tokens counted by the real usage meter). The wall time measured
 * is the stub's own, NOT model latency; a live number needs a live run.
 *
 * Fictional records only. No model call is made; no flag is switched on. The
 * store writes under process.cwd()/data, so the suite runs in a temp folder.
 */
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { performance } from "node:perf_hooks";

const ROOT = mkdtempSync(path.join(tmpdir(), "aloudli-plan-acceptance-"));
process.chdir(ROOT);
process.env.DEEPSEEK_API_KEY = "test-only";
process.env.DEEPSEEK_BASE_URL = "http://deepseek.invalid";
delete process.env.PLAN_ENGINE_TUTORS;
delete process.env.LESSON_PLANS_TUTORS;
delete process.env.LEARNING_TUTORS;

const engine = await import("../src/lib/planEngine.ts");
const adaptation = await import("../src/lib/planAdaptation.ts");
const objectives = await import("../src/lib/planObjectives.ts");
const progress = await import("../src/lib/objectiveProgress.ts");
const groupPlans = await import("../src/lib/groupPlans.ts");
const learning = await import("../src/lib/learningEvidence.ts");
const evidence = await import("../src/lib/evidence.ts");
const profile = await import("../src/lib/profile.ts");
const learnerContext = await import("../src/lib/learnerContext.ts");
const sourceSteps = await import("../src/lib/sourceSteps.ts");
const plans = await import("../src/lib/plans.ts");
const store = await import("../src/lib/store.ts");
const access = await import("../src/lib/access.ts");
const usage = await import("../src/lib/usage.ts");
const { costOf } = await import("../src/lib/usageCost.ts");
const { WRITING } = await import("../src/lib/llm.ts");

const NOW = "2026-12-07T10:00:00.000Z";
const T0 = "2026-11-01T09:00:00.000Z";
const day = (n) => new Date(Date.parse(T0) + n * 86_400_000).toISOString();

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

const goal = (id, over = {}) => ({ id, text: `Goal ${id}`, mandatory: false, createdAt: T0, ...over });
const milestone = (id, over = {}) => ({ id, goalId: "g1", text: `Stage ${id}`, mandatory: false, createdAt: T0, ...over });
const objective = (id, over = {}) => ({
  id,
  milestoneId: "m1",
  text: `Can ${id}`,
  successCriteria: "does it without help",
  estimatedEffort: "small",
  mandatory: false,
  createdAt: T0,
  ...over,
});
const card = (id, objectiveIds, status = "planned", lessonId) => ({
  id,
  topic: `Topic ${id}`,
  words: [],
  goal: "",
  source: "ai",
  status,
  updatedAt: T0,
  ...(objectiveIds && { objectiveIds }),
  ...(lessonId && { lessonId }),
});
const check = (done = [], partial = [], missed = [], unclear = [], at = T0) => ({ done, partial, missed, unclear, at });
const lesson = (id, planCheck) => ({ id, planCheck });

/** The model's draft, in its own shape: three objectives, six lessons. */
const DRAFT = {
  goals: [{ key: "g1", text: "Talk about everyday life", mandatory: false }],
  milestones: [
    { key: "m1", goal: "g1", text: "Food and likes", mandatory: false, after: [], step: 0 },
    { key: "m2", goal: "g1", text: "My day", mandatory: false, after: ["m1"], step: 0 },
  ],
  objectives: [
    { key: "o1", milestone: "m1", text: "Name foods", successCriteria: "names 8 foods without help", effort: "small", mandatory: false, after: [] },
    { key: "o2", milestone: "m1", text: "Say what they like", successCriteria: "answers in a full sentence", effort: "medium", mandatory: true, after: ["o1"] },
    { key: "o3", milestone: "m2", text: "Tell the time", successCriteria: "reads 4 clock times aloud", effort: "large", mandatory: false, after: [] },
  ],
  unknowns: [],
};

const AUTO = { path: "auto", lessonsPerWeek: 2 };
const learner = (facts) => learnerContext.plannerLearner(learnerContext.learnerFacts(facts));
const draftInput = (over = {}) => ({
  id: "proposal-a",
  brief: AUTO,
  learners: [learner({ age: 9, level: "beginner" })],
  names: [],
  minutes: 45,
  had: [],
  now: NOW,
  ...over,
});

// ---------------------------------------------------------------------------
// The stub: every model call is counted, priced from a fixed token fixture.
// ---------------------------------------------------------------------------

const TOKENS = { prompt: 1500, completion: 600 };
const calls = [];
let reply = () => DRAFT;
let fault = null;

function modelResponse(body) {
  return new Response(
    JSON.stringify({
      choices: [{ message: { content: JSON.stringify(body) }, finish_reason: "stop" }],
      usage: { prompt_tokens: TOKENS.prompt, completion_tokens: TOKENS.completion },
    }),
    { status: 200, headers: { "content-type": "application/json" } },
  );
}

globalThis.fetch = async (_url, init) => {
  const body = JSON.parse(String(init.body));
  const system = body.messages[0].content;
  if (!/"PlanDraft"/.test(system)) throw new Error(`unexpected model call: ${system.slice(0, 120)}`);
  calls.push({ system, user: body.messages[1].content, body });
  if (fault) {
    const out = fault();
    if (out) return out;
  }
  return modelResponse(reply());
};

const resetStub = () => {
  calls.length = 0;
  reply = () => DRAFT;
  fault = null;
};

async function waitForUsage(predicate, attempts = 100) {
  const month = new Date().toISOString().slice(0, 7);
  for (let i = 0; i < attempts; i++) {
    const found = (await usage.readUsage(month)).filter(predicate);
    if (found.length) return found;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  return [];
}

// ---------------------------------------------------------------------------
// 1. An incomplete profile
// ---------------------------------------------------------------------------

test("1. an incomplete profile is planned honestly: assumptions named, unknowns never invented", async () => {
  resetStub();
  const blank = learner(undefined);
  const prompt = engine.draftPrompt({ ...draftInput({ learners: [blank] }), now: NOW });
  assert.match(prompt.user, /Age: not given \(assume about 8\)/);
  assert.match(prompt.user, /English level: not given \(assume A1-A2\)/);
  assert.match(prompt.user, /What they are into: not recorded - pick a neutral, friendly theme/);
  assert.match(prompt.user, /The tutor gave no goal: take it from the learner's profile, or say in "unknowns" that it is missing/);

  reply = () => ({ ...DRAFT, unknowns: ["the learner's level", "the learner's age"] });
  const proposal = await engine.draftPlan(draftInput({ learners: [blank] }));
  assert.equal(calls.length, 1, "one draft is one call");
  assert.equal(proposal.objectives.length, 3, "a plan is still offered");
  assert.deepEqual(proposal.warnings, ["Not known: the learner's level", "Not known: the learner's age"]);
  assert.ok(!/fluent|guaranteed|will reach/i.test(JSON.stringify(proposal)), "nothing promised");
});

// ---------------------------------------------------------------------------
// 2. An infeasible deadline
// ---------------------------------------------------------------------------

test("2. an infeasible deadline is carried as a warning, never promised; no room is refused before any call", async () => {
  resetStub();
  const tooTight = engine.cleanBrief({ path: "auto", until: "2026-12-10" }, NOW);
  assert.match(tooTight.error, /No lessons fit/);
  assert.equal(calls.length, 0, "the refusal costs no model call");

  const brief = { path: "auto", lessonsPerWeek: 1, until: "2027-01-04" }; // 4 weeks, 4 lessons
  const proposal = await engine.draftPlan(draftInput({ brief }));
  assert.deepEqual(proposal.estimate, { lessons: 6, fit: 4 });
  assert.match(proposal.warnings[0], /about 6 lessons, and about 4 fit before 2027-01-04/);
  assert.ok(!/fluent|guaranteed|will reach/i.test(proposal.objectives.map((o) => o.text).join(" ")));
  assert.equal(calls.length, 1);
});

// ---------------------------------------------------------------------------
// 3. Conflicting mandatory requirements
// ---------------------------------------------------------------------------

test("3. conflicting mandatory requirements are kept apart, with the fixed order, not silently merged", () => {
  const child = {
    age: 9,
    level: "beginner",
    learning: { avoid: "animals", curriculum: "The Kind Fox, Book 2" },
    parentWish: "The Red Kite, Book 1",
  };
  const lines = profile.preferenceLines(child);
  assert.deepEqual(
    lines.filter((line) => line.startsWith("- MANDATORY")),
    [
      "- MANDATORY - Topics to AVOID (a hard limit): animals",
      "- MANDATORY - Curriculum: The Kind Fox, Book 2",
      "- MANDATORY - What the parents require (confirmed by the tutor): The Red Kite, Book 1",
    ],
    "one line each: the conflict is shown, not merged",
  );
  assert.ok(lines.every((line) => !(line.includes("Kind Fox") && line.includes("Red Kite"))));

  const prompt = engine.draftPrompt(draftInput({ learners: [learner(child)] }));
  assert.match(prompt.system, /Where mandatory lines cannot all be met, topics to avoid win, then\s+the content requirements, then the curriculum, then the parents/);
  assert.match(prompt.user, /Topics to AVOID \(a hard limit\): animals/);
  assert.match(prompt.user, /Curriculum: The Kind Fox, Book 2/);
  assert.match(prompt.user, /The Red Kite, Book 1/);
});

test("3b. two mandatory books stay two ordered sources; an unavailable one is named, never dropped", () => {
  const existing = [
    { id: "st_bookone-1", resourceId: "res-one", part: "Chapter 1", createdAt: T0 },
    { id: "st_booktwo-1", resourceId: "res-two", part: "Chapter 1", createdAt: T0 },
  ];
  const cleaned = sourceSteps.cleanSteps(existing, existing, []);
  assert.deepEqual(cleaned.map((s) => [s.id, s.resourceId]), [["st_bookone-1", "res-one"], ["st_booktwo-1", "res-two"]]);
  const rows = new Map([
    ["res-one", { id: "res-one", tutorId: "tutor-1", scope: { kind: "tutor", id: "tutor-1" }, title: "Book One", sourceKind: "book", text: "none" }],
    ["res-two", null],
  ]);
  const views = sourceSteps.viewSteps(cleaned, rows, { tutorId: "tutor-1", studentId: "kid-1" });
  assert.deepEqual(views.map((v) => v.title), ["Book One", "Unavailable resource"]);

  const brief = { path: "source", sourceSteps: views.map((v) => ({ id: v.id, label: `${v.title}, ${v.part}` })), lessonsPerWeek: 2 };
  const oneSourceOnly = {
    goals: [{ key: "g1", text: "Read the story together", mandatory: false }],
    milestones: [{ key: "m1", goal: "g1", text: "Meet the book", mandatory: false, after: [], step: 1 }],
    objectives: [{ key: "o1", milestone: "m1", text: "Name the characters", successCriteria: "names 4 characters", effort: "small", mandatory: false, after: [] }],
    unknowns: [],
  };
  const checked = engine.checkStructure(engine.fromDraft(oneSourceOnly, brief, NOW), brief, NOW);
  assert.match(checked.problems.join("\n"), /Step 2 \("Unavailable resource, Chapter 1"\) has no milestone/);
});

// ---------------------------------------------------------------------------
// 4. Novice and advanced learner
// ---------------------------------------------------------------------------

test("4. the same brief is not the same lesson: novice and advanced get their own level and language", () => {
  const novice = learner({ age: 8, level: "beginner", interests: "cats" });
  const advanced = learner({ age: 15, level: "advanced", interests: "football" });
  const a = engine.draftPrompt(draftInput({ learners: [novice] }));
  const b = engine.draftPrompt(draftInput({ learners: [advanced] }));
  assert.match(a.user, /Beginner \(A1\)/);
  assert.match(a.user, /A1: very common words, sentences of three to six words/);
  assert.match(b.user, /Advanced \(C1\+\)/);
  assert.match(b.user, /C1: natural, idiomatic English at full length/);
  assert.ok(!/C1|idiomatic/.test(a.user), "no advanced language in the novice's brief");
  assert.ok(!/A1: very common/.test(b.user), "no beginner language in the advanced brief");
  assert.notEqual(a.user, b.user);
});

test("4b. the same plan paces differently on evidence: the advanced learner's met objective is skipped", () => {
  const plan = {
    goals: [goal("g1")],
    milestones: [milestone("m1")],
    objectives: [
      objective("o1", { estimatedEffort: "small" }),
      objective("o2", { estimatedEffort: "medium", mandatory: true }),
      objective("o3", { estimatedEffort: "large" }),
    ],
    cards: [card("c1", ["o1"], "done", "l1")],
    lifecycle: "active",
  };
  const lessons = [lesson("l1", check(["Can o1"]))];
  const novice = objectives.nextObjectives({ ...plan, cards: [] }, 8);
  const advanced = objectives.nextObjectives(plan, 8);
  assert.deepEqual(novice.map((o) => o.id), ["o2", "o1", "o3"], "required first, then the optional one");
  assert.deepEqual(advanced.map((o) => o.id), ["o2", "o3"]);
  const total = (rows) => rows.reduce((n, o) => n + o.lessonsLeft, 0);
  assert.ok(total(advanced) < total(novice), "less time is planned for what is already met");

  const derived = adaptation.derivedAdaptation(plan, lessons, NOW);
  assert.ok(derived && "proposal" in derived);
  assert.equal(derived.proposal.objectiveId, "o1");
  assert.equal(derived.proposal.kind, "skip_objective");
});

// ---------------------------------------------------------------------------
// 5. A mixed-level group with an absent and a new member
// ---------------------------------------------------------------------------

const groupPlan = () => ({
  id: "plan-g",
  tutorId: "tutor-1",
  groupId: "grp-1",
  durationMinutes: 45,
  createdAt: T0,
  lifecycle: "active",
  goals: [goal("g1")],
  milestones: [milestone("m1")],
  objectives: [objective("o1"), objective("o2", { prerequisiteIds: ["o1"] })],
  cards: [card("c1", ["o1"]), card("c2", ["o2"])],
});

const group = () => ({
  id: "grp-1",
  tutorId: "tutor-1",
  name: "Fictional Tuesday Group",
  studentIds: ["kid-a", "kid-b", "kid-c"],
  objectives: "Past simple together",
  createdAt: T0,
  membership: [
    { studentId: "kid-a", from: T0 },
    { studentId: "kid-b", from: T0 },
    { studentId: "kid-c", from: day(10) },
  ],
});

const kid = (id, level, skills = []) => ({ id, tutorId: "tutor-1", name: `Fictional ${id}`, createdAt: T0, profile: { age: 10, level }, skills });

const skillWith = (id, right, total, kind) => ({
  id,
  topic: "Past simple",
  status: "improving",
  note: "",
  firstSeen: T0,
  lastSeen: T0,
  lessonIds: [],
  evidence: [{ at: day(2), source: "homework", lessonId: `h-${id}`, right, total, kind }],
});

const groupLesson = {
  id: "gl-1",
  title: "Past simple together",
  studentId: "kid-a",
  mode: "classroom",
  language: "en",
  capture: "audio",
  kind: "group",
  groupStudentIds: ["kid-a"],
  studentGroupId: "grp-1",
  createdAt: day(5),
  startedAt: day(5),
  transcript: [],
  debrief: [],
  interruptions: [],
  planCheck: check(["Past simple"]),
};

function groupView() {
  const students = [kid("kid-a", "beginner", [skillWith("sk-a", 1, 4, "choose")]), kid("kid-b", "advanced", [skillWith("sk-b", 4, 4, "build")]), kid("kid-c", "advanced")];
  return groupPlans.groupPlanView({ group: group(), plan: groupPlan(), students, lessons: [groupLesson] });
}

test("5. a mixed-level group: an absence asks a question, a new member inherits the roadmap, not the history", () => {
  const view = groupView();
  assert.ok(view);
  const a = view.children.find((c) => c.studentId === "kid-a");
  const b = view.children.find((c) => c.studentId === "kid-b");
  const c = view.children.find((c) => c.studentId === "kid-c");
  assert.ok(a && b && c);
  // One shared roadmap, the same for every child (the new member included).
  assert.equal(view.children.length, 3);
  assert.equal(view.roadmap.objectives.length, 2, "one roadmap, inherited whole by the new member");
  assert.equal("roadmap" in c, false, "there is no per-child roadmap to inherit");
  assert.equal(view.pitch.basis, "typical");
  // Mixed levels and their own evidence resolve differently, from their own records.
  assert.equal(a.recommendations[0].kind, "support");
  assert.equal(b.recommendations[0].kind, "challenge");
  assert.ok(b.recommendations.every((r) => r.kind !== "support"), "an absence is not a weakness");
  assert.deepEqual(b.absences.map((x) => x.groupLessonId), ["gl-1"]);
  // The new member inherits the roadmap, no lessons taught before they joined.
  assert.equal(c.joinedAt, day(10));
  assert.deepEqual(c.groupHistory, []);
  assert.deepEqual(c.absences, [], "not a member at that lesson: no absence invented");
  assert.equal(c.recommendations.some((r) => r.kind === "check"), true);
  assert.match(c.recommendations.find((r) => r.kind === "check").why, /Nothing of this child's own is recorded yet/);
  // History belongs to the lesson's own participant list, not today's members.
  assert.equal(a.groupHistory.length, 1);
  assert.deepEqual(a.groupHistory[0].covered, ["Past simple"]);
});

test("5b. group evidence never moves a child: coverage stays with the group", () => {
  const view = groupView();
  assert.ok(view);
  const a = view.children.find((c) => c.studentId === "kid-a");
  assert.ok(a);
  assert.ok(a.evidence.every((r) => r.attribution === "individual"), "only this child's own records");
  assert.equal(a.groupEvidence.length, 1);
  assert.equal(a.groupEvidence[0].category, "coverage");
  assert.equal(a.groupEvidence[0].movesState, false);
  assert.match(a.groupEvidence[0].why, /group evidence: kept with the group/);
  assert.equal(view.groupEvidence.length, 1, "the group's check is one group record");
});

// ---------------------------------------------------------------------------
// 6. Covered-but-not-demonstrated
// ---------------------------------------------------------------------------

test("6. a covered point is reported as coverage, never as mastery or a percentage", () => {
  const student = { id: "kid-1", tutorId: "tutor-1", skills: [{ id: "s1", topic: "Past simple", status: "improving", firstSeen: T0, lastSeen: T0, lessonIds: [], evidence: [] }] };
  const plan = { id: "p1", tutorId: "tutor-1", durationMinutes: 45, createdAt: T0, lifecycle: "active", objectives: [objective("o1")], cards: [card("c1", ["o1"], "done", "l1")] };
  const taught = { id: "l1", studentId: "kid-1", planCheck: check(["Past simple"]) };
  const records = learning.learnerEvidence(student, [taught]);
  const coverage = records.find((r) => r.source === "coverage");
  assert.ok(coverage);
  assert.equal(coverage.category, "coverage");
  assert.equal(coverage.progression, "taught");
  assert.equal(coverage.movesState, false);
  // Progress reads it as reached points (taught and checked), not mastery.
  const row = progress.objectiveProgress(plan, [taught])[0];
  assert.equal(row.status, "met");
  assert.match(row.why, /All 1 point reached/);
  assert.ok(!/%|master/i.test(row.why));
  // The skill's own state has nothing to read: coverage is not performance.
  assert.equal(evidence.learningState(student.skills[0], day(2)), "insufficient_evidence");
});

// ---------------------------------------------------------------------------
// 7. Assisted vs independent response
// ---------------------------------------------------------------------------

test("7. assisted and independent responses are kept apart; only the unaided one is strength", () => {
  const skill = (assistance) => ({
    id: "s1",
    topic: "Past simple",
    status: "solid",
    note: "",
    firstSeen: T0,
    lastSeen: T0,
    lessonIds: ["l1"],
    evidence: [{ at: T0, source: "lesson", lessonId: "l1", status: "solid", assistance }],
  });
  const independent = skill("independent");
  const assisted = skill("assisted");
  assert.equal(evidence.learningState(independent, day(2)), "demonstrated_strength");
  assert.equal(evidence.learningState(assisted, day(2)), "developing");
  assert.equal(evidence.assessSkill(assisted, day(2)).helped, true);

  const read = (s, id) => learning.learnerEvidence({ id, tutorId: "tutor-1", skills: [s] })[0];
  const one = read(independent, "kid-independent");
  const two = read(assisted, "kid-assisted");
  assert.equal(one.assistance, "independent");
  assert.equal(two.assistance, "assisted");
  assert.notEqual(one.assistance, two.assistance, "the record keeps them apart");
});

// ---------------------------------------------------------------------------
// 8 and 11. A correction moves the state back; a waiting suggestion goes stale
// ---------------------------------------------------------------------------

test("8/11. a corrected check moves the objective back and makes the waiting recommendation stale", async () => {
  const tutorId = "tutor-correction";
  const student = await store.createStudent("Fictional Correction", tutorId);
  const taught = await store.createLesson({ title: "Food", mode: "online", studentId: student.id, capture: "tutor", language: "en" });
  await store.updateLesson(taught.id, { planCheck: check(["Name foods"]) });
  const plan = await store.createPlan({
    tutorId,
    studentId: student.id,
    durationMinutes: 45,
    lifecycle: "active",
    goals: [goal("g1")],
    milestones: [milestone("m1")],
    objectives: [objective("o1")],
  });
  await store.updatePlan(plan.id, { cards: [card("c1", ["o1"], "done", taught.id)] });
  const first = await plans.proposeAdaptation(plan.id);
  assert.ok(first.proposal, "a met objective raises a suggestion");
  assert.equal((await store.getPlan(plan.id)).objectives[0].retiredAt, undefined, "nothing applied on its own");

  // The record is corrected: the same lesson, now none of the points reached.
  await store.updateLesson(taught.id, { planCheck: { ...check([], [], ["Name foods"]), at: day(2) } });
  assert.equal(progress.objectiveProgress(await store.getPlan(plan.id), [await store.getLesson(taught.id)])[0].status, "not_yet");

  const decided = await plans.decideAdaptation(plan.id, first.proposal.id, "approve");
  assert.match(decided.error, /evidence behind this suggestion has changed/);
  const after = await store.getPlan(plan.id);
  assert.equal(after.objectives[0].retiredAt, undefined, "the outdated skip was not applied");
  assert.equal(after.adaptations[0].status, "stale");
});

// ---------------------------------------------------------------------------
// 9. A cancelled lesson
// ---------------------------------------------------------------------------

test("9. a cancelled lesson leaves no coverage, no completion, and the plan cards untouched", async () => {
  const tutorId = "tutor-cancel";
  const student = await store.createStudent("Fictional Cancelled", tutorId);
  const plan = await store.createPlan({
    tutorId,
    studentId: student.id,
    durationMinutes: 45,
    lifecycle: "active",
    goals: [goal("g1")],
    milestones: [milestone("m1")],
    objectives: [objective("o1")],
  });
  const withCard = await store.updatePlan(plan.id, { cards: [card("c1", ["o1"])] });
  // A lesson was started and cancelled: it never ended, so it has no check.
  const cancelled = { id: "l-cancelled", studentId: student.id, planCard: { planId: plan.id, cardId: "c1" }, createdAt: day(2) };
  const row = progress.objectiveProgress(withCard, [cancelled])[0];
  assert.equal(row.status, "nothing_recorded");
  assert.equal(row.refs.length, 0);
  assert.equal(learning.learnerEvidence({ id: student.id, skills: [] }, [cancelled]).length, 0);
  const proposed = await plans.proposeAdaptation(plan.id);
  assert.equal(proposed.proposal, undefined);
  const after = await store.getPlan(plan.id);
  assert.deepEqual(after.cards, withCard.cards);
  assert.equal(after.cards[0].status, "planned");
  assert.equal(after.cards[0].lessonId, undefined);
});

// ---------------------------------------------------------------------------
// 10. A paused plan
// ---------------------------------------------------------------------------

test("10. a paused plan keeps its slot but produces no suggestion and applies none", async () => {
  const tutorId = "tutor-paused";
  const student = await store.createStudent("Fictional Paused", tutorId);
  const taught = await store.createLesson({ title: "Food", mode: "online", studentId: student.id, capture: "tutor", language: "en" });
  await store.updateLesson(taught.id, { planCheck: check(["Name foods"]) });
  const plan = await store.createPlan({
    tutorId,
    studentId: student.id,
    durationMinutes: 45,
    lifecycle: "active",
    goals: [goal("g1")],
    milestones: [milestone("m1")],
    objectives: [objective("o1")],
  });
  await store.updatePlan(plan.id, { cards: [card("c1", ["o1"], "done", taught.id)] });
  const waiting = await plans.proposeAdaptation(plan.id);
  assert.ok(waiting.proposal);
  const paused = await store.updatePlan(plan.id, { lifecycle: "paused" });
  assert.equal(plans.isOpenPlan(paused), true, "pause keeps the slot");
  assert.equal(adaptation.adaptationOpen(paused), false, "but it does not progress");
  const decided = await plans.decideAdaptation(plan.id, waiting.proposal.id, "approve");
  assert.match(decided.error, /paused/);
  const after = await store.getPlan(plan.id);
  assert.equal(after.objectives[0].retiredAt, undefined);
  // Even the evidence that raised it raises nothing new while paused.
  const again = await plans.proposeAdaptation(plan.id);
  assert.equal(again.proposal, undefined);
  assert.equal((await store.getPlan(plan.id)).adaptations.length, 1);
});

// ---------------------------------------------------------------------------
// 11. Stale recommendation when the structure moved (the pure rule)
// ---------------------------------------------------------------------------

test("11b. a recommendation whose plan structure moved on is refused and marked stale", () => {
  const plan = {
    goals: [goal("g1")],
    milestones: [milestone("m1")],
    objectives: [objective("o1")],
    cards: [card("c1", ["o1"], "done", "l1")],
    lifecycle: "active",
  };
  const derived = adaptation.derivedAdaptation(plan, [lesson("l1", check(["Can o1"]))], NOW);
  assert.ok(derived && "proposal" in derived);
  const moved = { ...plan, objectives: [...plan.objectives, objective("o2")] };
  const out = adaptation.decidedAdaptation({ ...moved, adaptations: [derived.proposal] }, derived.proposal.id, "approve", NOW);
  assert.match(out.error, /moved on since this was suggested/);
  assert.equal(out.patch.adaptations[0].status, "stale");
  assert.equal(out.patch.objectives, undefined, "nothing is applied");
});

// ---------------------------------------------------------------------------
// 12. A duplicate generation/event
// ---------------------------------------------------------------------------

test("12. duplicate generation and events give one card, one lesson link, one adaptation, one draft", async () => {
  resetStub();
  const proposal = await engine.draftPlan(draftInput({}));
  assert.equal(calls.length, 1, "one draft request is one model call");

  const tutorId = "tutor-dupes";
  const student = await store.createStudent("Fictional Duplicate", tutorId);
  const plan = await store.createPlan({
    tutorId,
    studentId: student.id,
    durationMinutes: 45,
    lifecycle: "active",
    goals: proposal.goals,
    milestones: proposal.milestones,
    objectives: proposal.objectives,
    cards: [],
  });
  await store.updatePlan(plan.id, { proposal: { ...proposal, id: "pr-1" } });
  const once = await plans.approveProposal(plan.id, "pr-1");
  const twice = await plans.approveProposal(plan.id, "pr-1");
  assert.equal(once.error, undefined);
  assert.equal(twice.already, true);
  assert.equal((await store.getPlan(plan.id)).objectives.filter((o) => !o.retiredAt).length, 3);

  // One lesson link, even when the event arrives twice.
  const taughtCard = {
    ...card("c1", [proposal.objectives[0].id]),
    materials: { slides: [{ id: "s1", part: "warmup", title: "Food" }], sheets: [], videos: [], builtAt: T0 },
  };
  await store.updatePlan(plan.id, { cards: [taughtCard] });
  const taught = await store.createLesson({ title: "Food", mode: "online", studentId: student.id, capture: "tutor", language: "en" });
  await plans.linkLesson({ planId: plan.id, cardId: "c1" }, taught.id);
  await plans.linkLesson({ planId: plan.id, cardId: "c1" }, taught.id);
  const linked = await store.getPlan(plan.id);
  assert.equal(linked.cards[0].lessonId, taught.id);
  assert.equal(linked.cards[0].status, "planned", "a link is not a completion");
  const revisions = await store.getCardRevisions(plan.id, "c1");
  assert.equal(revisions.revisions.filter((r) => r.why === "taught").length, 1, "one taught version");
  assert.deepEqual(revisions.revisions.find((r) => r.why === "taught").lessonIds, [taught.id]);

  // One adaptation, from repeated evidence.
  await store.updateLesson(taught.id, { planCheck: check(["Name foods"]) });
  await store.updatePlan(plan.id, { cards: linked.cards.map((c) => ({ ...c, status: "done" })) });
  const a = await plans.proposeAdaptation(plan.id);
  const b = await plans.proposeAdaptation(plan.id);
  assert.ok(a.proposal);
  assert.equal(b.proposal, undefined);
  assert.equal(b.existing.id, a.proposal.id);
  assert.equal((await store.getPlan(plan.id)).adaptations.length, 1);
  assert.equal(calls.length, 1, "approvals, links and suggestions make no model call");
});

// ---------------------------------------------------------------------------
// 13. Partial failure
// ---------------------------------------------------------------------------

test("13. a broken draft is repaired by one more call; invalid twice is reported and the retry adds one call", async () => {
  resetStub();
  const broken = { ...DRAFT, milestones: [DRAFT.milestones[0]] }; // o3 points at a missing milestone
  reply = () => broken;
  await assert.rejects(engine.draftPlan(draftInput({})), /did not hold together/);
  assert.equal(calls.length, 2, "the first draft and one told what was wrong");
  assert.match(calls[1].user, /Your last draft had these problems/);

  reply = () => DRAFT;
  const repaired = await engine.draftPlan(draftInput({}));
  assert.equal(calls.length, 3, "the retry is one more call, nothing replayed");
  assert.equal(repaired.objectives.length, 3, "the successful draft is whole");
  assert.equal(repaired.estimate.lessons, 6);
  assert.equal(repaired.warnings.length, 0);

  resetStub();
  reply = () => broken;
  await assert.rejects(engine.draftPlan(draftInput({})), /did not hold together \(1 problem\)/);
  assert.equal(calls.length, 2);
});

// ---------------------------------------------------------------------------
// 14. Unauthorized access
// ---------------------------------------------------------------------------

test("14. another tutor's plan and group are not readable through the access helpers", () => {
  const owner = { id: "tutor-1", role: "tutor" };
  const other = { id: "tutor-2", role: "tutor" };
  const admin = { id: "admin-1", role: "admin" };
  assert.equal(access.owns(owner, { tutorId: "tutor-1" }), true);
  assert.equal(access.owns(other, { tutorId: "tutor-1" }), false, "another tutor's record is refused");
  assert.equal(access.owns(admin, { tutorId: "tutor-1" }), true);

  const view = groupView();
  assert.ok(view);
  assert.equal(groupPlans.canReadGroup(other, group()), false);
  assert.equal(groupPlans.groupPlanViewFor(other, { group: group(), plan: groupPlan(), students: [], lessons: [] }), null);
  assert.deepEqual(groupPlans.readableGroups(other, [group()]), []);
  assert.equal(groupPlans.canReadGroup(owner, group()), true);
});

test("14b. a child of another tutor handed into a group view is dropped, so nothing leaks", () => {
  const students = [
    kid("kid-a", "beginner", [skillWith("sk-a", 1, 4, "choose")]),
    { id: "kid-x", tutorId: "tutor-2", name: "Fictional outsider", createdAt: T0, profile: { age: 10, level: "advanced" }, skills: [] },
  ];
  const view = groupPlans.groupPlanView({ group: group(), plan: groupPlan(), students, lessons: [groupLesson] });
  assert.ok(view);
  assert.deepEqual(view.children.map((c) => c.studentId), ["kid-a"]);
  assert.ok(view.children.every((c) => c.studentId !== "kid-x"));
});

// ---------------------------------------------------------------------------
// 15. Legacy plan/card migration
// ---------------------------------------------------------------------------

test("15. an old plan with none of the newer fields still reads, and nothing is required retroactively", async () => {
  const tutorId = "tutor-legacy";
  const student = await store.createStudent("Fictional Legacy", tutorId);
  const created = await store.createPlan({ tutorId, studentId: student.id, durationMinutes: 45 });
  const stored = await store.updatePlan(created.id, {
    cards: [{ id: "c-old", topic: "Food", words: ["apple"], goal: "name foods", source: "tutor", status: "planned", updatedAt: T0 }],
  });
  assert.equal(stored.lifecycle, undefined);
  assert.equal(stored.objectives, undefined);
  assert.equal(plans.isOpenPlan(stored), true, "legacy: open iff not archived");
  assert.equal(adaptation.adaptationOpen(stored), true);
  assert.equal(objectives.hasStructure(stored), false);
  assert.deepEqual(progress.objectiveProgress(stored, []), []);
  assert.equal(plans.todayCard(stored).id, "c-old");
  assert.equal(plans.roomOn(stored), plans.CARDS_MAX - 1);
  assert.equal(plans.lessonMinutes(stored, stored.cards[0]), 45);
  const roadmap = groupPlans.sharedRoadmap({ id: "g-old", objectives: undefined }, { ...stored, groupId: "g-old" });
  assert.ok(roadmap);
  assert.deepEqual(roadmap.goals, []);
  assert.equal(roadmap.sequence[0].cardId, "c-old");

  // The record on disk was not backfilled with fields it never had.
  const raw = JSON.parse(readFileSync(path.join(ROOT, "data", "plans", `${stored.id}.json`), "utf8"));
  for (const field of ["lifecycle", "goals", "milestones", "objectives", "brief", "adaptations"]) {
    assert.equal(field in raw, false, `${field} was not invented on an old record`);
  }
});

test("15b. an objective and a card without the newer optional fields still pace and read", () => {
  const oldObjective = { id: "o1", milestoneId: "m1", text: "Name foods", createdAt: T0 };
  const oldCard = { id: "c1", topic: "Food", words: [], goal: "", source: "tutor", status: "planned", updatedAt: T0 };
  const plan = {
    id: "p-old",
    tutorId: "tutor-1",
    durationMinutes: 45,
    createdAt: T0,
    milestones: [milestone("m1")],
    objectives: [oldObjective],
    cards: [oldCard],
  };
  assert.deepEqual(objectives.cardObjectives(oldCard, plan), []);
  assert.equal(objectives.nextObjectives(plan, 5)[0].lessonsLeft, 2, "no effort given: medium, as before");
  assert.equal(progress.objectiveProgress(plan, [])[0].status, "nothing_recorded");
  assert.ok(adaptation.planRevision(plan).includes("o1"));
});


const close = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-12, `${actual} != ${expected}`);

// ---------------------------------------------------------------------------
// Cost and latency baseline on a fixed fixture
// ---------------------------------------------------------------------------

test("cost baseline: one plan draft is one bounded call, priced by the real usage meter", async (t) => {
  resetStub();
  const tally = usage.newTally();
  const started = performance.now();
  const proposal = await usage.withUsage({ purpose: "lesson_plan", tutorId: "tutor-cost" }, () =>
    usage.tallied(tally, () => engine.draftPlan(draftInput({}))),
  );
  const wallMs = performance.now() - started;
  assert.ok(proposal);
  assert.equal(calls.length, 1, "one draft, one model call");
  assert.ok(calls.length <= 2, "a draft is at most two calls: the draft and one repair");
  assert.equal(tally.calls, 1);
  assert.equal(tally.failed, 0);
  assert.equal(tally.inputTokens, TOKENS.prompt);
  assert.equal(tally.outputTokens, TOKENS.completion);
  close(tally.costUsd, costOf({ meter: "tokens", model: WRITING.model, inputTokens: TOKENS.prompt, outputTokens: TOKENS.completion }, {}));

  const call = calls[0];
  assert.equal(call.body.model, WRITING.model);
  assert.equal(call.body.max_tokens, 6000, "the draft's ceiling from planEngine.draftPlan");
  const promptChars = call.system.length + call.user.length;
  // The ceiling is arithmetic from the code: prompt at four characters a
  // token, and the whole 6000-token completion.
  const ceiling = costOf({ meter: "tokens", model: WRITING.model, inputTokens: Math.ceil(promptChars / 4), outputTokens: 6000 }, {});
  assert.ok(tally.costUsd <= ceiling, `$${tally.costUsd} is under the code-derived ceiling $${ceiling}`);
  assert.ok(tally.costUsd < 0.00524, "below the F10 handoff baseline");
  assert.ok(wallMs >= 0 && wallMs < 5000, `stub draft took ${wallMs.toFixed(1)} ms`);

  const logged = await waitForUsage((row) => row.tutorId === "tutor-cost" && row.purpose === "lesson_plan");
  assert.equal(logged.length, 1, "one line in the real usage log");
  t.diagnostic(
    `plan draft (stub): 1 call, ${tally.inputTokens} in / ${tally.outputTokens} out, $${tally.costUsd.toFixed(7)}, ${wallMs.toFixed(1)} ms (stubbed, not model latency); prompt ${promptChars} chars, ceiling $${ceiling.toFixed(4)}`,
  );
});

test("cost baseline: one adaptation reads evidence and makes no model call", async (t) => {
  resetStub();
  const plan = {
    goals: [goal("g1")],
    milestones: [milestone("m1")],
    objectives: [objective("o1")],
    cards: [card("c1", ["o1"], "done", "l1")],
    lifecycle: "active",
  };
  const lessons = [lesson("l1", check(["Can o1"]))];
  const tally = usage.newTally();
  const started = performance.now();
  const derived = await usage.tallied(tally, async () => adaptation.derivedAdaptation(plan, lessons, NOW));
  const wallMs = performance.now() - started;
  assert.ok(derived && "proposal" in derived);
  const decided = adaptation.decidedAdaptation({ ...plan, adaptations: [derived.proposal] }, derived.proposal.id, "approve", day(2), lessons);
  assert.ok("patch" in decided && !("error" in decided));
  assert.equal(calls.length, 0);
  assert.equal(tally.calls, 0);
  assert.equal(tally.inputTokens, 0);
  assert.equal(tally.outputTokens, 0);
  assert.equal(tally.costUsd, 0);
  t.diagnostic(`adaptation (stubbed, not model latency): 0 calls, 0 in / 0 out, $${tally.costUsd.toFixed(7)}, ${wallMs.toFixed(1)} ms`);
});

