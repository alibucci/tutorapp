/**
 * F08-T05, group learning plans and individual differentiation: one shared
 * roadmap for a group, each child's state and support/challenge/check/
 * homework recommendation from that child's own evidence, group evidence and
 * absences never read as a child's failure or mastery, membership changes
 * that keep everyone's history, and the group's privacy door. Fictional data
 * only; no model is called.
 */
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

const { canReadGroup, childGroupHistory, groupPlanView, groupPlanViewFor, groupRoster, readableGroups, reconcileMembership, recommendationsFor, sharedRoadmap } =
  await import("../src/lib/groupPlans.ts");

const T0 = "2026-11-01T09:00:00.000Z";
const day = (n) => new Date(Date.parse(T0) + n * 86_400_000).toISOString();

const goal = (id, over = {}) => ({ id, text: `Goal ${id}`, mandatory: true, createdAt: T0, ...over });
const milestone = (id, over = {}) => ({ id, goalId: "g1", text: `Stage ${id}`, mandatory: false, createdAt: T0, ...over });
const objective = (id, over = {}) => ({
  id,
  milestoneId: "m1",
  text: `Can ${id}`,
  successCriteria: "without help",
  estimatedEffort: "small",
  mandatory: false,
  createdAt: T0,
  ...over,
});
const card = (id, objectiveIds, status = "planned", over = {}) => ({
  id,
  topic: `Topic ${id}`,
  words: [],
  goal: "",
  source: "ai",
  status,
  updatedAt: T0,
  objectiveIds,
  ...over,
});

/** A group plan: two live objectives (o2 after o1), a retired one, and a moved card. */
const plan = (over = {}) => ({
  id: "plan-a",
  tutorId: "tutor-a",
  groupId: "grp-a",
  durationMinutes: 45,
  createdAt: T0,
  lifecycle: "active",
  goals: [goal("g1")],
  milestones: [milestone("m1")],
  objectives: [objective("o1"), objective("o2", { prerequisiteIds: ["o1"] }), objective("o0", { retiredAt: day(3) })],
  cards: [
    card("c1", ["o1"]),
    card("c2", ["o2"]),
    card("c3", ["o1"], "moved"),
    card("c4", ["o0"]),
  ],
  ...over,
});

const group = (over = {}) => ({
  id: "grp-a",
  tutorId: "tutor-a",
  name: "Tuesday Group",
  studentIds: ["kid-a", "kid-b"],
  objectives: "Past Simple together",
  createdAt: T0,
  ...over,
});

const child = (id, level, over = {}) => ({
  id,
  tutorId: "tutor-a",
  name: `Child ${id}`,
  createdAt: T0,
  studentKey: `k-${id}`,
  parentKey: `p-${id}`,
  skills: [],
  profile: { age: 9, level },
  ...over,
});

const skill = (id, topic, evidence = []) => ({
  id,
  topic,
  status: "improving",
  note: "",
  firstSeen: T0,
  lastSeen: T0,
  lessonIds: [],
  evidence,
});

const game = (lessonId, right, total, at = T0) => ({ at, source: "homework", lessonId, right, total });

const groupLesson = (id, ids, over = {}) => ({
  id,
  title: `Group ${id}`,
  studentId: ids[0] ?? "kid-a",
  mode: "classroom",
  language: "en",
  capture: "audio",
  kind: "group",
  groupStudentIds: ids,
  studentGroupId: "grp-a",
  createdAt: T0,
  startedAt: T0,
  transcript: [],
  debrief: [],
  debriefTranscript: [],
  interruptions: [],
  ...over,
});

const A = child("kid-a", "beginner");
const B = child("kid-b", "intermediate");

// ---------------------------------------------------------------------------
// One shared roadmap
// ---------------------------------------------------------------------------

test("the group has one shared roadmap: live goals, prerequisite order, one sequence", () => {
  const roadmap = sharedRoadmap(group(), plan());
  assert.ok(roadmap);
  assert.deepEqual(roadmap.goals.map((g) => g.id), ["g1"]);
  assert.deepEqual(roadmap.milestones.map((m) => m.id), ["m1"]);
  assert.deepEqual(roadmap.objectives.map((o) => o.id), ["o1", "o2"], "prerequisites first, retired left out");
  assert.equal(roadmap.sharedObjectives, "Past Simple together");
  assert.deepEqual(roadmap.sequence.map((c) => c.cardId), ["c1", "c2", "c4"], "a moved card is history");
  assert.deepEqual(roadmap.sequence.find((c) => c.cardId === "c4").objectiveIds, [], "a retired objective is not named");

  const view = groupPlanView({ group: group(), plan: plan(), students: [A, B], lessons: [] });
  assert.deepEqual(view.roadmap, roadmap, "every child reads the same roadmap object");
  assert.equal(view.children.length, 2);

  // One group's plan is never read as another group's.
  assert.equal(sharedRoadmap(group({ id: "grp-b" }), plan()), null);
  assert.equal(groupPlanView({ group: group({ id: "grp-b" }), plan: plan(), students: [A, B] }), null);
});

// ---------------------------------------------------------------------------
// Individual differentiation from F02 evidence
// ---------------------------------------------------------------------------

test("two children with different evidence get different recommendations, from their own records only", () => {
  const weak = child("kid-a", "elementary", { skills: [skill("s-a", "Past Simple", [game("own-a", 1, 4)])] });
  const strong = child("kid-b", "elementary", { skills: [skill("s-b", "Present Perfect", [game("own-b", 4, 4)])] });
  const view = groupPlanView({ group: group(), plan: plan(), students: [weak, strong], lessons: [] });
  const a = view.children.find((c) => c.studentId === "kid-a");
  const b = view.children.find((c) => c.studentId === "kid-b");

  assert.deepEqual(a.recommendations.map((r) => r.kind), ["support", "homework"]);
  assert.deepEqual(b.recommendations.map((r) => r.kind), ["challenge"]);
  assert.equal(a.recommendations.find((r) => r.kind === "support").topic, "Past Simple");
  assert.equal(b.recommendations.find((r) => r.kind === "challenge").topic, "Present Perfect");

  // The same level, the same group: it is the evidence that differs.
  assert.equal(a.place, "at");
  assert.equal(b.place, "at");
  assert.deepEqual(view.pitch, { level: "elementary", basis: "single" });

  const ownA = new Set(a.evidence.map((r) => r.id));
  const ownB = new Set(b.evidence.map((r) => r.id));
  for (const r of a.recommendations) {
    assert.equal(r.studentId, "kid-a");
    assert.ok(r.refs.every((id) => ownA.has(id)), `kid-a's recommendation cites only kid-a's records: ${r.refs}`);
  }
  for (const r of b.recommendations) {
    assert.equal(r.studentId, "kid-b");
    assert.ok(r.refs.every((id) => ownB.has(id)));
  }
});

test("mixed levels with the same evidence still resolve differently, at the group's typical pitch", () => {
  const beginner = child("kid-a", "beginner", { skills: [skill("s-a", "Past Simple", [game("own-a", 2, 4)])] });
  const upper = child("kid-b", "upper", { skills: [skill("s-b", "Present Perfect", [game("own-b", 2, 4)])] });
  const view = groupPlanView({ group: group(), plan: plan(), students: [beginner, upper], lessons: [] });
  const a = view.children.find((c) => c.studentId === "kid-a");
  const b = view.children.find((c) => c.studentId === "kid-b");

  assert.deepEqual(view.pitch, { level: "elementary", basis: "typical" }, "the middle level, not the weakest");
  assert.equal(a.place, "below");
  assert.equal(b.place, "above");
  assert.deepEqual(a.recommendations.map((r) => r.kind), ["support"]);
  assert.deepEqual(b.recommendations.map((r) => r.kind), ["challenge"]);
  assert.ok(!a.recommendations.some((r) => r.kind === "homework"), "neutral evidence is not a practice gap");
});

test("unreliable evidence is a question for the tutor, never support or failure", () => {
  const uncertain = child("kid-a", "elementary", {
    skills: [skill("s-a", "Past Simple", [{ ...game("own-a", 1, 4), reliability: "conflicting" }])],
  });
  const view = groupPlanView({ group: group(), plan: plan(), students: [uncertain, B], lessons: [] });
  const a = view.children.find((c) => c.studentId === "kid-a");
  assert.deepEqual(a.recommendations.map((r) => r.kind), ["check"]);
  assert.equal(a.recommendations[0].refs.length, 1);
  assert.match(a.recommendations[0].why, /conflicting/);
});

// ---------------------------------------------------------------------------
// Absence and group-only observations
// ---------------------------------------------------------------------------

test("an absence is neither failure nor mastery: it asks for a check", () => {
  // kid-a was recorded in the lesson, kid-b was a member but absent.
  const lesson = groupLesson("gl-1", ["kid-a"]);
  const view = groupPlanView({ group: group(), plan: plan(), students: [A, B], lessons: [lesson] });
  const a = view.children.find((c) => c.studentId === "kid-a");
  const b = view.children.find((c) => c.studentId === "kid-b");

  assert.equal(a.participation[0].how, "no_record", "nothing labelled as theirs is not a weakness");
  assert.deepEqual(a.absences, []);
  assert.deepEqual(b.participation, [], "not in the lesson's participant list");
  assert.deepEqual(b.absences.map((x) => x.groupLessonId), ["gl-1"]);

  for (const c of [a, b]) {
    assert.deepEqual(c.recommendations.map((r) => r.kind), ["check"]);
    assert.ok(!c.recommendations.some((r) => r.kind === "support" || r.kind === "challenge"));
  }
  assert.match(b.recommendations[0].why, /absence says nothing/i);
  assert.deepEqual(b.evidence, []);
  assert.deepEqual(b.groupEvidence, []);
});

test("a group lesson's missed points stay group evidence and never become a child's failure", () => {
  const lesson = groupLesson("gl-1", ["kid-a"], {
    planCheck: { done: [], partial: [], missed: ["Past Simple"], unclear: [], at: T0 },
    transcript: [{ t: 0, text: "I goed to the zoo.", who: "kid-a" }],
  });
  const withSkill = child("kid-a", "elementary", { skills: [skill("s-a", "Past Simple")] });
  const view = groupPlanView({ group: group(), plan: plan(), students: [withSkill, B], lessons: [lesson] });
  const a = view.children.find((c) => c.studentId === "kid-a");

  assert.ok(view.groupEvidence.length >= 1);
  const coverage = view.groupEvidence.find((r) => r.id === "coverage:gl-1");
  assert.ok(coverage);
  assert.equal(coverage.attribution, "group");
  assert.equal(coverage.movesState, false);
  assert.deepEqual(coverage.points.missed, ["Past Simple"]);
  assert.deepEqual(coverage.participants, ["kid-a"]);

  assert.deepEqual(a.evidence, [], "coverage is the group's, not this child's own evidence");
  assert.deepEqual(a.recommendations.map((r) => r.kind), ["check"]);
  assert.ok(!a.recommendations.some((r) => r.kind === "support" || r.kind === "challenge"));
  for (const r of a.recommendations) assert.ok(!r.refs.includes("coverage:gl-1"));
});

// ---------------------------------------------------------------------------
// Membership changes
// ---------------------------------------------------------------------------

test("a new member inherits the shared roadmap but none of the group's history", () => {
  const before = group({ studentIds: ["kid-a"], membership: [{ studentId: "kid-a", from: T0 }] });
  const lesson = groupLesson("gl-1", ["kid-a"], { planCheck: { done: ["Past Simple"], partial: [], missed: [], at: T0 } });
  const changed = reconcileMembership(before, ["kid-a", "kid-b"], [A, B], day(5));
  assert.deepEqual(changed.joined, ["kid-b"]);
  assert.deepEqual(changed.left, []);

  const after = { ...before, studentIds: ["kid-a", "kid-b"], membership: changed.membership };
  const view = groupPlanView({ group: after, plan: plan(), students: [A, B], lessons: [lesson] });
  const a = view.children.find((c) => c.studentId === "kid-a");
  const b = view.children.find((c) => c.studentId === "kid-b");

  assert.equal("roadmap" in b, false, "the roadmap is the view's, never copied per child");
  assert.deepEqual(view.roadmap, sharedRoadmap(after, plan()));
  assert.equal(a.groupHistory.length, 1);
  assert.deepEqual(b.groupHistory, [], "the group's past is not handed to a new member");
  assert.deepEqual(b.absences, [], "a lesson before they joined is not their absence");
  assert.equal(b.present, true);
  assert.ok(b.joinedAt, "their span opens when they joined");
});

test("a removed member keeps their history and stays on the roster", () => {
  const lesson = groupLesson("gl-1", ["kid-a", "kid-b"], {
    planCheck: { done: ["Past Simple"], partial: [], missed: [], at: T0 },
  });
  const changed = reconcileMembership(group(), ["kid-a"], [A, B], day(5));
  assert.deepEqual(changed.left, ["kid-b"]);
  const left = changed.roster.find((r) => r.studentId === "kid-b");
  assert.ok(left);
  assert.equal(left.present, false);
  assert.equal(left.to, day(5), "their span is closed, not deleted");

  const after = { ...group(), studentIds: ["kid-a"], membership: changed.membership };
  const view = groupPlanView({ group: after, plan: plan(), students: [A, B], lessons: [lesson] });
  const b = view.children.find((c) => c.studentId === "kid-b");
  assert.ok(b, "a past member is not dropped from the view");
  assert.equal(b.present, false);
  assert.equal(b.leftAt, day(5));
  assert.deepEqual(
    b.groupHistory.map((h) => [h.lessonId, h.covered]),
    [["gl-1", ["Past Simple"]]],
    "what they took part in stays theirs",
  );

  // The same reading, straight from the lessons.
  assert.equal(childGroupHistory(after, [lesson], [], "kid-b").length, 1);
});

test("an archived member is not silently dropped: roster and history keep them", () => {
  const archived = { ...B, archivedAt: day(6) };
  const past = group({
    studentIds: ["kid-a"],
    membership: [
      { studentId: "kid-a", from: T0 },
      { studentId: "kid-b", from: T0, to: day(5) },
    ],
  });
  const roster = groupRoster(past, [A, archived]);
  const b = roster.find((r) => r.studentId === "kid-b");
  assert.ok(b, "an archived child is still on the roster");
  assert.equal(b.archived, true);
  assert.equal(b.present, false);
  assert.equal(b.to, day(5));
  assert.equal(roster.find((r) => r.studentId === "kid-a").present, true);
});

// ---------------------------------------------------------------------------
// Privacy
// ---------------------------------------------------------------------------

test("only the group's own tutor reads it; another tutor sees nothing, an archived group stays readable", () => {
  const owner = { id: "tutor-a", role: "tutor" };
  const other = { id: "tutor-b", role: "tutor" };
  const admin = { id: "admin-1", role: "admin" };
  const mine = group();
  const theirs = group({ id: "grp-b", tutorId: "tutor-b", name: "Someone else's group", studentIds: ["kid-x", "kid-y"] });

  assert.equal(canReadGroup(owner, mine), true);
  assert.equal(canReadGroup(other, mine), false);
  assert.deepEqual(readableGroups(owner, [mine, theirs]), [mine]);
  assert.deepEqual(readableGroups(other, [mine, theirs]), [theirs]);
  assert.equal(readableGroups(admin, [mine, theirs]).length, 2, "the admin's wider door is unchanged");

  const input = { group: mine, plan: plan(), students: [A, B], lessons: [] };
  assert.ok(groupPlanViewFor(owner, input));
  assert.equal(groupPlanViewFor(other, input), null, "another tutor's group is not readable");

  // A child from another tutor never enters the view, even if a stale id names them.
  const foreign = child("kid-x", "elementary", { tutorId: "tutor-b" });
  const stale = group({ studentIds: ["kid-a", "kid-x"] });
  const view = groupPlanView({ group: stale, plan: plan(), students: [A, foreign], lessons: [] });
  assert.deepEqual(view.children.map((c) => c.studentId), ["kid-a"]);

  // Archived is not deleted: the owner still reads the roadmap and history.
  const archivedGroup = group({ archivedAt: day(6) });
  const kept = groupPlanViewFor(owner, { group: archivedGroup, plan: plan(), students: [A, B], lessons: [] });
  assert.ok(kept);
  assert.deepEqual(kept.roadmap.objectives.map((o) => o.id), ["o1", "o2"]);
  assert.deepEqual(readableGroups(owner, [archivedGroup]), [archivedGroup]);
});

// ---------------------------------------------------------------------------
// One plan per group (the existing F08 slot rule, reused)
// ---------------------------------------------------------------------------

test("a group has one open lesson plan: asking twice reuses it, another group gets its own", async () => {
  process.chdir(mkdtempSync(path.join(tmpdir(), "aloudli-group-plans-")));
  const store = await import("../src/lib/store.ts");
  const plans = await import("../src/lib/plans.ts");

  const input = { tutorId: "tutor-a", groupId: "grp-a", durationMinutes: 45 };
  const first = await store.createPlanIfSlotFree(input, plans.isOpenPlan);
  const second = await store.createPlanIfSlotFree(input, plans.isOpenPlan);
  assert.equal(first.created, true);
  assert.equal(second.created, false);
  assert.equal(second.plan.id, first.plan.id, "the same group plan, not a duplicate");

  const other = await store.createPlanIfSlotFree({ ...input, groupId: "grp-b" }, plans.isOpenPlan);
  assert.equal(other.created, true);
  assert.notEqual(other.plan.id, first.plan.id);

  const active = await plans.activePlan("tutor-a", { groupId: "grp-a" });
  assert.equal(active.id, first.plan.id);
  const all = await store.listPlans("tutor-a");
  assert.equal(all.filter((p) => p.groupId === "grp-a").length, 1);
});
