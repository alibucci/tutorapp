/**
 * F08-T02, the plan engine's core: the tutor's request is checked, a
 * drafted structure is checked without the model (links, loops, the
 * tutor's steps and their order, time), the prompt carries no names, and a
 * proposal is approved once - a second approve changes nothing. Fictional
 * data only; no model is called.
 *
 * The store writes under process.cwd()/data, so this runs in a temp folder.
 */
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

process.chdir(mkdtempSync(path.join(tmpdir(), "aloudli-plan-engine-")));

const engine = await import("../src/lib/planEngine.ts");
const store = await import("../src/lib/store.ts");
const plans = await import("../src/lib/plans.ts");

const NOW = "2026-12-07T10:00:00.000Z";

// A small, sound draft in the model's own shape.
const draft = (over = {}) => ({
  goals: [{ key: "g1", text: "Talk about everyday life", mandatory: false }],
  milestones: [
    { key: "m1", goal: "g1", text: "Food and likes", mandatory: false, after: [], step: 0 },
    { key: "m2", goal: "g1", text: "My day", mandatory: false, after: ["m1"], step: 0 },
  ],
  objectives: [
    { key: "o1", milestone: "m1", text: "Name foods", successCriteria: "names 8 foods without help", effort: "small", mandatory: false, after: [] },
    { key: "o2", milestone: "m1", text: "Say what they like", successCriteria: "answers 'What do you like?' in a full sentence", effort: "medium", mandatory: true, after: ["o1"] },
    { key: "o3", milestone: "m2", text: "Tell the time", successCriteria: "reads 4 clock times aloud", effort: "large", mandatory: false, after: [] },
  ],
  unknowns: [],
  ...over,
});

const AUTO = { path: "auto", lessonsPerWeek: 2 };
const check = (d, brief = AUTO) => engine.checkStructure(engine.fromDraft(d, brief, NOW, true), brief, NOW, d.unknowns);

test("the tutor's request: defaults, limits and plain-words errors", () => {
  assert.deepEqual(engine.cleanBrief({ path: "auto", goal: "  speak   about school " }, NOW), { path: "auto", goal: "speak about school", lessonsPerWeek: 2 });
  assert.match(engine.cleanBrief({ path: "tutor" }, NOW).error, /steps/);
  assert.match(engine.cleanBrief({ path: "tutor", steps: [" ", ""] }, NOW).error, /steps/);
  assert.deepEqual(engine.cleanBrief({ path: "tutor", steps: ["Animals", " Food "], lessonsPerWeek: 3 }, NOW).steps, ["Animals", "Food"]);
  // Steps only belong to a tutor-directed plan.
  assert.equal(engine.cleanBrief({ path: "auto", steps: ["x"] }, NOW).steps, undefined);
  assert.match(engine.cleanBrief({ path: "other" }, NOW).error, /how the plan is made/);
  assert.match(engine.cleanBrief({ path: "auto", lessonsPerWeek: 0 }, NOW).error, /1 to 7/);
  assert.match(engine.cleanBrief({ path: "auto", lessonsPerWeek: 2.5 }, NOW).error, /whole number/);
  assert.match(engine.cleanBrief({ path: "auto", until: "2026-12-01" }, NOW).error, /after today/);
  assert.match(engine.cleanBrief({ path: "auto", until: "2026-13-45" }, NOW).error, /not a date/);
  assert.match(engine.cleanBrief({ path: "auto", until: "2030-01-01" }, NOW).error, /within 2 years/);
  assert.match(engine.cleanBrief({ path: "auto", weeksOff: 2 }, NOW).error, /end date/);
  // Three days ahead: not a whole week, so no lesson fits.
  assert.match(engine.cleanBrief({ path: "auto", until: "2026-12-10" }, NOW).error, /No lessons fit/);
  assert.deepEqual(engine.cleanBrief({ path: "auto", until: "2027-03-01", weeksOff: 2, lessonsPerWeek: 2 }, NOW), {
    path: "auto",
    lessonsPerWeek: 2,
    until: "2027-03-01",
    weeksOff: 2,
  });
  assert.match(engine.cleanBrief({ path: "auto", goal: "x".repeat(301) }, NOW).error, /300/);
});

test("time: lessons that fit before the end date, and lessons the objectives need", () => {
  // 7 Dec to 1 Mar: 12 whole weeks, 2 off, 2 a week.
  assert.equal(engine.lessonsThatFit({ lessonsPerWeek: 2, until: "2027-03-01", weeksOff: 2 }, NOW), 20);
  assert.equal(engine.lessonsThatFit({ lessonsPerWeek: 2 }, NOW), undefined);
  assert.equal(engine.lessonsNeeded([{ estimatedEffort: "small" }, { estimatedEffort: "large" }, { estimatedEffort: "medium", retiredAt: NOW }]), 4);
});

test("a sound draft has no problems, and its estimate adds up", () => {
  const c = check(draft());
  assert.deepEqual(c.problems, []);
  assert.deepEqual(c.warnings, []);
  assert.deepEqual(c.estimate, { lessons: 6 });
});

test("broken links, a loop and an objective with no check are problems, named by the model's keys", () => {
  const broken = draft({
    milestones: [
      { key: "m1", goal: "g9", text: "Food and likes", mandatory: false, after: ["m2"], step: 0 },
      { key: "m2", goal: "g1", text: "My day", mandatory: false, after: ["m1"], step: 0 },
    ],
    objectives: [
      { key: "o1", milestone: "m1", text: "Name foods", successCriteria: "names 8 foods", effort: "small", mandatory: false, after: ["o7"] },
      { key: "o2", milestone: "m5", text: "Say what they like", successCriteria: "says it", effort: "small", mandatory: false, after: [] },
      { key: "o3", milestone: "m2", text: "Tell the time", successCriteria: "reads times", effort: "small", mandatory: false, after: [] },
    ],
  });
  const text = check(broken).problems.join("\n");
  assert.match(text, /"Food and likes" \(m1\) belongs to g9, which is not a goal/);
  assert.match(text, /\(o2\) belongs to m5, which is not a milestone/);
  assert.match(text, /\(o1\) waits for o7, which is not one of the objectives/);
  assert.match(text, /milestones .*\(m1\).*\(m2\).* wait for each other in a loop/);
  // Mapped to fresh ids, the same draft still links up the same way.
  const s = engine.fromDraft(draft(), AUTO, NOW);
  assert.ok(s.objectives.every((o) => s.milestones.some((m) => m.id === o.milestoneId)));
  assert.ok(s.goals.every((g) => /^[0-9a-f-]{36}$/.test(g.id)));
});

test("an empty goal or milestone, and a key used twice, are problems", () => {
  const empty = draft({
    goals: [
      { key: "g1", text: "Talk about everyday life", mandatory: false },
      { key: "g2", text: "Read short stories", mandatory: false },
    ],
    milestones: [...draft().milestones, { key: "m3", goal: "g1", text: "Weather", mandatory: false, after: [], step: 0 }],
  });
  const text = check(empty).problems.join("\n");
  assert.match(text, /Goal "Read short stories" \(g2\) has no milestones/);
  assert.match(text, /Milestone "Weather" \(m3\) has no objectives/);
  const twice = draft({ goals: [{ key: "m1", text: "Talk about everyday life", mandatory: false }], milestones: draft().milestones.map((m) => ({ ...m, goal: "m1" })) });
  assert.match(check(twice).problems.join("\n"), /used twice: m1/);
});

test("a tutor-directed plan keeps every step, in order, and makes them required", () => {
  const brief = { path: "tutor", steps: ["Food", "My day"], lessonsPerWeek: 2 };
  const stepped = draft({
    milestones: [
      { key: "m1", goal: "g1", text: "Food and likes", mandatory: false, after: [], step: 1 },
      { key: "m2", goal: "g1", text: "My day", mandatory: false, after: [], step: 2 },
    ],
  });
  assert.deepEqual(check(stepped, brief).problems, []);
  const s = engine.fromDraft(stepped, brief, NOW);
  assert.deepEqual(s.milestones.map((m) => [m.step, m.mandatory]), [[1, true], [2, true]]);

  const missing = draft({ milestones: stepped.milestones.map((m) => ({ ...m, step: 1 })) });
  assert.match(check(missing, brief).problems.join("\n"), /Step 2 \("My day"\) has no milestone/);
  const reversed = draft({ milestones: [{ ...stepped.milestones[0], step: 2 }, { ...stepped.milestones[1], step: 1 }] });
  assert.match(check(reversed, brief).problems.join("\n"), /do not follow the order of the steps/);
  const beyond = draft({ milestones: [stepped.milestones[0], { ...stepped.milestones[1], step: 3 }] });
  assert.match(check(beyond, brief).problems.join("\n"), /names step 3, but there are 2 steps/);
  // An automatic plan has no steps: a step the model gave anyway is dropped.
  assert.ok(engine.fromDraft(stepped, AUTO, NOW).milestones.every((m) => m.step === undefined && !m.mandatory));
});

test("what a required objective waits for is required too", () => {
  const s = engine.fromDraft(draft(), AUTO, NOW, true);
  // o2 is required and waits for o1.
  assert.deepEqual(s.objectives.map((o) => [o.id, o.mandatory]), [["o1", true], ["o2", true], ["o3", false]]);
});

test("not fitting the time and not knowing something are warnings, never problems", () => {
  const brief = { path: "auto", lessonsPerWeek: 1, until: "2027-01-04" }; // 4 weeks: 4 lessons
  const c = check(draft({ unknowns: ["the learner's level"] }), brief);
  assert.deepEqual(c.problems, []);
  assert.deepEqual(c.estimate, { lessons: 6, fit: 4 });
  assert.match(c.warnings[0], /about 6 lessons, and about 4 fit before 2027-01-04/);
  assert.equal(c.warnings[1], "Not known: the learner's level");
  // Required objectives alone (o1 + o2 = 3) fit in 4; in 2 they don't.
  const tight = check(draft(), { path: "auto", lessonsPerWeek: 1, until: "2026-12-21" });
  assert.match(tight.warnings[0], /Even the required objectives need about 3 lessons, and about 2 fit/);
});

test("the prompt carries no child's name and says which way in", () => {
  const input = {
    id: "p1",
    brief: { path: "tutor", goal: "Help Robin Test talk about food", steps: ["Robin's favourite foods", "Shopping"], lessonsPerWeek: 2 },
    learners: [{ age: 8, level: "a1", interests: "cats", shortTasks: false }],
    names: ["Robin Test"],
    minutes: 45,
    had: ["Colours"],
    groupObjectives: "Robin and friends: speak more",
    now: NOW,
  };
  const p = engine.draftPrompt(input);
  assert.ok(!/Robin/.test(p.user) && !/Robin/.test(p.system), "no name in the prompt");
  assert.match(p.user, /the learner's favourite foods/);
  assert.match(p.user, /1\. the learner's favourite foods\n2\. Shopping/);
  assert.match(p.system, /The tutor gave their own steps/);
  assert.match(p.user, /ongoing: set out about the next 12 weeks, objectives adding up to about 24 lessons/);
  assert.match(p.user, /Already had:\n- Colours/);
  const auto = engine.draftPrompt({ ...input, brief: { path: "auto", lessonsPerWeek: 2, until: "2027-03-01" } });
  assert.match(auto.system, /Every milestone's "step" is 0/);
  assert.match(auto.user, /ends on 2027-03-01: about 24 lessons fit/);
});

const proposal = (id, rows = engine.fromDraft(draft(), AUTO, NOW)) => ({
  id,
  brief: AUTO,
  createdAt: NOW,
  ...rows,
  warnings: [],
  estimate: { lessons: 6 },
});

test("approving: the old structure is retired, not deleted; a second approve is a no-op; a stale id is refused", () => {
  const old = engine.fromDraft(draft(), AUTO, NOW);
  const plan = { ...old, proposal: proposal("pr-2") };
  const r = engine.approvedPlan(plan, "pr-2", "2026-12-08T00:00:00.000Z");
  assert.ok("patch" in r);
  assert.equal(r.patch.goals.length, 2);
  assert.equal(r.patch.goals.filter((g) => g.retiredAt).length, 1);
  assert.equal(r.patch.objectives.filter((o) => !o.retiredAt).length, 3);
  assert.equal(r.patch.lifecycle, "active");
  assert.equal(r.patch.appliedProposalId, "pr-2");
  assert.equal(r.patch.proposal, undefined);
  assert.deepEqual(engine.approvedPlan({ appliedProposalId: "pr-2" }, "pr-2", NOW), { already: true });
  assert.match(engine.approvedPlan({ proposal: proposal("pr-3") }, "pr-2", NOW).error, /no longer the current one/);
  // A paused plan stays paused.
  assert.equal(engine.approvedPlan({ lifecycle: "paused", proposal: proposal("pr-4") }, "pr-4", NOW).patch.lifecycle, undefined);
  assert.deepEqual(engine.discardedPlan({ proposal: proposal("pr-5") }, "pr-5"), { patch: { proposal: undefined } });
  assert.match(engine.discardedPlan({}, "pr-5").error, /no longer/);
});

test("in the store: approve twice writes the structure once; discard leaves the plan as it was", async () => {
  const plan = await store.createPlan({ tutorId: "tutor-e", studentId: "student-e", durationMinutes: 45 });
  await store.updatePlan(plan.id, { proposal: proposal("pr-a") });
  const first = await plans.approveProposal(plan.id, "pr-a");
  assert.equal(first.error, undefined);
  assert.equal(first.plan.objectives.length, 3);
  assert.equal(first.plan.lifecycle, "active");
  assert.equal(first.plan.proposal, undefined);
  const again = await plans.approveProposal(plan.id, "pr-a");
  assert.equal(again.already, true);
  assert.equal(again.plan.objectives.length, 3);

  await store.updatePlan(plan.id, { proposal: proposal("pr-b") });
  const gone = await plans.discardProposal(plan.id, "pr-b");
  assert.equal(gone.plan.proposal, undefined);
  assert.equal(gone.plan.objectives.length, 3);
  assert.match((await plans.discardProposal(plan.id, "pr-b")).error, /no longer/);
});

test("a draft already being made is not started twice", async () => {
  const plan = await store.createPlan({ tutorId: "tutor-d", studentId: "student-d", durationMinutes: 45 });
  const marked = await store.updatePlan(plan.id, { drafting: { since: new Date().toISOString(), id: "d-1" } });
  assert.equal(plans.isDrafting(marked), true);
  const r = await plans.startDraft(marked, AUTO);
  assert.equal(r.started, false);
  assert.equal(r.plan.drafting.id, "d-1");
  // A marker left by a restarted server goes stale.
  assert.equal(plans.isDrafting({ drafting: { since: "2026-01-01T00:00:00.000Z", id: "x" } }), false);
});

test("restoring a plan that was completed meanwhile is refused inside the lock (H113)", async () => {
  const plan = await store.createPlan({ tutorId: "tutor-r", studentId: "student-r", durationMinutes: 45 });
  await store.updatePlan(plan.id, { archivedAt: NOW, lifecycle: "completed" });
  const r = await store.restorePlanIfSlotFree(plan.id, plans.isOpenPlan);
  assert.deepEqual(r, { plan: null, closed: true });
  assert.equal((await store.getPlan(plan.id)).archivedAt, NOW);
});

// The screen sends the whole structure back, as the tutor left it.
const asSent = (p) => ({
  goals: p.goals.map(({ id, text, mandatory }) => ({ id, text, mandatory })),
  milestones: p.milestones.map(({ id, goalId, text, mandatory }) => ({ id, goalId, text, mandatory })),
  objectives: p.objectives.map(({ id, milestoneId, text, successCriteria, estimatedEffort, mandatory }) => ({
    id, milestoneId, text, successCriteria, estimatedEffort, mandatory,
  })),
});

test("changing a draft: words, size and new rows are kept; hidden fields stay as drafted; the estimate is worked out again", () => {
  const p = { ...proposal("pr-e"), warnings: ["Not known: the learner's level"] };
  const sent = asSent(p);
  sent.objectives[0].text = "  Name   twelve foods ";
  sent.objectives[2].estimatedEffort = "small";
  sent.objectives.push({ id: "new-1", milestoneId: p.milestones[1].id, text: "Say what time they wake up", successCriteria: "says it in a full sentence", estimatedEffort: "small", mandatory: false });
  const r = engine.editedProposal(p, sent, "2026-12-08T00:00:00.000Z");
  assert.ok("proposal" in r, JSON.stringify(r));
  const out = r.proposal;
  assert.equal(out.id, "pr-e");
  assert.equal(out.objectives[0].text, "Name twelve foods");
  assert.equal(out.objectives[0].createdAt, NOW);
  // o2 still waits for o1, as drafted.
  assert.deepEqual(out.objectives[1].prerequisiteIds, [p.objectives[0].id]);
  const added = out.objectives[3];
  assert.match(added.id, /^[0-9a-f-]{36}$/);
  assert.equal(added.createdAt, "2026-12-08T00:00:00.000Z");
  // 1 + 2 + 1 + 1
  assert.equal(out.estimate.lessons, 5);
  assert.deepEqual(out.warnings, ["Not known: the learner's level"]);
});

test("changing a draft: a removed row's links go with it; what a required row waits for stays required", () => {
  const p = proposal("pr-f");
  const sent = asSent(p);
  // o1 out; o2 (required) waited for it.
  sent.objectives = sent.objectives.slice(1);
  const r = engine.editedProposal(p, sent, NOW);
  assert.ok("proposal" in r);
  assert.equal(r.proposal.objectives[0].prerequisiteIds, undefined);
  // o1 marked optional: o2 is required and waits for it, so it is lifted back.
  const again = asSent(p);
  again.objectives[0].mandatory = false;
  const r2 = engine.editedProposal(p, again, NOW);
  assert.equal(r2.proposal.objectives[0].mandatory, true);
});

test("changing a draft: a change that breaks it is refused with reasons in plain words; unknown ids are refused", () => {
  const p = proposal("pr-g");
  const empty = asSent(p);
  empty.objectives = empty.objectives.filter((o) => o.milestoneId !== p.milestones[1].id);
  const r = engine.editedProposal(p, empty, NOW);
  assert.match(r.error, /Nothing was saved/);
  assert.ok(r.problems.some((x) => /has no objectives/.test(x)));
  assert.ok(r.problems.every((x) => !/[0-9a-f]{8}-[0-9a-f]{4}/.test(x)), r.problems.join("\n"));

  const noCheck = asSent(p);
  noCheck.objectives[0].successCriteria = " ";
  assert.match(engine.editedProposal(p, noCheck, NOW).error, /needs a few words/);

  const stranger = asSent(p);
  stranger.objectives[0].id = "someone-elses-id";
  assert.match(engine.editedProposal(p, stranger, NOW).error, /has changed/);

  const twice = asSent(p);
  twice.objectives.push({ ...twice.objectives[0] });
  assert.match(engine.editedProposal(p, twice, NOW).error, /sent twice/);

  const size = asSent(p);
  size.objectives[0].estimatedEffort = "huge";
  assert.match(engine.editedProposal(p, size, NOW).error, /how big/);
});

test("changing a tutor-directed draft: a step's milestone stays required and can't be dropped", () => {
  const brief = { path: "tutor", steps: ["Food", "My day"], lessonsPerWeek: 2 };
  const stepped = draft({
    milestones: [
      { key: "m1", goal: "g1", text: "Food and likes", mandatory: false, after: [], step: 1 },
      { key: "m2", goal: "g1", text: "My day", mandatory: false, after: ["m1"], step: 2 },
    ],
  });
  const p = { ...proposal("pr-h", engine.fromDraft(stepped, brief, NOW)), brief };
  const sent = asSent(p);
  sent.milestones[0].mandatory = false;
  const r = engine.editedProposal(p, sent, NOW);
  assert.equal(r.proposal.milestones[0].mandatory, true);
  assert.equal(r.proposal.milestones[0].step, 1);

  const dropped = asSent(p);
  dropped.milestones = dropped.milestones.slice(1);
  dropped.objectives = dropped.objectives.filter((o) => o.milestoneId === p.milestones[1].id);
  const r2 = engine.editedProposal(p, dropped, NOW);
  assert.ok(r2.problems.some((x) => /Step 1 \("Food"\) has no milestone/.test(x)));
});

test("in the store: an edit lands only on the draft the tutor was looking at", async () => {
  const plan = await store.createPlan({ tutorId: "tutor-x", studentId: "student-x", durationMinutes: 45 });
  const p = proposal("pr-x");
  await store.updatePlan(plan.id, { proposal: p });
  const sent = asSent(p);
  sent.goals[0].text = "Talk about home and school";
  const r = await plans.editProposal(plan.id, "pr-x", sent);
  assert.equal(r.error, undefined);
  assert.equal(r.plan.proposal.goals[0].text, "Talk about home and school");
  assert.equal(r.plan.objectives, undefined);
  const stale = await plans.editProposal(plan.id, "pr-old", sent);
  assert.match(stale.error, /no longer the current one/);
  const broken = asSent(p);
  broken.objectives = [];
  const refused = await plans.editProposal(plan.id, "pr-x", broken);
  assert.ok(refused.problems.length > 0);
  assert.equal(refused.plan.proposal.objectives.length, 3);
});
