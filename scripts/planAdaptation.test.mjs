/**
 * F08-T04, adapting an approved plan without taking it from the tutor: a
 * change is proposed only from reliable evidence, saved on the plan's own
 * record with what it was read from, and applied only when the tutor
 * approves - once. Repeated evidence raises no second suggestion, a plan
 * that moved on refuses a stale one, and a paused plan does neither.
 * Fictional data only; no model is called.
 *
 * The store writes under process.cwd()/data, so this runs in a temp folder.
 */
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

process.chdir(mkdtempSync(path.join(tmpdir(), "aloudli-plan-adaptation-")));

const adaptation = await import("../src/lib/planAdaptation.ts");
const { objectiveProgress } = await import("../src/lib/objectiveProgress.ts");
const plans = await import("../src/lib/plans.ts");
const store = await import("../src/lib/store.ts");

const NOW = "2026-12-07T10:00:00.000Z";
const LATER = "2026-12-08T09:00:00.000Z";

const goal = (id, extra = {}) => ({ id, text: `Goal ${id}`, mandatory: true, createdAt: NOW, ...extra });
const milestone = (id, extra = {}) => ({ id, goalId: "g1", text: `Stage ${id}`, mandatory: false, createdAt: NOW, ...extra });
const objective = (id, extra = {}) => ({
  id,
  milestoneId: "m1",
  text: `Can ${id}`,
  successCriteria: "does it without help",
  estimatedEffort: "small",
  mandatory: false,
  createdAt: NOW,
  ...extra,
});
const card = (id, objectiveIds, status = "planned", lessonId) => ({
  id,
  topic: id,
  words: [],
  goal: "",
  source: "ai",
  status,
  updatedAt: NOW,
  objectiveIds,
  ...(lessonId && { lessonId }),
});
const check = (done = [], partial = [], missed = [], unclear = []) => ({ done, partial, missed, unclear, at: NOW });
const lesson = (id, planCheck) => ({ id, planCheck });

/** Two objectives: o1 on a taught, checked, fully reached lesson; o2 still to come. */
const plan = (extra = {}) => ({
  id: "plan-1",
  tutorId: "tutor-1",
  durationMinutes: 30,
  createdAt: NOW,
  lifecycle: "active",
  goals: [goal("g1")],
  milestones: [milestone("m1")],
  objectives: [objective("o1"), objective("o2", { prerequisiteIds: ["o1"] })],
  cards: [card("c1", ["o1"], "done", "l1"), card("c2", ["o2"])],
  ...extra,
});
const lessons = [lesson("l1", check(["names 8 foods without help"]))];

/** The plan after a patch, the way a caller applies one. */
const applied = (p, outcome) => ({ ...p, ...outcome.patch });

/** A plan with a pending suggestion saved, as proposeAdaptation would. */
function withProposal(p = plan()) {
  const derived = adaptation.derivedAdaptation(p, lessons, NOW);
  assert.ok(derived && "proposal" in derived, "expected a suggestion");
  return { proposal: derived.proposal, plan: { ...p, adaptations: [derived.proposal] } };
}

test("a met objective is proposed to be skipped, with its evidence, reason and base revision", () => {
  const derived = adaptation.derivedAdaptation(plan(), lessons, NOW);
  assert.ok(derived && "proposal" in derived);
  const p = derived.proposal;
  assert.equal(p.kind, "skip_objective");
  assert.equal(p.objectiveId, "o1");
  assert.equal(p.milestoneId, "m1");
  assert.deepEqual(p.evidenceRefs, ["l1"]);
  assert.match(p.reason, /Skip "Can o1": All 1 point reached, across 1 checked lesson/);
  assert.equal(p.authorisation, "tutor_approval");
  assert.equal(p.baseRevision, adaptation.planRevision(plan()));
  assert.equal(p.status, "proposed");
  assert.equal(p.decidedAt, undefined);
});

test("only reliable evidence proposes: a partly met or unrecorded objective does not", () => {
  const partly = [lesson("l1", check([], ["names 8 foods without help"]))];
  assert.equal(adaptation.derivedAdaptation(plan(), partly, NOW), null);
  // Taught and checked, but the check could not tell: not met, nothing proposed.
  const unclear = [lesson("l1", check([], [], [], ["names 8 foods without help"]))];
  assert.equal(adaptation.derivedAdaptation(plan(), unclear, NOW), null);
  // A card done with no check behind it proves the lesson happened, not the learning.
  assert.equal(adaptation.derivedAdaptation(plan(), [], NOW), null);
});

test("nothing is applied until the tutor approves, and completed lessons are kept", () => {
  const { proposal, plan: saved } = withProposal();
  assert.equal(saved.objectives.find((o) => o.id === "o1").retiredAt, undefined);

  const out = adaptation.decidedAdaptation(saved, proposal.id, "approve", LATER);
  assert.ok("patch" in out && !("error" in out));
  const after = applied(saved, out);

  // The objective is retired, never deleted; the one it precedes stays live.
  assert.equal(after.objectives.find((o) => o.id === "o1").retiredAt, LATER);
  assert.equal(after.objectives.find((o) => o.id === "o2").retiredAt, undefined);
  // The taught card and its lesson are exactly as they were: progress is history, not erased.
  assert.deepEqual(after.cards, saved.cards);
  assert.deepEqual(saved.cards.find((c) => c.id === "c1"), card("c1", ["o1"], "done", "l1"));
  assert.equal(objectiveProgress(after, lessons).find((r) => r.id === "o1").status, "history");
  // The decision is recorded with the proposal it decided.
  const record = after.adaptations.find((a) => a.id === proposal.id);
  assert.equal(record.status, "approved");
  assert.equal(record.decidedAt, LATER);
  assert.equal(record.baseRevision, saved.adaptations[0].baseRevision);
});

test("repeated evidence raises one suggestion, not two", () => {
  const { proposal, plan: saved } = withProposal();
  const again = adaptation.derivedAdaptation(saved, lessons, NOW);
  assert.ok(again && "existing" in again);
  assert.equal(again.existing.id, proposal.id);
  assert.equal(saved.adaptations.length, 1);
});

test("a suggestion is refused as stale when the plan moved on", () => {
  const { proposal, plan: saved } = withProposal();
  // The plan moved on: a new objective joined the structure since it was read.
  const moved = { ...saved, objectives: [...saved.objectives, objective("o3")] };
  assert.notEqual(adaptation.planRevision(moved), adaptation.planRevision(saved));

  const out = adaptation.decidedAdaptation(moved, proposal.id, "approve", LATER);
  assert.ok("error" in out);
  assert.match(out.error, /moved on since this was suggested/);
  assert.ok("patch" in out, "a stale suggestion is recorded as stale");
  const after = applied(moved, out);
  assert.equal(after.adaptations.find((a) => a.id === proposal.id).status, "stale");
  assert.equal(after.objectives.find((o) => o.id === "o1").retiredAt, undefined);
});

test("a paused plan produces no suggestion and applies none", () => {
  assert.equal(adaptation.derivedAdaptation({ ...plan(), lifecycle: "paused" }, lessons, NOW), null);
  // One that was waiting before the pause is not applied either.
  const { proposal, plan: saved } = withProposal();
  const out = adaptation.decidedAdaptation({ ...saved, lifecycle: "paused" }, proposal.id, "approve", LATER);
  assert.match(out.error, /paused/);
  assert.ok(!("patch" in out));
  assert.equal(saved.objectives.find((o) => o.id === "o1").retiredAt, undefined);
});

test("a rejected suggestion is recorded and not raised again for that objective", () => {
  const { proposal, plan: saved } = withProposal();
  const out = adaptation.decidedAdaptation(saved, proposal.id, "reject", LATER);
  assert.ok("patch" in out && !("error" in out));
  const after = applied(saved, out);
  assert.equal(after.objectives.find((o) => o.id === "o1").retiredAt, undefined);
  assert.equal(after.adaptations.find((a) => a.id === proposal.id).status, "rejected");

  const again = adaptation.derivedAdaptation(after, lessons, NOW);
  assert.ok(again && "existing" in again);
  assert.equal(again.existing.status, "rejected");
});

test("saved on the plan record: one suggestion, then applied in one approved write", async () => {
  const taught = await store.createLesson({ title: "Food", mode: "online", studentId: "student-1", capture: "tutor", language: "en" });
  await store.updateLesson(taught.id, { planCheck: check(["names 8 foods without help"]) });
  const stored = await store.createPlan({
    tutorId: "tutor-1",
    studentId: "student-1",
    durationMinutes: 30,
    lifecycle: "active",
    goals: [goal("g1")],
    milestones: [milestone("m1")],
    objectives: [objective("o1"), objective("o2", { prerequisiteIds: ["o1"] })],
  });
  await store.updatePlan(stored.id, { cards: [card("c1", ["o1"], "done", taught.id), card("c2", ["o2"])] });

  const first = await plans.proposeAdaptation(stored.id);
  assert.ok(first.proposal);
  const second = await plans.proposeAdaptation(stored.id);
  assert.equal(second.proposal, undefined);
  assert.equal(second.existing.id, first.proposal.id);
  const waiting = await store.getPlan(stored.id);
  assert.equal(waiting.adaptations.length, 1);
  assert.equal(waiting.objectives.find((o) => o.id === "o1").retiredAt, undefined);

  const decided = await plans.decideAdaptation(stored.id, first.proposal.id, "approve", LATER);
  assert.equal(decided.error, undefined);
  const after = await store.getPlan(stored.id);
  assert.equal(after.objectives.find((o) => o.id === "o1").retiredAt, LATER);
  assert.equal(after.adaptations[0].status, "approved");
  // The completed lesson and the card that points at it are untouched.
  assert.deepEqual(after.cards, waiting.cards);
  const keptLesson = await store.getLesson(taught.id);
  assert.deepEqual(keptLesson.planCheck.done, ["names 8 foods without help"]);
});
