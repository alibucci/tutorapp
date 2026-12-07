/**
 * F07-T05: action permissions, approval and execution safety.
 *
 * What this checks:
 * - the registry classifies every kind, keeps only create lesson / edit
 *   slides / edit card executable, and refuses unregistered and consequential
 *   kinds at the execution door (no code path sends, publishes, deletes,
 *   reorders, schedules or changes objectives);
 * - an approval is bound to the exact plan/card state the preview was read
 *   from: a changed plan makes it stale, a 409 is returned and nothing on the
 *   plan is written (a fresh preview is then possible);
 * - a repeated apply returns the same result and never adds a second card or
 *   slide; the same idempotency key never executes two proposals;
 * - the signed-in tutor's ownership of the plan and its student is re-checked
 *   on every apply, even when a pending proposal is already stored, and both
 *   pilots must be open;
 * - each decision and execution appends one audit line with who, what, which
 *   plan/card/student, the proposal and the decision - and no child or lesson
 *   content;
 * - existing automatic homework delivery is unchanged (its own suite runs).
 *
 * Fictional records only. The store writes under process.cwd()/data, so the
 * suite runs in a temp folder. `fetch` is stubbed: no real model call happens.
 * The safety of the T02/T03 flows is in copilot.test.mjs and
 * copilotActions.test.mjs, which stay green alongside this file.
 */
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { after, test } from "node:test";
import { spawnSync } from "node:child_process";

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const ROOT = mkdtempSync(path.join(tmpdir(), "aloudli-copilot-safety-"));
process.chdir(ROOT);
process.env.DEEPSEEK_API_KEY = "test-only";
process.env.DEEPSEEK_BASE_URL = "http://deepseek.invalid";
delete process.env.HOMEWORK_PICTURE_AI;

const store = await import("../src/lib/store.ts");
const answer = await import("../src/lib/copilot/answer.ts");
const approval = await import("../src/lib/copilot/approval.ts");
const registry = await import("../src/lib/copilot/registry.ts");

// ------------------------------------------------------------------ the stub

let turnReply = () => ({ answer: "Nothing to do." });
const realFetch = globalThis.fetch;

const blueprintReply = () => ({
  topic: "Zoo animals",
  words: ["zoo", "lion", "monkey"],
  goal: "Name zoo animals",
  approach: "Talk first, then point and name.",
  objectives: [{ id: "", text: "Name five zoo animals", skill: "", concept: "", review: false }],
  skills: [],
  prerequisites: [],
  activities: [
    {
      id: "",
      type: "explanation",
      title: "Meet the animals",
      minutes: 10,
      objectives: [],
      instructions: "Show each animal and name it together.",
      materials: ["slides"],
      differentiation: "",
      check: "The student names each one.",
      practice: "recognition",
      optional: false,
      ifShort: "",
    },
  ],
});

function materialsReply(body) {
  const user = body.messages[1].content;
  const ids = [...user.matchAll(/^([a-z0-9][\w-]*)\s+\[/gm)].map((match) => match[1]);
  return {
    topic: "Zoo animals",
    words: ["zoo", "lion", "monkey"],
    goal: "Name zoo animals",
    slides: ids.slice(0, 2).map((activity, index) => ({
      activity,
      layout: "focus",
      part: index === 0 ? "warmup" : "activity",
      title: index === 0 ? "Meet the animals" : "Say and point",
      text: index === 0 ? "Look at the animals" : "Point and say",
      say: "",
      emoji: "",
      icon: "",
      picture: "",
      notes: "Name each one, then ask the student to.",
    })),
    videos: [],
    worksheet: [],
    coloring: { word: "zoo", picture: "A simple zoo gate with a lion behind it" },
    match: [],
    reading: null,
  };
}

const slideReply = () => ({
  activity: "",
  layout: "focus",
  part: "activity",
  title: "Zoo animals",
  text: "Say the words with me",
  say: "",
  emoji: "🦁",
  icon: "",
  picture: "",
  notes: "Point at each animal.",
});

globalThis.fetch = async (_url, init) => {
  const body = JSON.parse(String(init.body));
  const system = body.messages[0].content;
  let reply;
  if (system.includes('"CopilotTurn"')) reply = turnReply();
  else if (system.includes('"LessonBlueprint"')) reply = blueprintReply();
  else if (system.includes('"LessonMaterials"')) reply = materialsReply(body);
  else if (system.includes('("Slide")')) reply = slideReply();
  else throw new Error(`unexpected model call: ${system.slice(0, 120)}`);
  return new Response(
    JSON.stringify({
      choices: [{ message: { content: JSON.stringify(reply) }, finish_reason: "stop" }],
      usage: { prompt_tokens: 100, completion_tokens: 20 },
    }),
    { status: 200, headers: { "content-type": "application/json" } },
  );
};

// --------------------------------------------------------------- the records

const tutorA = await store.createTutor({ email: "safety-a@example.test", name: "Safety A", passwordHash: "x" });
const tutorB = await store.createTutor({ email: "safety-b@example.test", name: "Safety B", passwordHash: "x" });
const PILOT = tutorA.id;
process.env.COPILOT_TUTORS = PILOT;
process.env.LESSON_PLANS_TUTORS = PILOT;
process.env.PLAN_ENGINE_TUTORS = PILOT;

const S = (id, part, title, rest = {}) => ({ id, part, title, ...rest });

function materialsOf(slides) {
  return { slides, sheets: [], videos: [], builtAt: "2026-12-01T10:00:00.000Z" };
}

const cardBlueprint = {
  version: 1,
  minutes: 45,
  madeAt: "2026-12-01T10:00:00.000Z",
  approach: "Talk first.",
  objectives: [{ id: "bo-1", text: "Name zoo animals" }],
  skills: [],
  prerequisites: [],
  activities: [
    { id: "ba-1", type: "explanation", title: "Zoo words", minutes: 10, objectives: ["bo-1"], instructions: "Name each animal.", materials: ["slides"] },
  ],
};

/** A fresh child with a plan, its approved structure, and one prepared lesson. */
async function learner(name) {
  const student = await store.createStudent(name, tutorA.id);
  const created = await store.createPlan({ tutorId: tutorA.id, studentId: student.id, durationMinutes: 45 });
  await store.updatePlan(created.id, () => ({
    goals: [{ id: "g1", text: "Talk about animals", mandatory: true, createdAt: "2026-11-01T00:00:00.000Z" }],
    milestones: [{ id: "m1", text: "First words", createdAt: "2026-11-01T00:00:00.000Z" }],
    objectives: [
      { id: "o1", text: "Name five zoo animals", mandatory: true, createdAt: "2026-11-01T00:00:00.000Z", milestoneId: "m1" },
      { id: "o2", text: "Ask a question about animals", mandatory: false, createdAt: "2026-11-01T00:00:00.000Z", milestoneId: "m1" },
    ],
  }));
  const plan = await store.getPlan(created.id);
  const card = {
    id: `${name.replace(/\W/g, "-")}-card`,
    topic: "At the zoo",
    words: ["zoo", "lion", "monkey"],
    goal: "Name zoo animals",
    source: "tutor",
    status: "planned",
    updatedAt: "2026-12-01T10:00:00.000Z",
    objectiveIds: ["o1"],
    blueprint: cardBlueprint,
    materials: materialsOf([
      S("s1", "warmup", "Hello", { text: "Say hello" }),
      S("s2", "activity", "Zoo words", { layout: "concept", points: ["lion", "monkey"] }),
      S("s3", "wrapup", "Goodbye", { text: "Say goodbye" }),
    ]),
  };
  await store.updatePlan(plan.id, (current) => ({ cards: [...current.cards, card] }));
  return { student, plan: await store.getPlan(plan.id), card };
}

const createReply = (over = {}) => ({
  answer: "Here is a draft lesson.",
  intent: "create_lesson",
  lesson: { topic: "Zoo animals", level: "", durationMinutes: 0, objectives: [], wishes: "a game at the end", ...over },
});

const editReply = (over = {}) => ({
  answer: "I will make that change.",
  intent: "edit_lesson",
  edit: { scope: "slide", slideNumbers: [2], wish: "make it simpler", card: { topic: "", goal: "", words: [] }, ...over },
});

function turn(tutorId, body) {
  return answer.handleCopilotTurn(tutorId, body);
}

function pendingOf(plan) {
  return plan.copilotApprovals?.find((row) => row.status === "pending");
}

function auditLines() {
  try {
    return readFileSync(path.join(ROOT, "data", "audit", "copilot.jsonl"), "utf8")
      .trim()
      .split("\n")
      .filter(Boolean)
      .map((line) => JSON.parse(line));
  } catch {
    return [];
  }
}

// --------------------------------------------------------------------- tests

test("the registry classifies every kind and refuses unregistered and consequential execution", async () => {
  const risks = new Set(["read_only", "reversible", "consequential"]);
  const seen = new Set();
  for (const action of registry.COPILOT_ACTIONS) {
    assert.ok(risks.has(action.risk), `${action.kind} has a risk classification`);
    assert.ok(!seen.has(action.kind), `${action.kind} is listed once`);
    seen.add(action.kind);
    assert.equal(action.executable, action.risk !== "consequential", `${action.kind}: consequential means not executable`);
    assert.ok(action.approval === "preview" || action.approval === "auto");
  }
  assert.deepEqual([...registry.EXECUTABLE_COPILOT_KINDS], ["create_lesson", "edit_slides", "edit_card"]);
  for (const kind of registry.REFUSED_COPILOT_KINDS) {
    assert.equal(registry.copilotActionAllowed(kind), false, `${kind} is refused`);
    assert.equal(registry.copilotAction(kind).risk, "consequential");
    const out = await registry.runCopilotAction(kind, {});
    assert.equal(out.ok, false, `${kind} does not execute`);
    assert.equal(out.status, 403);
    assert.match(out.error, /not available|not one the copilot/i);
  }
  assert.equal(registry.copilotAction("exfiltrate_records"), null);
  const unknown = await registry.runCopilotAction("exfiltrate_records", {});
  assert.equal(unknown.ok, false);
  assert.equal(unknown.status, 403);
  for (const kind of registry.EXECUTABLE_COPILOT_KINDS) {
    assert.equal(registry.copilotActionAllowed(kind), true, `${kind} may execute`);
    assert.notEqual(registry.copilotAction(kind).risk, "consequential");
  }
});

test("an unauthorized tutor is refused at execute, even with a pending proposal already stored", async () => {
  const { student, plan } = await learner("Foreign");
  turnReply = () => createReply();
  const reply = await turn(tutorA.id, { studentId: student.id, question: "Plan a zoo lesson" });
  assert.equal(reply.status, 200);
  const proposalId = reply.body.proposal.id;
  assert.ok(pendingOf(await store.getPlan(plan.id)));

  // Both pilots open for everyone, so the refusal is ownership, not the flag.
  process.env.COPILOT_TUTORS = "*";
  process.env.LESSON_PLANS_TUTORS = "*";
  try {
    const foreign = await approval.applyCopilotProposal({ tutorId: tutorB.id, planId: plan.id, proposalId });
    assert.equal(foreign.ok, false);
    assert.equal(foreign.status, 404);
    const unchanged = await store.getPlan(plan.id);
    assert.equal(unchanged.cards.length, 1, "nothing was added for the other tutor");
    assert.equal(pendingOf(unchanged)?.id, proposalId, "the proposal stays waiting for its owner");
  } finally {
    process.env.COPILOT_TUTORS = PILOT;
    process.env.LESSON_PLANS_TUTORS = PILOT;
  }
});

test("a plan whose student no longer belongs to the tutor is refused at execute", async () => {
  const { student, plan } = await learner("Moved Child");
  turnReply = () => createReply();
  const reply = await turn(tutorA.id, { studentId: student.id, question: "Plan a zoo lesson" });
  assert.ok(pendingOf(await store.getPlan(plan.id)));

  // The plan still names tutor A, but the child is no longer theirs.
  await store.updateStudent(student.id, () => ({ tutorId: tutorB.id }));
  const applied = await approval.applyCopilotProposal({
    tutorId: tutorA.id,
    planId: plan.id,
    proposalId: reply.body.proposal.id,
  });
  assert.equal(applied.ok, false);
  assert.equal(applied.status, 404);
  assert.equal((await store.getPlan(plan.id)).cards.length, 1, "nothing was added");
});

test("an approval is bound to its base revision: a changed plan is stale and nothing is written", async () => {
  const { student, plan, card } = await learner("Stale Create");
  turnReply = () => createReply();
  const reply = await turn(tutorA.id, { studentId: student.id, question: "Plan a zoo lesson" });
  const proposalId = reply.body.proposal.id;

  // Newer work appears between the preview and the decision.
  await store.updatePlan(plan.id, (current) => ({
    cards: [
      ...current.cards,
      {
        id: "newer-card",
        topic: "Newer lesson",
        words: [],
        goal: "",
        source: "tutor",
        status: "planned",
        updatedAt: "2026-12-07T12:00:00.000Z",
        materials: materialsOf([S("n1", "warmup", "Newer", { text: "Newer" })]),
      },
    ],
  }));
  const before = await store.getPlan(plan.id);

  const applied = await approval.applyCopilotProposal({ tutorId: tutorA.id, planId: plan.id, proposalId });
  assert.equal(applied.ok, false);
  assert.equal(applied.status, 409);
  assert.equal(applied.state, "stale");
  assert.match(applied.error, /changed since this preview/i);
  const after = await store.getPlan(plan.id);
  assert.equal(after.cards.length, before.cards.length, "no lesson was added");
  assert.deepEqual(after.cards, before.cards, "the board is untouched");
  assert.equal(after.copilotApprovals.find((row) => row.id === proposalId).status, "stale");
  assert.ok(!after.cards.some((row) => row.topic === "Zoo animals"));

  // The stale approval can never be applied later.
  const again = await approval.applyCopilotProposal({ tutorId: tutorA.id, planId: plan.id, proposalId });
  assert.equal(again.ok, false);
  assert.equal(again.status, 409);
  assert.equal((await store.getPlan(plan.id)).cards.length, before.cards.length);

  // A re-preview is a fresh, pending proposal the tutor can read and decide.
  const fresh = await turn(tutorA.id, { studentId: student.id, question: "Plan a zoo lesson" });
  assert.equal(fresh.status, 200);
  assert.notEqual(fresh.body.proposal.id, proposalId);
  assert.equal(fresh.body.proposal.state, "pending");
});

test("a slide edit approval is stale when its lesson changed after the preview, and writes nothing", async () => {
  const { student, plan, card } = await learner("Stale Edit");
  turnReply = () => editReply({ slideNumbers: [2] });
  const reply = await turn(tutorA.id, { studentId: student.id, cardId: card.id, question: "Make slide 2 simpler" });
  assert.equal(reply.body.proposal.kind, "edit_slides");
  const proposalId = reply.body.proposal.id;

  await store.updatePlan(plan.id, (current) => ({
    cards: current.cards.map((row) =>
      row.id === card.id ? { ...row, goal: "Newer goal written by the tutor", updatedAt: "2026-12-07T12:30:00.000Z" } : row,
    ),
  }));
  const before = await store.getPlan(plan.id);

  const applied = await approval.applyCopilotProposal({ tutorId: tutorA.id, planId: plan.id, proposalId });
  assert.equal(applied.ok, false);
  assert.equal(applied.status, 409);
  assert.equal(applied.state, "stale");
  const after = await store.getPlan(plan.id);
  assert.deepEqual(after.cards[0].materials, before.cards[0].materials, "no slide was written");
  assert.equal(after.cards[0].materials.slides[1].title, "Zoo words", "the slide is as the tutor left it");
  assert.equal(after.cards[0].goal, "Newer goal written by the tutor");
});

test("a repeated apply returns the same result and never duplicates a card or a slide", async () => {
  const { student, plan, card } = await learner("Idempotent Create");
  turnReply = () => createReply();
  const created = await turn(tutorA.id, { studentId: student.id, question: "Plan a zoo lesson" });
  const createId = created.body.proposal.id;
  const createKey = created.body.proposal.idempotencyKey;

  const first = await approval.applyCopilotProposal({
    tutorId: tutorA.id,
    planId: plan.id,
    proposalId: createId,
    idempotencyKey: createKey,
  });
  assert.equal(first.ok, true);
  assert.ok(first.cardId);
  assert.equal((await store.getPlan(plan.id)).cards.length, 2);

  const second = await approval.applyCopilotProposal({
    tutorId: tutorA.id,
    planId: plan.id,
    proposalId: createId,
    idempotencyKey: createKey,
  });
  assert.equal(second.ok, true);
  assert.equal(second.already, true);
  assert.equal(second.cardId, first.cardId);
  assert.equal((await store.getPlan(plan.id)).cards.length, 2, "no duplicate lesson");

  // The same proposal with a different key is still one apply per proposal.
  const otherKey = await approval.applyCopilotProposal({
    tutorId: tutorA.id,
    planId: plan.id,
    proposalId: createId,
    idempotencyKey: "a-different-key",
  });
  assert.equal(otherKey.ok, false);
  assert.equal(otherKey.status, 409);
  assert.equal((await store.getPlan(plan.id)).cards.length, 2);

  // The card id is the same each time: a replay, not a second card.
  assert.equal((await store.getPlan(plan.id)).cards.filter((row) => row.id === first.cardId).length, 1);

  // A slide edit applies once and only once too.
  turnReply = () => editReply({ slideNumbers: [2] });
  const edited = await turn(tutorA.id, { studentId: student.id, cardId: card.id, question: "Make slide 2 simpler" });
  const editId = edited.body.proposal.id;
  const editKey = edited.body.proposal.idempotencyKey;
  const appliedOnce = await approval.applyCopilotProposal({
    tutorId: tutorA.id,
    planId: plan.id,
    proposalId: editId,
    idempotencyKey: editKey,
  });
  assert.equal(appliedOnce.ok, true);
  const afterEdit = await store.getPlan(plan.id);
  assert.equal(afterEdit.cards[0].materials.slides.length, 3, "no slide added or removed");
  assert.equal(afterEdit.cards[0].materials.slides[1].title, "Zoo animals");

  const appliedTwice = await approval.applyCopilotProposal({
    tutorId: tutorA.id,
    planId: plan.id,
    proposalId: editId,
    idempotencyKey: editKey,
  });
  assert.equal(appliedTwice.ok, true);
  assert.equal(appliedTwice.already, true);
  assert.equal((await store.getPlan(plan.id)).cards[0].materials.slides.length, 3);
});

test("one idempotency key never executes two different proposals", async () => {
  const { student, plan, card } = await learner("Key Reuse");
  turnReply = () => createReply();
  const created = await turn(tutorA.id, { studentId: student.id, question: "Plan a zoo lesson" });
  const createId = created.body.proposal.id;
  const createKey = created.body.proposal.idempotencyKey;
  assert.equal(
    (await approval.applyCopilotProposal({ tutorId: tutorA.id, planId: plan.id, proposalId: createId, idempotencyKey: createKey }))
      .ok,
    true,
  );

  turnReply = () => editReply({ slideNumbers: [2] });
  const edited = await turn(tutorA.id, { studentId: student.id, cardId: card.id, question: "Make slide 2 simpler" });
  const reuse = await approval.applyCopilotProposal({
    tutorId: tutorA.id,
    planId: plan.id,
    proposalId: edited.body.proposal.id,
    idempotencyKey: createKey,
  });
  assert.equal(reuse.ok, false);
  assert.equal(reuse.status, 409);
  assert.match(reuse.error, /already used/i);
  assert.equal((await store.getPlan(plan.id)).cards[0].materials.slides[1].title, "Zoo words", "nothing was written");
});

test("discarding is final and a discarded proposal cannot be applied", async () => {
  const { student, plan } = await learner("Discard");
  turnReply = () => createReply();
  const reply = await turn(tutorA.id, { studentId: student.id, question: "Plan a zoo lesson" });
  const dropped = await approval.decideCopilotProposal({
    tutorId: tutorA.id,
    planId: plan.id,
    proposalId: reply.body.proposal.id,
    decision: "discard",
  });
  assert.equal(dropped.ok, true);
  const applied = await approval.applyCopilotProposal({
    tutorId: tutorA.id,
    planId: plan.id,
    proposalId: reply.body.proposal.id,
  });
  assert.equal(applied.ok, false);
  assert.equal(applied.status, 409);
  assert.equal(applied.state, "discarded");
  assert.equal((await store.getPlan(plan.id)).cards.length, 1);
  const twice = await approval.decideCopilotProposal({
    tutorId: tutorA.id,
    planId: plan.id,
    proposalId: reply.body.proposal.id,
    decision: "discard",
  });
  assert.equal(twice.ok, false);
  assert.equal(twice.status, 409);
});

test("each decision and execution appends one audit line with ids, never content", async () => {
  const { student, plan } = await learner("Audit");
  turnReply = () => createReply();
  const reply = await turn(tutorA.id, { studentId: student.id, question: "Plan a zoo lesson" });
  const proposalId = reply.body.proposal.id;
  assert.equal(
    (await approval.applyCopilotProposal({
      tutorId: tutorA.id,
      planId: plan.id,
      proposalId,
      idempotencyKey: reply.body.proposal.idempotencyKey,
    })).ok,
    true,
  );
  const line = auditLines().find((row) => row.proposalId === proposalId && row.decision === "applied");
  assert.ok(line, "an applied line was appended");
  assert.equal(line.by, tutorA.id, "who");
  assert.equal(line.action, "create_lesson", "what");
  assert.equal(line.planId, plan.id, "which plan");
  assert.equal(line.studentId, student.id, "which student");
  assert.equal(typeof line.at, "string");
  assert.ok(!Number.isNaN(Date.parse(line.at)));
  assert.equal(line.agencyId, undefined, "no agency id for a tutor without an agency");

  // A decision is audited too, with its own line and no overwrite of the first.
  const second = await learner("Audit Discard");
  const droppedReply = await turn(tutorA.id, { studentId: second.student.id, question: "Plan a zoo lesson" });
  await approval.decideCopilotProposal({
    tutorId: tutorA.id,
    planId: second.plan.id,
    proposalId: droppedReply.body.proposal.id,
    decision: "discard",
  });
  const discarded = auditLines().find(
    (row) => row.proposalId === droppedReply.body.proposal.id && row.decision === "discarded",
  );
  assert.ok(discarded, "a discarded line was appended");
  assert.equal(discarded.by, tutorA.id);

  // Ids and decisions only: no lesson words, no child's name.
  const audit = JSON.stringify(auditLines());
  assert.ok(!audit.includes("Zoo"), "the audit does not carry lesson content");
  assert.ok(!audit.includes(student.name), "the audit does not carry a child's name");

  // The first line is still there and unchanged: append-only.
  const lines = auditLines().filter((row) => row.proposalId === proposalId);
  assert.equal(lines.length, 1, "one line per execution");
});

test("the audit line carries the tutor's agency when they have one", async () => {
  const tutorC = await store.createTutor({ email: "safety-c@example.test", name: "Safety C", passwordHash: "x" });
  await store.updateTutor(tutorC.id, () => ({ agencyId: "agency-fictional" }));
  const student = await store.createStudent("Agency Child", tutorC.id);
  const created = await store.createPlan({ tutorId: tutorC.id, studentId: student.id, durationMinutes: 45 });
  process.env.COPILOT_TUTORS = "*";
  process.env.LESSON_PLANS_TUTORS = "*";
  try {
    turnReply = () => createReply();
    const reply = await turn(tutorC.id, { studentId: student.id, question: "Plan a zoo lesson" });
    const applied = await approval.applyCopilotProposal({
      tutorId: tutorC.id,
      planId: created.id,
      proposalId: reply.body.proposal.id,
    });
    assert.equal(applied.ok, true);
    const line = auditLines().find(
      (row) => row.proposalId === reply.body.proposal.id && row.decision === "applied",
    );
    assert.ok(line);
    assert.equal(line.agencyId, "agency-fictional");
    assert.equal(line.by, tutorC.id);
  } finally {
    process.env.COPILOT_TUTORS = PILOT;
    process.env.LESSON_PLANS_TUTORS = PILOT;
  }
});

test("with the copilot pilot off nothing is applied and no audit is written", async () => {
  const { student, plan } = await learner("Flag Off");
  turnReply = () => createReply();
  const reply = await turn(tutorA.id, { studentId: student.id, question: "Plan a zoo lesson" });
  const proposalId = reply.body.proposal.id;
  const before = auditLines().length;

  delete process.env.COPILOT_TUTORS;
  try {
    assert.equal(await registry.copilotActionsOpenTo(tutorA.id), false);
    const applied = await approval.applyCopilotProposal({ tutorId: tutorA.id, planId: plan.id, proposalId });
    assert.equal(applied.ok, false);
    assert.equal(applied.status, 404);
    assert.equal((await store.getPlan(plan.id)).cards.length, 1, "nothing was written");
    assert.equal(auditLines().length, before, "nothing was audited behind a closed gate");
  } finally {
    process.env.COPILOT_TUTORS = PILOT;
  }

  // The lesson-plan pilot is the other half of the gate: one without the
  // other cannot apply anything either.
  delete process.env.LESSON_PLANS_TUTORS;
  try {
    const applied = await approval.applyCopilotProposal({ tutorId: tutorA.id, planId: plan.id, proposalId });
    assert.equal(applied.ok, false);
    assert.equal(applied.status, 404);
    assert.equal((await store.getPlan(plan.id)).cards.length, 1, "nothing was written");
  } finally {
    process.env.LESSON_PLANS_TUTORS = PILOT;
  }
});

test("existing automatic homework delivery is unchanged (its own suite)", () => {
  // A nested runner must not inherit the parent test runner's context.
  const env = { ...process.env, DEEPSEEK_API_KEY: "test-only" };
  delete env.NODE_TEST_CONTEXT;
  const run = spawnSync(
    process.execPath,
    ["--import", path.join(REPO, "scripts", "ts-resolve.mjs"), "--test", "scripts/autoHomework.test.mjs"],
    {
      cwd: REPO,
      env,
      encoding: "utf8",
      timeout: 120_000,
    },
  );
  assert.equal(run.status, 0, `autoHomework suite failed:\n${run.stdout}\n${run.stderr}`);
  assert.match(run.stdout, /fail 0/);
});

// Restore the real fetch for anything that runs after this file.
after(() => {
  globalThis.fetch = realFetch;
});
