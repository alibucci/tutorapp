/**
 * FF-001: the copilot prepares a schedule change from the tutor's words, and
 * nothing is saved until the tutor confirms it.
 *
 * What this checks:
 * - the model sees today's date and the lessons as times, never a name;
 * - a "schedule" turn stores a pending change on the chat and leaves the
 *   student's schedule untouched;
 * - Confirm applies exactly the stored change; a second Confirm is a no-op;
 * - a change made in settings in between makes the stored one stale (409);
 * - Discard changes nothing; another tutor's chat is not found;
 * - a clash with another student's lesson is shown, not silently moved;
 * - a group is reached by its number, and an unclear request asks back;
 * - the plan-approval path still cannot execute a schedule change.
 *
 * Fictional records only. The store writes under process.cwd()/data, so the
 * suite runs in a temp folder. `fetch` is stubbed: no real model call happens.
 */
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, test } from "node:test";

const ROOT = mkdtempSync(path.join(tmpdir(), "aloudli-copilot-schedule-"));
process.chdir(ROOT);
process.env.DEEPSEEK_API_KEY = "test-only";
process.env.DEEPSEEK_BASE_URL = "http://deepseek.invalid";

const store = await import("../src/lib/store.ts");
const answer = await import("../src/lib/copilot/answer.ts");
const schedule = await import("../src/lib/copilot/schedule.ts");
const registry = await import("../src/lib/copilot/registry.ts");
const { addDays, weekdayOf } = await import("../src/lib/lessonTimes.ts");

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

const tutorA = await store.createTutor({ email: "sched-a@example.test", name: "Tutor A", passwordHash: "x" });
const tutorB = await store.createTutor({ email: "sched-b@example.test", name: "Tutor B", passwordHash: "x" });
process.env.COPILOT_TUTORS = tutorA.id;
process.env.LESSON_PLANS_TUTORS = tutorA.id;

const today = new Date().toISOString().slice(0, 10);
/** The next date (after today) that falls on this weekday. */
const nextOn = (day) => {
  let d = addDays(today, 1);
  while (weekdayOf(d) !== day) d = addDays(d, 1);
  return d;
};
const at = "2026-11-01T00:00:00.000Z";
const weekly = (slots, minutes = 60) => ({ slots, minutes, updatedAt: at });

async function learner(name, lessonTimes) {
  const student = await store.createStudent(name, tutorA.id);
  if (lessonTimes) await store.updateStudent(student.id, () => ({ lessonTimes }));
  return store.getStudent(student.id);
}

const p0 = (res) => res.body.scheduleProposal;
const turn = (body) => answer.handleCopilotTurn(tutorA.id, { today, ...body });

test("a schedule turn prepares a change, names no one to the model, and saves nothing", async () => {
  const pip = await learner("Pipwick Fernhollow", weekly([{ day: 1, time: "16:00" }]));
  prompts = [];
  turnReply = () => ({
    answer: "Moving to Sunday.",
    intent: "schedule",
    schedule: { target: "student", group: "", ops: [{ op: "set_weekly", slots: [{ day: 0, time: "15:30", minutes: 70 }] }], ask: "" },
  });
  const res = await turn({ studentId: pip.id, question: "Pipwick's lessons are every Sunday 15:30 to 16:40 from now on" });
  assert.equal(res.status, 200);
  assert.ok(res.body.scheduleProposal, "a change is prepared");
  assert.equal(res.body.proposal, undefined);
  const prompt = prompts.join("\n");
  assert.doesNotMatch(prompt, /Pipwick|Fernhollow/, "the model never sees the name");
  assert.match(prompt, new RegExp(`Today is \\w+ ${today}`));
  assert.match(prompt, /Mon 16:00–17:00/, "the current lessons are given as times");
  assert.match(res.body.answer, /Nothing is saved until you confirm/);
  assert.match(p0(res).lines[0], /Every week: Sunday 15:30–16:40/);

  const p = res.body.scheduleProposal;
  assert.equal(p.state, "pending");
  assert.equal(p.base, at);
  assert.deepEqual((await store.getStudent(pip.id)).lessonTimes, pip.lessonTimes, "the schedule is untouched");
  const chat = await store.getCopilotConversation(res.body.conversationId);
  assert.equal(chat.scheduleProposals.length, 1);

  // Confirm applies it; a second Confirm is a no-op.
  const done = await schedule.decideScheduleProposal(tutorA.id, res.body.conversationId, p.id, "apply");
  assert.equal(done.status, 200);
  assert.equal(done.body.state, "applied");
  const saved = (await store.getStudent(pip.id)).lessonTimes;
  assert.deepEqual(saved.slots, [{ day: 0, time: "15:30", minutes: 70 }]);
  const again = await schedule.decideScheduleProposal(tutorA.id, res.body.conversationId, p.id, "apply");
  assert.equal(again.status, 200);
  assert.equal(again.body.already, true);
  assert.equal((await store.getStudent(pip.id)).lessonTimes.updatedAt, saved.updatedAt, "not written twice");

  // Another tutor cannot see or decide it.
  const other = await schedule.decideScheduleProposal(tutorB.id, res.body.conversationId, p.id, "apply");
  assert.equal(other.status, 404);
});

test("a change made in settings after the preview makes it stale; Discard changes nothing", async () => {
  const tam = await learner("Tamsin Oakridge", weekly([{ day: 2, time: "10:00" }]));
  const date = nextOn(2);
  turnReply = () => ({
    answer: "Cancelling.",
    intent: "schedule",
    schedule: { target: "student", group: "", ops: [{ op: "cancel_once", date, time: "10:00" }], ask: "" },
  });
  const res = await turn({ studentId: tam.id, question: "cancel next Tuesday" });
  const p = res.body.scheduleProposal;
  assert.ok(p);
  await store.updateStudent(tam.id, (s) => ({ lessonTimes: { ...s.lessonTimes, minutes: 45, updatedAt: new Date().toISOString() } }));
  const stale = await schedule.decideScheduleProposal(tutorA.id, res.body.conversationId, p.id, "apply");
  assert.equal(stale.status, 409, "refused over newer work");
  assert.equal((await store.getStudent(tam.id)).lessonTimes.cancelled, undefined);

  const res2 = await turn({ studentId: tam.id, question: "cancel next Tuesday", conversationId: res.body.conversationId });
  const chat = await store.getCopilotConversation(res.body.conversationId);
  assert.equal(chat.scheduleProposals.filter((x) => x.state === "pending").length, 1, "the newer one replaces the older");
  const before = JSON.stringify(await store.getStudent(tam.id));
  const dropped = await schedule.decideScheduleProposal(tutorA.id, res.body.conversationId, res2.body.scheduleProposal.id, "discard");
  assert.equal(dropped.body.state, "discarded");
  assert.equal(JSON.stringify(await store.getStudent(tam.id)), before);
  const late = await schedule.decideScheduleProposal(tutorA.id, res.body.conversationId, res2.body.scheduleProposal.id, "apply");
  assert.equal(late.status, 409, "a discarded change cannot be applied");
});

test("a clash with another lesson is shown, and an unclear request asks back", async () => {
  await learner("Brindle Ashcombe", weekly([{ day: 4, time: "17:00" }]));
  const wren = await learner("Wren Holloway", weekly([{ day: 1, time: "09:00" }]));
  turnReply = () => ({
    answer: "Adding Thursday.",
    intent: "schedule",
    schedule: { target: "student", group: "", ops: [{ op: "add_slot", day: 4, time: "17:30", minutes: 60 }], ask: "" },
  });
  const res = await turn({ studentId: wren.id, question: "add Thursday 17:30" });
  assert.ok(res.body.scheduleProposal.conflicts.length > 0);
  assert.match(res.body.scheduleProposal.conflicts[0], /Brindle Ashcombe/, "the tutor sees whose lesson it overlaps");
  assert.match(res.body.answer, /overlaps/);

  turnReply = () => ({
    answer: "Prepared.",
    intent: "schedule",
    schedule: { target: "student", group: "", ops: [], ask: "Is that 5 in the morning or 5 in the afternoon?" },
  });
  const unclear = await turn({ studentId: wren.id, question: "move it to 5" });
  assert.equal(unclear.body.scheduleProposal, undefined);
  assert.match(unclear.body.answer, /morning or 5 in the afternoon/);
});

test("a group is reached by its number; a past date is refused", async () => {
  const kit = await learner("Kit Marrowby", weekly([{ day: 3, time: "12:00" }]));
  const other = await learner("Lark Penfold");
  const group = await store.createGroup({
    tutorId: tutorA.id,
    name: "Wednesday readers",
    studentIds: [kit.id, other.id],
    objectives: [],
    membership: [],
    lessonTimes: weekly([{ day: 5, time: "15:00" }], 45),
  });
  turnReply = () => ({
    answer: "Prepared.",
    intent: "schedule",
    schedule: { target: "group", group: "1", ops: [{ op: "set_length", minutes: 60 }], ask: "" },
  });
  const res = await turn({ studentId: kit.id, question: "make the group lesson an hour" });
  const p = res.body.scheduleProposal;
  assert.deepEqual(p.target, { kind: "group", id: group.id });
  assert.equal(p.name, "Wednesday readers");
  const done = await schedule.decideScheduleProposal(tutorA.id, res.body.conversationId, p.id, "apply");
  assert.equal(done.status, 200);
  assert.equal((await store.getGroup(group.id)).lessonTimes.minutes, 60);
  assert.equal((await store.getStudent(kit.id)).lessonTimes.minutes, 60, "the student's own lessons are a separate schedule");

  turnReply = () => ({
    answer: "Prepared.",
    intent: "schedule",
    schedule: { target: "student", group: "", ops: [{ op: "cancel_once", date: addDays(today, -3), time: "12:00" }], ask: "" },
  });
  const past = await turn({ studentId: kit.id, question: "cancel last week's" });
  assert.equal(past.body.scheduleProposal, undefined);
  assert.match(past.body.answer, /could not prepare/i);
});

test("the plan-approval path still cannot execute a schedule change", async () => {
  assert.ok(!registry.EXECUTABLE_COPILOT_KINDS.includes("schedule_change"));
  const out = await registry.runCopilotAction("schedule_change", { approval: { kind: "schedule_change" } });
  assert.equal(out.ok, false);
  assert.equal(out.status, 403);
});
