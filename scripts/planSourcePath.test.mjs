/**
 * F08-T02, the source-led (curriculum) path: a plan that follows the ordered
 * book and video steps already on it (F09-T06) is drafted along those steps,
 * each one carried by a required milestone that keeps the step's stable id,
 * and the lessons afterwards come from the objectives in that same order.
 * The plan's own steps and their coverage are never changed by drafting or
 * approving, and no book or video contents are ever sent or invented.
 * Fictional data only; the model is a stub, nothing is paid for.
 *
 * The store writes under process.cwd()/data, so this runs in a temp folder.
 */
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

process.chdir(mkdtempSync(path.join(tmpdir(), "aloudli-plan-source-")));
process.env.DEEPSEEK_API_KEY = "test-only";

const engine = await import("../src/lib/planEngine.ts");
const steps = await import("../src/lib/sourceSteps.ts");
const resources = await import("../src/lib/resources.ts");
const store = await import("../src/lib/store.ts");
const plans = await import("../src/lib/plans.ts");
const obj = await import("../src/lib/planObjectives.ts");
const { monthCardsFrom } = await import("../src/lib/lessonPlan.ts");

const NOW = "2026-12-07T10:00:00.000Z";
const TUTOR = "tutor-source";

// The plan's own steps, in the tutor's order: the ids the draft must carry.
const SOURCE = [
  { id: "st_aaaaaa-kind-1", label: "The Kind Fox, Chapter 1" },
  { id: "st_aaaaaa-kind-2", label: "The Kind Fox, Chapter 2" },
];
const BRIEF = { path: "source", sourceSteps: SOURCE, lessonsPerWeek: 2 };

// A small, sound draft in the model's own shape.
const draft = (over = {}) => ({
  goals: [{ key: "g1", text: "Read and talk about a story", mandatory: false }],
  milestones: [
    { key: "m1", goal: "g1", text: "Meet the characters", mandatory: false, after: [], step: 1 },
    { key: "m2", goal: "g1", text: "Follow what happens", mandatory: false, after: ["m1"], step: 2 },
  ],
  objectives: [
    { key: "o1", milestone: "m1", text: "Name the characters", successCriteria: "names 4 characters without help", effort: "small", mandatory: false, after: [] },
    { key: "o2", milestone: "m2", text: "Say what happened first", successCriteria: "uses first, then, after", effort: "medium", mandatory: false, after: ["o1"] },
  ],
  unknowns: [],
  ...over,
});

const check = (d, brief = BRIEF) => engine.checkStructure(engine.fromDraft(d, brief, NOW, true), brief, NOW, d.unknowns);

test("the tutor's request: a source-led plan takes no steps from the client", () => {
  assert.deepEqual(engine.cleanBrief({ path: "source", goal: "  read a book " }, NOW), {
    path: "source",
    goal: "read a book",
    lessonsPerWeek: 2,
  });
  // Steps and source references only ever come from the plan itself.
  assert.equal(engine.cleanBrief({ path: "source", steps: ["made up"] }, NOW).steps, undefined);
  assert.equal(engine.cleanBrief({ path: "source", sourceSteps: [{ id: "st_made-up", label: "made up" }] }, NOW).sourceSteps, undefined);
  assert.match(engine.cleanBrief({ path: "book" }, NOW).error, /how the plan is made/);
  assert.match(engine.cleanBrief({ path: "source", lessonsPerWeek: 0 }, NOW).error, /1 to 7/);
});

test("a source-led draft: every source step carried, in order, required, by its own stable id", () => {
  const s = engine.fromDraft(draft(), BRIEF, NOW);
  assert.deepEqual(
    s.milestones.map((m) => [m.step, m.sourceStepId, m.mandatory]),
    [
      [1, SOURCE[0].id, true],
      [2, SOURCE[1].id, true],
    ],
  );
  assert.deepEqual(check(draft()).problems, []);

  const missing = draft({ milestones: [draft().milestones[0]] });
  assert.match(check(missing).problems.join("\n"), new RegExp(`Step 2 \\("${SOURCE[1].label}"\\) has no milestone`));
  const reversed = draft({
    milestones: [
      { ...draft().milestones[0], step: 2 },
      { ...draft().milestones[1], step: 1 },
    ],
  });
  assert.match(check(reversed).problems.join("\n"), /do not follow the order of the steps/);
  const beyond = draft({ milestones: [{ ...draft().milestones[0], step: 3 }, draft().milestones[1]] });
  assert.match(check(beyond).problems.join("\n"), /names step 3, but there are 2 steps/);
  // A plan with no steps has nothing to follow.
  assert.match(engine.checkStructure(engine.fromDraft(draft(), { path: "source", lessonsPerWeek: 2 }, NOW), { path: "source", lessonsPerWeek: 2 }, NOW).problems.join("\n"), /no source steps to plan from/);
});

test("the stable reference is checked, not just the place: a hand edit cannot move it to another step", () => {
  const s = engine.fromDraft(draft(), BRIEF, NOW);
  const swapped = { ...s, milestones: s.milestones.map((m, i) => ({ ...m, sourceStepId: SOURCE[1 - i].id })) };
  assert.match(engine.checkStructure(swapped, BRIEF, NOW).problems.join("\n"), /is at step 1, but not for that source step/);
  const stranger = { ...s, milestones: s.milestones.map((m, i) => (i === 0 ? { ...m, sourceStepId: "st_not-in-this-plan" } : m)) };
  assert.match(engine.checkStructure(stranger, BRIEF, NOW).problems.join("\n"), /names a source step that is not in this plan/);
});

test("the prompt carries the tutor's labels, never contents, and no child's name", () => {
  const input = {
    id: "p1",
    brief: { ...BRIEF, goal: "Help Robin Test read the fox story" },
    learners: [{ age: 8, level: "a1", interests: "foxes", shortTasks: false }],
    names: ["Robin Test"],
    minutes: 45,
    had: [],
    now: NOW,
  };
  const p = engine.draftPrompt(input);
  assert.ok(!/Robin/.test(p.user) && !/Robin/.test(p.system), "no name in the prompt");
  assert.match(p.system, /This plan follows a source/);
  assert.match(p.system, /never write what a chapter/);
  // The source path is told about the source, so the no-textbook rule is not
  // repeated at it; the other two paths keep that rule.
  assert.ok(!/No textbook, book or school programme is used here/.test(p.system));
  assert.match(p.user, new RegExp(`1\\. ${SOURCE[0].label}\\n2\\. ${SOURCE[1].label}`));
  for (const path of ["auto", "tutor"]) {
    const plain = engine.draftPrompt({ ...input, brief: path === "auto" ? { path: "auto", lessonsPerWeek: 2 } : { path: "tutor", steps: ["Food"], lessonsPerWeek: 2 } });
    assert.match(plain.system, /No textbook, book or school programme is used here/);
  }
});

/** A stub DeepSeek: each call takes the next reply; records what was sent. */
function stub(replies) {
  const sent = [];
  globalThis.fetch = async (_url, init) => {
    const body = JSON.parse(String(init.body));
    sent.push(body);
    const { content } = replies.shift();
    return new Response(JSON.stringify({ choices: [{ message: { content }, finish_reason: "stop" }], usage: { prompt_tokens: 100, completion_tokens: 50 } }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  };
  return sent;
}

test("the model's draft becomes a proposal whose milestones point at the plan's steps", async () => {
  const sent = stub([{ content: JSON.stringify(draft()) }]);
  const proposal = await engine.draftPlan({
    id: "pr-source",
    brief: BRIEF,
    learners: [{ age: 8, level: "a1", interests: "" }],
    names: ["Robin Test"],
    minutes: 45,
    had: [],
    now: NOW,
  });
  assert.deepEqual(proposal.brief.sourceSteps, SOURCE);
  assert.deepEqual(proposal.milestones.map((m) => [m.step, m.sourceStepId]), [[1, SOURCE[0].id], [2, SOURCE[1].id]]);
  assert.equal(sent.length, 1, "one model call, and none for the source itself");
  assert.ok(sent[0].messages.some((m) => m.content.includes(SOURCE[1].label)));
});

test("the three ways in share one contract: the same check, the same approval", () => {
  const cases = [
    { brief: { path: "auto", lessonsPerWeek: 2 }, draft: draft({ milestones: draft().milestones.map((m) => ({ ...m, step: 0 })) }) },
    { brief: { path: "tutor", steps: ["The Kind Fox, Chapter 1", "The Kind Fox, Chapter 2"], lessonsPerWeek: 2 }, draft: draft() },
    { brief: BRIEF, draft: draft() },
  ];
  for (const c of cases) {
    const s = engine.fromDraft(c.draft, c.brief, NOW);
    assert.deepEqual(engine.checkStructure(s, c.brief, NOW).problems, [], c.brief.path);
    const proposal = { id: `pr-${c.brief.path}`, brief: c.brief, createdAt: NOW, ...s, warnings: [], estimate: { lessons: 3 } };
    const r = engine.approvedPlan({ proposal }, proposal.id, NOW);
    assert.equal(r.patch.objectives.filter((o) => !o.retiredAt).length, s.objectives.length, c.brief.path);
    assert.equal(r.patch.lifecycle, "active", c.brief.path);
  }
});

test("approving keeps the source references and the plan's own steps and coverage as they were", async () => {
  const plan = await store.createPlan({ tutorId: TUTOR, studentId: "student-s", durationMinutes: 45 });
  const list = steps.cleanSteps([
    { resourceId: "r1", part: "Chapter 1", coverage: "covered" },
    { resourceId: "r1", part: "Chapter 2", coverage: "partial" },
  ]);
  const source = list.map((s, i) => ({ id: s.id, label: `The Kind Fox, Chapter ${i + 1}` }));
  const brief = { ...BRIEF, sourceSteps: source };
  await store.updatePlan(plan.id, { sourceSteps: list, proposal: { id: "pr-1", brief, createdAt: NOW, ...engine.fromDraft(draft(), brief, NOW), warnings: [], estimate: { lessons: 3 } } });

  const r = await plans.approveProposal(plan.id, "pr-1");
  assert.equal(r.error, undefined);
  assert.deepEqual(r.plan.sourceSteps.map((s) => [s.id, s.coverage]), [[list[0].id, "covered"], [list[1].id, "partial"]]);
  assert.deepEqual(r.plan.brief.sourceSteps, source);
  assert.deepEqual(r.plan.milestones.map((m) => m.sourceStepId), [source[0].id, source[1].id]);
  // Coverage is the steps' own, untouched by the structure.
  assert.deepEqual(steps.progressOf(r.plan.sourceSteps), { covered: 1, partial: 1, total: 2 });
  // Approving again changes nothing more, source steps included.
  const again = await plans.approveProposal(plan.id, "pr-1");
  assert.equal(again.already, true);
  assert.deepEqual(again.plan.sourceSteps, r.plan.sourceSteps);

  // The next lessons follow the objectives, which follow the source order,
  // and every suggested card still says which objectives it is for.
  const next = obj.nextObjectives({ milestones: r.plan.milestones, objectives: r.plan.objectives, cards: [] }, 8);
  assert.deepEqual(next.map((o) => o.id), [r.plan.objectives[0].id, r.plan.objectives[1].id]);
  const cards = monthCardsFrom(
    [
      { topic: "The fox", words: ["fox"], goal: "say what the fox does", link: "", objectives: ["o1"] },
      { topic: "The river", words: ["river"], goal: "say what happened next", link: "builds on the fox", objectives: ["o2"] },
    ],
    { had: [], count: 8, objectives: next },
  );
  assert.deepEqual(cards.map((c) => c.objectiveIds), [[next[0].id], [next[1].id]]);
});

test("a tutor's edit to a source-led draft keeps the hidden step references", () => {
  const s = engine.fromDraft(draft(), BRIEF, NOW);
  const proposal = { id: "pr-edit", brief: BRIEF, createdAt: NOW, ...s, warnings: [], estimate: { lessons: 3 } };
  const sent = {
    goals: proposal.goals.map(({ id, text, mandatory }) => ({ id, text, mandatory })),
    milestones: proposal.milestones.map(({ id, goalId, text, mandatory }) => ({ id, goalId, text, mandatory })),
    objectives: proposal.objectives.map(({ id, milestoneId, text, successCriteria, estimatedEffort, mandatory }) => ({ id, milestoneId, text, successCriteria, estimatedEffort, mandatory })),
  };
  sent.milestones[0].text = "Who is in the story";
  const r = engine.editedProposal(proposal, sent, "2026-12-08T00:00:00.000Z");
  assert.ok("proposal" in r, JSON.stringify(r));
  assert.equal(r.proposal.milestones[0].text, "Who is in the story");
  assert.deepEqual(r.proposal.milestones.map((m) => [m.step, m.sourceStepId]), [[1, SOURCE[0].id], [2, SOURCE[1].id]]);
  // Dropping the first step's milestone is refused: a source step would be lost.
  const dropped = { ...sent, milestones: sent.milestones.slice(1), objectives: sent.objectives.filter((o) => o.milestoneId === sent.milestones[1].id) };
  assert.match(engine.editedProposal(proposal, dropped, NOW).problems.join("\n"), /has no milestone/);
});

// ---------------------------------------------------------------------------
// Which steps the next source-led draft follows
// ---------------------------------------------------------------------------

const book = (title, over = {}) =>
  resources.addMetadataResource({
    tutorId: TUTOR,
    sourceKind: "book",
    meta: { title, kind: "other" },
    book: { author: "Ann Example" },
    scope: { kind: "tutor", id: TUTOR },
    rightsConfirmed: true,
    ...over,
  });

test("the next source-led draft follows the next steps, in the tutor's order, never replaying done ones", async () => {
  const added = await book("The Kind Fox");
  const plan = await store.createPlan({ tutorId: TUTOR, studentId: "student-b", durationMinutes: 45 });
  const list = steps.cleanSteps([
    { resourceId: added.resource.id, part: "Chapter 1", coverage: "covered" },
    { resourceId: added.resource.id, part: "Chapter 2" },
    { resourceId: added.resource.id, part: "Chapter 3" },
  ]);
  // Chapter 2 was already carried by the plan's current structure.
  const saved = await store.updatePlan(plan.id, {
    sourceSteps: list,
    milestones: [{ id: "m-old", goalId: "g", text: "Chapter 2", mandatory: true, createdAt: NOW, step: 1, sourceStepId: list[1].id }],
  });
  const r = await steps.briefSources(saved, 12);
  assert.deepEqual(r.sourceSteps.map((s) => s.label), ["The Kind Fox, Chapter 3"]);
  assert.equal(r.sourceSteps[0].id, list[2].id);

  const none = await store.createPlan({ tutorId: "tutor-empty", studentId: "student-e", durationMinutes: 45 });
  assert.match((await steps.briefSources(none, 12)).error, /no book or video steps/);
});

test("a long series is drafted a part at a time, and an unavailable source stops the draft", async () => {
  const added = await book("Long Series");
  const plan = await store.createPlan({ tutorId: TUTOR, studentId: "student-l", durationMinutes: 45 });
  const list = steps.cleanSteps(Array.from({ length: 15 }, (_, i) => ({ resourceId: added.resource.id, part: `Chapter ${i + 1}` })));
  const saved = await store.updatePlan(plan.id, { sourceSteps: list });
  const r = await steps.briefSources(saved, 12);
  assert.equal(r.sourceSteps.length, 12);
  assert.deepEqual(r.sourceSteps[0], { id: list[0].id, label: "Long Series, Chapter 1" });

  // A step whose book was archived is not planned around.
  await resources.changeResource(TUTOR, added.resource.id, { archived: true });
  assert.match((await steps.briefSources(saved, 12)).error, /no longer available/);
});
