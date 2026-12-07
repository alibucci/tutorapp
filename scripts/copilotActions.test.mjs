/**
 * F07-T03: the copilot's two proposals - a drafted lesson and a change to an
 * existing one.
 *
 * What this checks:
 * - a request is classified as a question, a new lesson or an edit;
 * - a new lesson is written by the existing builder from what the records
 *   already know, and only the topic (the one essential they cannot supply)
 *   is asked for;
 * - the preview is the real materials, and nothing is on the plan, applied or
 *   published until the tutor clicks keep;
 * - an edit changes only the named slide (or the named card field) and keeps
 *   every other slide byte-identical, through the existing proposal and save;
 * - the plan's approved objectives and the family's requirements are not
 *   changed, and are put in front of the builder;
 * - a consequential request (send, publish, delete, reorder, objectives) is
 *   answered, never offered as an action;
 * - an ambiguous request asks instead of guessing;
 * - both pilots off means nothing is offered and no model is called;
 * - usage is recorded as purpose "copilot", and exactly the expected number
 *   of model calls is made.
 *
 * Fictional records only. The store writes under process.cwd()/data, so the
 * suite runs in a temp folder. `fetch` is stubbed: no real model call happens.
 */
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, test } from "node:test";

const ROOT = mkdtempSync(path.join(tmpdir(), "aloudli-copilot-actions-"));
process.chdir(ROOT);
process.env.DEEPSEEK_API_KEY = "test-only";
process.env.DEEPSEEK_BASE_URL = "http://deepseek.invalid";
delete process.env.HOMEWORK_PICTURE_AI;

const store = await import("../src/lib/store.ts");
const context = await import("../src/lib/copilot/context.ts");
const answer = await import("../src/lib/copilot/answer.ts");
const actions = await import("../src/lib/copilot/actions.ts");
const slideEdit = await import("../src/lib/slideEdit.ts");
const slideSave = await import("../src/lib/slideSave.ts");
const { readUsage } = await import("../src/lib/usage.ts");
const { copilotOpenTo } = await import("../src/lib/tutorList.ts");

// ------------------------------------------------------------------ the stub

let calls = [];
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
    {
      id: "",
      type: "independent_practice",
      title: "Say and point",
      minutes: 10,
      objectives: [],
      instructions: "Ask the student to point and say the word.",
      materials: ["slides"],
      differentiation: "",
      check: "The student says the words.",
      practice: "recall",
      optional: false,
      ifShort: "",
    },
  ],
});

/** The materials reply, tied to the activity ids the blueprint actually got. */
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
  calls.push(body);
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

/** Wait for the fire-and-forget usage lines to reach the file. */
async function usageLines(predicate, atLeast = 1) {
  let found = [];
  for (let i = 0; i < 200; i++) {
    const month = new Date().toISOString().slice(0, 7);
    found = (await readUsage(month)).filter(predicate);
    if (found.length >= atLeast) return found;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  return found;
}

// --------------------------------------------------------------- the records

const tutorA = await store.createTutor({ email: "tutor-a@example.test", name: "Tutor A", passwordHash: "x" });
const tutorB = await store.createTutor({ email: "tutor-b@example.test", name: "Tutor B", passwordHash: "x" });
const PILOT = tutorA.id;
process.env.COPILOT_TUTORS = PILOT;
process.env.LESSON_PLANS_TUTORS = PILOT;
process.env.PLAN_ENGINE_TUTORS = PILOT;

const objective = (id, text, mandatory) => ({
  id,
  text,
  mandatory,
  createdAt: "2026-11-01T00:00:00.000Z",
  milestoneId: "m1",
});

const slide = (id, part, title, rest = {}) => ({ id, part, title, ...rest });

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
    { id: "ba-2", type: "independent_practice", title: "Say it", minutes: 10, objectives: ["bo-1"], instructions: "Ask and answer.", materials: ["slides"] },
  ],
};

/** A fresh child with a plan, its objectives, and one lesson prepared. */
async function learner(name, opts = {}) {
  const student = await store.createStudent(name, tutorA.id);
  await store.updateStudent(student.id, () => ({
    profile: {
      age: 9,
      level: "A2",
      about: "likes animals",
      learning: { requirements: "No scary animals", avoid: "snakes" },
    },
  }));
  const created = await store.createPlan({ tutorId: tutorA.id, studentId: student.id, durationMinutes: 45 });
  await store.updatePlan(created.id, () => ({
    goals: [{ id: "g1", text: "Talk about animals", mandatory: true, createdAt: "2026-11-01T00:00:00.000Z" }],
    milestones: [
      { id: "m1", text: "First words", createdAt: "2026-11-01T00:00:00.000Z" },
    ],
    objectives: [
      objective("o1", "Name five zoo animals", true),
      objective("o2", "Ask a question about animals", false),
    ],
  }));
  const plan = await store.getPlan(created.id);
  let card;
  if (opts.withCard !== false) {
    card = {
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
        slide("s1", "warmup", "Hello", { text: "Say hello" }),
        slide("s2", "activity", "Zoo words", { layout: "concept", points: ["lion", "monkey"] }),
        slide("s3", "wrapup", "Goodbye", { text: "Say goodbye" }),
      ]),
    };
    await store.updatePlan(plan.id, (current) => ({ cards: [...current.cards, card] }));
  }
  if (opts.extraCard) {
    await store.updatePlan(plan.id, (current) => ({
      cards: [
        ...current.cards,
        {
          id: `${name.replace(/\W/g, "-")}-card-2`,
          topic: "At the farm",
          words: ["farm", "cow", "duck"],
          goal: "Name farm animals",
          source: "tutor",
          status: "planned",
          updatedAt: "2026-12-01T10:00:00.000Z",
          blueprint: cardBlueprint,
          materials: materialsOf([slide("f1", "warmup", "Farm hello", { text: "Say hello" })]),
        },
      ],
    }));
  }
  return { student, plan: await store.getPlan(plan.id), card };
}

const createReply = (over = {}) => ({
  answer: "Here is a draft lesson.",
  intent: "create_lesson",
  lesson: {
    topic: "Zoo animals",
    level: "",
    durationMinutes: 0,
    objectives: ["Name five zoo animals"],
    wishes: "a game at the end",
    ...over,
  },
});

const editReply = (over = {}) => ({
  answer: "I will make that change.",
  intent: "edit_lesson",
  edit: {
    scope: "slide",
    slideNumbers: [2],
    wish: "make it simpler",
    card: { topic: "", goal: "", words: [] },
    ...over,
  },
});

function turn(tutorId, body) {
  return answer.handleCopilotTurn(tutorId, body);
}

// --------------------------------------------------------------------- tests

test("a request for a lesson is classified and drafted by the existing builder", async () => {
  const { student, plan } = await learner("Create A");
  turnReply = () => createReply();
  const before = calls.length;

  const reply = await turn(tutorA.id, { studentId: student.id, question: "Plan a zoo lesson for this student" });
  assert.equal(reply.status, 200);
  const proposal = reply.body.proposal;
  assert.ok(proposal, "a proposal comes back");
  assert.equal(proposal.kind, "create_lesson");
  assert.equal(reply.body.conversationId.length > 0, true);

  // Exactly the interpretation call and the two calls a fresh build makes.
  assert.equal(calls.length - before, 3, "one interpretation call, then the builder's two");
  assert.match(calls[before].messages[0].content, /"CopilotTurn"/);
  assert.match(calls[before + 1].messages[0].content, /"LessonBlueprint"/);
  assert.match(calls[before + 2].messages[0].content, /"LessonMaterials"/);

  // What the records already know is filled, not asked for.
  assert.equal(proposal.fields.topic, "Zoo animals");
  assert.equal(proposal.fields.minutes, 45, "the plan's length, since the tutor did not give one");
  assert.equal(proposal.fields.level, "A2", "the student's level, since the tutor did not give one");
  assert.deepEqual(proposal.fields.objectives, ["Name five zoo animals"]);
  assert.equal(proposal.fields.wishes, "a game at the end");

  // A real preview: the materials the builder wrote.
  assert.ok(Array.isArray(proposal.slides) && proposal.slides.length >= 1, "the preview has slides");
  assert.ok(proposal.slides.some((s) => s.title === "Meet the animals"));
  assert.equal(proposal.apply.via, "draft");

  // The approved objective and the family's requirement reached the builder.
  const blueprintPrompt = calls[before + 1].messages[1].content;
  assert.match(blueprintPrompt, /Name five zoo animals/, "the plan's mandatory objective is given to the builder");
  assert.match(blueprintPrompt, /No scary animals/, "the family's requirement is given to the builder");
  assert.match(
    calls[before].messages[0].content,
    /approved objectives and the family's requirements are fixed/i,
    "the rules say the plan's objectives are fixed",
  );

  // Nothing is on the plan: the proposal is only held on the plan's record.
  const stored = await store.getPlan(plan.id);
  assert.equal(stored.cards.length, 1, "the plan's board is unchanged");
  const pending = stored.copilotApprovals?.find((row) => row.status === "pending");
  assert.ok(pending, "the proposal is held on the plan record");
  assert.equal(pending.id, proposal.id);
  assert.equal(pending.kind, "create_lesson");
  assert.equal(pending.payload.card.objectiveIds[0], "o1", "the lesson serves the plan's approved objective");
  assert.ok((pending.payload.card.materials?.slides.length ?? 0) >= 1);
  assert.ok(!stored.cards.some((card) => card.id === pending.payload.card.id), "the draft card is not on the board");

  // The proposal is not a chat record: the conversation holds the words only.
  const conversation = await store.getCopilotConversation(reply.body.conversationId);
  assert.equal(conversation.messages.length, 2);
  assert.ok(!JSON.stringify(conversation).includes("Meet the animals"), "the materials are not stored in the chat");
});

test("creation asks only for the topic, the one essential the records cannot supply", async () => {
  const { student, plan } = await learner("Create B");
  turnReply = () => createReply({ topic: "", objectives: [] });
  const before = calls.length;

  const reply = await turn(tutorA.id, { studentId: student.id, question: "Make me a lesson" });
  assert.equal(reply.status, 200);
  assert.equal(reply.body.proposal, undefined, "no proposal without a topic");
  assert.match(reply.body.answer, /what should the lesson be about/i);
  assert.equal(calls.length - before, 1, "only the interpretation call: the builder is not asked");
  const stored = await store.getPlan(plan.id);
  assert.ok(!stored.copilotApprovals?.some((row) => row.status === "pending"));
  assert.equal(stored.cards.length, 1);
});

test("nothing is applied, kept or published without the tutor's explicit keep", async () => {
  const { student, plan } = await learner("Create C");
  turnReply = () => createReply();

  const reply = await turn(tutorA.id, { studentId: student.id, question: "Plan a zoo lesson" });
  const proposal = reply.body.proposal;
  assert.ok(proposal);
  const drafted = await store.getPlan(plan.id);
  assert.equal(drafted.cards.length, 1, "not applied by the turn");

  // The existing plan save is the keep: the card joins the board with its materials.
  const kept = await actions.keepCopilotDraft({ tutorId: tutorA.id, planId: plan.id, draftId: proposal.id });
  assert.equal(kept.ok, true);
  const afterKeep = await store.getPlan(plan.id);
  assert.equal(afterKeep.cards.length, 2, "one lesson added");
  assert.ok(!afterKeep.copilotApprovals?.some((row) => row.status === "pending"), "the proposal is decided once kept");
  assert.equal(afterKeep.copilotApprovals?.find((row) => row.id === proposal.id)?.status, "applied");
  assert.deepEqual(afterKeep.cards[1].materials, drafted.copilotApprovals.find((row) => row.id === proposal.id).payload.card.materials, "the kept lesson is the preview");
  assert.equal(kept.cardId, afterKeep.cards[1].id);

  // A repeated keep is the same result, never a second lesson (F07-T05).
  const again = await actions.keepCopilotDraft({ tutorId: tutorA.id, planId: plan.id, draftId: proposal.id });
  assert.equal(again.ok, true);
  assert.equal(again.already, true);
  assert.equal(again.cardId, kept.cardId);
  assert.equal((await store.getPlan(plan.id)).cards.length, 2, "no duplicate lesson");

  // Discard forgets a draft that was never on the plan; no card changes.
  turnReply = () => createReply({ topic: "Zoo animals again" });
  const second = await turn(tutorA.id, { studentId: student.id, question: "Plan another zoo lesson" });
  assert.ok(second.body.proposal);
  const dropped = await actions.discardCopilotDraft({
    tutorId: tutorA.id,
    planId: plan.id,
    draftId: second.body.proposal.id,
  });
  assert.equal(dropped.ok, true);
  const afterDiscard = await store.getPlan(plan.id);
  assert.ok(!afterDiscard.copilotApprovals?.some((row) => row.status === "pending"));
  assert.equal(afterDiscard.copilotApprovals?.find((row) => row.id === second.body.proposal.id)?.status, "discarded");
  assert.equal(afterDiscard.cards.length, 2, "discarding adds and removes nothing");
});

test("an edit changes only the named slide and every other slide stays byte-identical", async () => {
  const { student, plan, card } = await learner("Edit A");
  turnReply = () => editReply({ slideNumbers: [2] });
  const before = calls.length;

  const reply = await turn(tutorA.id, {
    studentId: student.id,
    cardId: card.id,
    question: "Make slide 2 simpler",
  });
  assert.equal(reply.status, 200);
  const proposal = reply.body.proposal;
  assert.ok(proposal, "a proposal comes back");
  assert.equal(proposal.kind, "edit_slides");
  assert.equal(calls.length - before, 2, "one interpretation call, one slide rewrite");
  assert.match(calls[before + 1].messages[0].content, /"Slide"/);

  assert.equal(proposal.items.length, 1, "only the named slide is proposed");
  assert.equal(proposal.items[0].status, "changed");
  assert.equal(proposal.items[0].number, 2);
  assert.equal(proposal.items[0].before.title, "Zoo words");
  assert.equal(proposal.items[0].after.title, "Zoo animals");
  assert.equal(proposal.apply.via, "slide-ops");
  assert.equal(proposal.apply.cardId, card.id);

  // The lesson is untouched until applied.
  const stored = await store.getPlan(plan.id);
  assert.deepEqual(stored.cards[0].materials, card.materials, "the proposal writes nothing");

  // Applying it is the existing slides save: the same ops the editor sends.
  const parsed = slideSave.OpsIn.safeParse({ ops: proposal.apply.ops, ai: true });
  assert.equal(parsed.success, true);
  assert.equal(parsed.data.ops.length, 1, "one operation, for the one slide");
  assert.equal(parsed.data.ops[0].op, "set");
  assert.equal(parsed.data.ops[0].id, "s2");
  const current = stored.cards[0].materials;
  const done = slideSave.applySlideOps(current.slides, parsed.data.ops, {
    topic: stored.cards[0].topic,
    now: "2026-12-07T12:00:00.000Z",
    hashOf: slideEdit.slideHash,
    held: current.held,
  });
  assert.ok(!("error" in done));
  assert.equal(done.slides.length, 3, "no slide is added or removed");
  assert.equal(done.slides[1].title, "Zoo animals", "the named slide changed");
  assert.equal(done.slides[0], current.slides[0], "slide 1 is the same object, untouched");
  assert.equal(done.slides[2], current.slides[2], "slide 3 is the same object, untouched");
  assert.equal(JSON.stringify(done.slides[0]), JSON.stringify(current.slides[0]));
  assert.equal(JSON.stringify(done.slides[2]), JSON.stringify(current.slides[2]));
  assert.equal(done.slides[1].id, "s2", "a rewritten slide keeps its id");
  assert.ok(done.slides[1].editedAt, "the rewritten slide is marked as the tutor's accepted change");

  // The plan's approved objectives and the card's are untouched.
  const finalPlan = await store.getPlan(plan.id);
  assert.deepEqual(finalPlan.objectives, stored.objectives);
  assert.deepEqual(finalPlan.cards[0].objectiveIds, ["o1"]);
});

test("an edit of a card's fields changes only the field the tutor named", async () => {
  const { student, plan, card } = await learner("Edit B");
  turnReply = () =>
    editReply({
      scope: "card",
      slideNumbers: [],
      wish: "",
      card: { topic: "", goal: "Talk about zoo animals to a friend", words: [] },
    });
  const before = calls.length;

  const reply = await turn(tutorA.id, { studentId: student.id, cardId: card.id, question: "Change its goal" });
  assert.equal(reply.status, 200);
  const proposal = reply.body.proposal;
  assert.ok(proposal);
  assert.equal(proposal.kind, "edit_card");
  assert.equal(calls.length - before, 1, "no rewrite call for a field change");
  assert.deepEqual(proposal.apply.fields, { goal: "Talk about zoo animals to a friend" }, "only the goal");
  assert.deepEqual(
    proposal.changes.map((change) => change.field),
    ["goal"],
  );
  // Nothing written by the turn; the app's card save writes only these fields.
  const stored = await store.getPlan(plan.id);
  assert.equal(stored.cards[0].goal, "Name zoo animals");
  assert.deepEqual(stored.cards[0].words, card.words);
  assert.equal(stored.cards[0].topic, card.topic);
});

test("a consequential request is answered, never offered as an action", async () => {
  const { student } = await learner("Consequential");
  turnReply = () => ({
    answer: "This version cannot send anything to a family, publish a lesson or delete one.",
    intent: "answer",
  });
  const before = calls.length;

  const reply = await turn(tutorA.id, {
    studentId: student.id,
    question: "Send this lesson's homework to the parent and delete the old one",
  });
  assert.equal(reply.status, 200);
  assert.equal(reply.body.proposal, undefined);
  assert.match(reply.body.answer, /cannot/i);
  assert.equal(calls.length - before, 1);

  // The only actions the copilot has are the two safe ones; the prompt says the rest is out of its hands.
  assert.deepEqual([...actions.COPILOT_ACTION_KINDS], ["create_lesson", "edit_slides", "edit_card"]);
  const system = calls[before].messages[0].content;
  for (const forbidden of ["send", "publish", "delete", "reorder", "curriculum"]) {
    assert.match(system, new RegExp(forbidden, "i"), `the rules name "${forbidden}" as not allowed`);
  }
});

test("an ambiguous request asks instead of guessing", async () => {
  // Two lessons and no lesson chosen: which one?
  const { student } = await learner("Ambiguous", { extraCard: true });
  turnReply = () => editReply({ slideNumbers: [1] });
  const before = calls.length;
  const which = await turn(tutorA.id, { studentId: student.id, question: "Make slide 1 shorter" });
  assert.equal(which.status, 200);
  assert.equal(which.body.proposal, undefined);
  assert.match(which.body.answer, /which lesson/i);
  assert.equal(calls.length - before, 1, "no rewrite without knowing the lesson");

  // One lesson, but no slide named: which slide?
  const single = await learner("Ambiguous Single");
  turnReply = () => editReply({ slideNumbers: [] });
  const beforeSlide = calls.length;
  const slide = await turn(tutorA.id, {
    studentId: single.student.id,
    cardId: single.card.id,
    question: "Make that slide shorter",
  });
  assert.equal(slide.status, 200);
  assert.equal(slide.body.proposal, undefined);
  assert.match(slide.body.answer, /which slide/i);
  assert.equal(calls.length - beforeSlide, 1);
  assert.equal((await store.getPlan(single.plan.id)).cards[0].materials.slides[1].title, "Zoo words");
});

test("with the copilot pilot off nothing is offered and no model is called", async () => {
  const { student } = await learner("Flag Off");
  delete process.env.COPILOT_TUTORS;
  try {
    assert.equal(await copilotOpenTo(tutorA.id), false);
    assert.equal(await actions.copilotActionsOpenTo(tutorA.id), false);
    const before = calls.length;
    const reply = await turn(tutorA.id, { studentId: student.id, question: "Plan a zoo lesson" });
    assert.equal(reply.status, 404);
    assert.equal(calls.length, before, "no model call behind a closed gate");
  } finally {
    process.env.COPILOT_TUTORS = PILOT;
  }
});

test("acting needs the lesson-plan pilot too; with it closed the turn only answers", async () => {
  const { student, plan } = await learner("Plans Closed");
  delete process.env.LESSON_PLANS_TUTORS;
  try {
    turnReply = () => createReply();
    const before = calls.length;
    const reply = await turn(tutorA.id, { studentId: student.id, question: "Plan a zoo lesson" });
    assert.equal(reply.status, 200);
    assert.equal(reply.body.proposal, undefined, "no action offered without the plan pilot");
    assert.equal(calls.length - before, 1, "only the interpretation call");
    assert.ok(!(await store.getPlan(plan.id)).copilotApprovals?.some((row) => row.status === "pending"));
  } finally {
    process.env.LESSON_PLANS_TUTORS = PILOT;
  }
});

test("the calls are recorded with purpose copilot, and the action's own purpose", async () => {
  const { student, card } = await learner("Usage");
  turnReply = () => createReply();
  await turn(tutorA.id, { studentId: student.id, question: "Plan a zoo lesson" });
  const copilot = await usageLines(
    (row) => row.purpose === "copilot" && row.studentId === student.id,
    3,
  );
  assert.ok(copilot.length >= 3, `the interpretation and both build calls are copilot (${copilot.length})`);
  assert.ok(copilot.every((row) => row.tutorId === tutorA.id && row.ok !== false));

  // A slide rewrite keeps the existing operation's own purpose.
  turnReply = () => editReply({ slideNumbers: [3] });
  await turn(tutorA.id, { studentId: student.id, cardId: card.id, question: "Change slide 3" });
  const regeneration = await usageLines(
    (row) => row.purpose === "regeneration" && row.studentId === student.id,
  );
  assert.ok(regeneration.length >= 1, "the existing slide proposal records its own purpose");
});

test("only a tutor's own student and plan can be acted on", async () => {
  const { student, plan } = await learner("Ownership");
  turnReply = () => createReply();
  const reply = await turn(tutorA.id, { studentId: student.id, question: "Plan a zoo lesson" });
  assert.ok(reply.body.proposal);

  // Another tutor cannot keep this tutor's draft.
  const foreign = await actions.keepCopilotDraft({
    tutorId: tutorB.id,
    planId: plan.id,
    draftId: reply.body.proposal.id,
  });
  assert.equal(foreign.ok, false);
  assert.equal((await store.getPlan(plan.id)).cards.length, 1, "nothing was added");

  // Another tutor cannot make the copilot act on this child.
  process.env.COPILOT_TUTORS = "*";
  process.env.LESSON_PLANS_TUTORS = "*";
  try {
    const before = calls.length;
    const stolen = await turn(tutorB.id, { studentId: student.id, question: "Plan a zoo lesson" });
    assert.equal(stolen.status, 404);
    assert.equal(calls.length, before);
  } finally {
    process.env.COPILOT_TUTORS = PILOT;
    process.env.LESSON_PLANS_TUTORS = PILOT;
  }
});

// Restore the real fetch for anything that runs after this file.
after(() => {
  globalThis.fetch = realFetch;
});
