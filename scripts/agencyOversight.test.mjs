/**
 * F17-T03 agency oversight, aggregate only (fictional records only).
 *
 * The store writes under process.cwd()/data, so the whole test runs in a temp
 * folder created and entered BEFORE the app modules are imported - store.ts
 * reads its data directory once, at import time.
 *
 * What is covered: the agency totals and per-tutor rows reconcile to the
 * records that were made; the F17-T02 door lets an agency admin read only
 * their own agency and refuses another tenant, a member and an outsider; the
 * payload carries no child name, no student id and no private note; metrics the
 * records cannot answer are explicit "not available" values, and a finished
 * lesson is not turned into a met objective; a large roster pages, searches
 * tutors only and filters by freshness; the feature flag hides everything; no
 * ranking field is produced.
 *
 * Run with: node --import ./scripts/ts-resolve.mjs --test scripts/agencyOversight.test.mjs
 */
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, test } from "node:test";

const ROOT = mkdtempSync(path.join(tmpdir(), "aloudli-oversight-"));
process.chdir(ROOT);

const store = await import("../src/lib/store.ts");
const {
  agencyTenantsEnabled,
  attachTutorToAgency,
  createAgencyAs,
} = await import("../src/lib/agency.ts");
const { agencyOverview } = await import("../src/lib/agencyOversight.ts");
const { pageTutorRows } = await import("../src/lib/agencyOversightView.ts");

const DAY = 86_400_000;
const SUPER = { role: "admin", id: "superadmin", name: "Administrator" };
const asTutor = (tutor) => ({ role: "tutor", id: tutor.id, name: tutor.name });

let seq = 0;
/** Fictional tutors only: a made-up email and a placeholder hash (no login here). */
async function makeTutor(name = "Tutor") {
  seq += 1;
  return store.createTutor({
    email: `oversight${seq}@example.test`,
    name: `${name} ${seq}`,
    passwordHash: "test-hash",
  });
}

async function makeAgency(name) {
  const result = await createAgencyAs(SUPER, name);
  assert.ok("agency" in result, `agency ${name} was created`);
  return result.agency;
}

async function addTutor(agencyId, name, role = "member") {
  const tutor = await makeTutor(name);
  const attached = await attachTutorToAgency(SUPER, agencyId, tutor.id, role);
  assert.ok("tutor" in attached, `${name} was attached`);
  return tutor;
}

const makeStudent = (tutorId, name) => store.createStudent(name, tutorId);

const makeGroup = (tutorId, name, studentIds) => store.createGroup({ tutorId, name, studentIds });

function makeLesson(studentId, title, extra = {}) {
  return store.createLesson({
    title,
    mode: "online",
    studentId,
    capture: "tutor",
    language: "en-US",
    ...extra,
  });
}

/** A homework the child finished: sent, one game, one result. */
function completedHomework(now) {
  const at = new Date(now).toISOString();
  return {
    focus: "Past tense",
    sentAt: at,
    exercises: [
      {
        kind: "choose",
        title: "Past tense",
        topic: "Past tense",
        rounds: [{ sentence: "I ___ home.", options: ["went", "go"], answer: 0, why: "Yesterday." }],
      },
    ],
    results: [{ kind: "choose", index: 0, topic: "Past tense", right: 1, total: 1, finishedAt: at }],
  };
}

/** A homework the child has been given but has not finished. */
function sentHomework(now) {
  return {
    focus: "Past tense",
    sentAt: new Date(now).toISOString(),
    exercises: [
      {
        kind: "choose",
        title: "Past tense",
        topic: "Past tense",
        rounds: [{ sentence: "I ___ home.", options: ["went", "go"], answer: 0, why: "Yesterday." }],
      },
    ],
  };
}

function objective(id, text = `Can ${id}`) {
  return {
    id,
    milestoneId: "m1",
    text,
    mandatory: false,
    createdAt: new Date().toISOString(),
  };
}

function planCard(id, objectiveIds = [], status = "planned", lessonId, plannedDate) {
  return {
    id,
    topic: id,
    words: [],
    goal: "",
    source: "tutor",
    status,
    ...(objectiveIds.length ? { objectiveIds } : {}),
    ...(lessonId ? { lessonId } : {}),
    ...(plannedDate ? { plannedDate } : {}),
  };
}

async function makePlan({ tutorId, studentId, lifecycle, archivedAt, objectives: planObjectives, cards }) {
  const plan = await store.createPlan({
    tutorId,
    studentId,
    durationMinutes: 45,
    ...(lifecycle ? { lifecycle } : {}),
    ...(archivedAt ? { archivedAt } : {}),
  });
  if (!planObjectives && !cards) return plan;
  return store.updatePlan(plan.id, {
    ...(planObjectives ? { objectives: planObjectives } : {}),
    ...(cards ? { cards } : {}),
  });
}

/** "YYYY-MM-DD" a few days from the reference instant, in UTC. */
const day = (now, offset) => new Date(now + offset * DAY).toISOString().slice(0, 10);

afterEach(() => {
  delete process.env.AGENCY_TENANTS;
});

test("totals and per-tutor rows reconcile to the fictional records", async () => {
  process.env.AGENCY_TENANTS = "1";
  const NOW = Date.now();
  const agency = await makeAgency("Reconcile Academy");
  const admin = await addTutor(agency.id, "Ada Admin", "admin");
  const member = await addTutor(agency.id, "Mia Member", "member");

  const a1 = await makeStudent(admin.id, "Alpha One");
  const a2 = await makeStudent(admin.id, "Alpha Two");
  const a3 = await makeStudent(admin.id, "Alpha Three");
  const archived = await makeStudent(admin.id, "Archived Learner");
  await store.updateStudent(archived.id, { archivedAt: new Date(NOW - DAY).toISOString() });
  const b1 = await makeStudent(member.id, "Beta One");

  await makeGroup(admin.id, "Group A", [a1.id, a2.id]);
  await makeGroup(admin.id, "Group B", [a2.id, a3.id]);
  const oldGroup = await makeGroup(member.id, "Group C", [b1.id]);
  await store.updateGroup(oldGroup.id, { archivedAt: new Date(NOW - DAY).toISOString() });

  const planLesson = await makeLesson(a1.id, "Plan lesson");
  await store.updateLesson(planLesson.id, {
    planCheck: { done: ["Can do it"], partial: [], missed: [], unclear: [], at: new Date(NOW).toISOString() },
  });
  const finished = await makeLesson(a1.id, "Finished homework");
  await store.updateLesson(finished.id, { homework: completedHomework(NOW) });
  const waiting = await makeLesson(a2.id, "Sent homework");
  await store.updateLesson(waiting.id, { homework: sentHomework(NOW) });
  await makeLesson(a1.id, "Group lesson", { kind: "group", groupStudentIds: [a1.id, a2.id] });

  await makePlan({
    tutorId: admin.id,
    studentId: a1.id,
    lifecycle: "active",
    objectives: [objective("o1", "Can do it"), objective("o2", "Can also")],
    cards: [
      planCard("c1", ["o1"], "done", planLesson.id),
      planCard("c2", [], "planned", undefined, day(NOW, 2)),
      planCard("c3", [], "planned", undefined, day(NOW, 10)),
      planCard("c4", [], "planned"),
    ],
  });
  await makePlan({
    tutorId: admin.id,
    studentId: a1.id,
    archivedAt: new Date(NOW - DAY).toISOString(),
    cards: [planCard("c5", [], "planned", undefined, day(NOW, 1))],
  });
  await makePlan({
    tutorId: member.id,
    studentId: b1.id,
    cards: [planCard("c6", [], "planned", undefined, day(NOW, 5))],
  });

  const result = await agencyOverview(SUPER, agency.id, NOW);
  assert.ok("overview" in result);
  const overview = result.overview;
  const totals = overview.totals;

  assert.equal(overview.agency.name, "Reconcile Academy");
  assert.equal(totals.tutors, 2);
  assert.equal(totals.activeLearners, 4);
  assert.equal(totals.archivedLearners, 1);
  assert.equal(totals.groups, 2);
  assert.equal(totals.archivedGroups, 1);
  assert.equal(totals.upcomingLessons.value, 2, "only active plans, dated in the next seven days");
  assert.equal(totals.upcomingLessons.undatedPlanned, 1);
  assert.equal(totals.upcomingLessons.available, true);
  assert.equal(totals.assignments.handedIn, 1);
  assert.equal(totals.plans.active, 2);
  assert.equal(totals.plans.objectivesMet, 1);
  assert.equal(totals.plans.objectivesTotal, 2);
  assert.equal(totals.lessonRecords.individual, 3);
  assert.equal(totals.lessonRecords.group, 1);
  assert.ok(totals.lastActivityAt);

  assert.equal(overview.tutors.length, 2);
  assert.deepEqual(
    overview.tutors.map((row) => row.tutorName).sort(),
    [admin.name, member.name].sort(),
    "one row per tutor, no other agency's tutor",
  );
  assert.ok(overview.tutors.every((row) => row.status === "recent"), "the records were just written");

  const adminRow = overview.tutors.find((row) => row.tutorId === admin.id);
  const memberRow = overview.tutors.find((row) => row.tutorId === member.id);
  assert.equal(adminRow.activeLearners, 3);
  assert.equal(adminRow.archivedLearners, 1);
  assert.equal(adminRow.groups, 2);
  assert.equal(adminRow.archivedGroups, 0);
  assert.equal(adminRow.upcomingLessons.value, 1);
  assert.equal(adminRow.upcomingLessons.undatedPlanned, 1);
  assert.equal(adminRow.assignments.handedIn, 1);
  assert.equal(adminRow.plans.active, 1);
  assert.equal(adminRow.plans.objectivesMet, 1);
  assert.equal(adminRow.plans.objectivesTotal, 2);
  assert.equal(adminRow.lessonRecords.individual, 3);
  assert.equal(adminRow.lessonRecords.group, 1);

  assert.equal(memberRow.activeLearners, 1);
  assert.equal(memberRow.groups, 0);
  assert.equal(memberRow.archivedGroups, 1);
  assert.equal(memberRow.upcomingLessons.value, 1);
  assert.equal(memberRow.assignments.handedIn, 0);
  assert.equal(memberRow.lessonRecords.individual, 0);
  assert.equal(memberRow.lessonRecords.group, 0);

  const sum = (pick) => overview.tutors.reduce((n, row) => n + pick(row), 0);
  assert.equal(sum((row) => row.activeLearners), totals.activeLearners);
  assert.equal(sum((row) => row.archivedLearners), totals.archivedLearners);
  assert.equal(sum((row) => row.groups), totals.groups);
  assert.equal(sum((row) => row.archivedGroups), totals.archivedGroups);
  assert.equal(sum((row) => row.upcomingLessons.value ?? 0), totals.upcomingLessons.value);
  assert.equal(sum((row) => row.upcomingLessons.undatedPlanned), totals.upcomingLessons.undatedPlanned);
  assert.equal(sum((row) => row.assignments.handedIn), totals.assignments.handedIn);
  assert.equal(sum((row) => row.plans.active), totals.plans.active);
  assert.equal(sum((row) => row.plans.objectivesMet), totals.plans.objectivesMet);
  assert.equal(sum((row) => row.plans.objectivesTotal), totals.plans.objectivesTotal);
  assert.equal(sum((row) => row.lessonRecords.individual), totals.lessonRecords.individual);
  assert.equal(sum((row) => row.lessonRecords.group), totals.lessonRecords.group);
});

test("an agency admin sees only their agency; another tenant, a member and an outsider do not", async () => {
  process.env.AGENCY_TENANTS = "1";
  const NOW = Date.now();
  const a = await makeAgency("Northside Oversight");
  const b = await makeAgency("Southside Oversight");
  const adminA = await addTutor(a.id, "Ada North", "admin");
  const memberA = await addTutor(a.id, "Mia North", "member");
  const adminB = await addTutor(b.id, "Bob South", "admin");
  const memberB = await addTutor(b.id, "Mia South", "member");
  const outsider = await makeTutor("No Agency");
  const childA = await makeStudent(adminA.id, "North Child");
  await makeStudent(adminB.id, "South Child");
  await makeLesson(childA.id, "North lesson");

  const own = await agencyOverview(asTutor(adminA), a.id, NOW);
  assert.ok("overview" in own);
  assert.equal(own.overview.agency.id, a.id);
  assert.equal(own.overview.tutors.some((row) => row.tutorId === adminB.id), false, "never another tenant's tutor");

  const crossAdmin = await agencyOverview(asTutor(adminB), a.id, NOW);
  assert.equal(crossAdmin.status, 404, "another tenant is never confirmed");
  assert.equal("overview" in crossAdmin, false);
  assert.equal(JSON.stringify(crossAdmin).includes("Northside Oversight"), false);

  const crossAgain = await agencyOverview(asTutor(adminA), b.id, NOW);
  assert.equal(crossAgain.status, 404);
  assert.equal("overview" in crossAgain, false);

  const crossTutor = await agencyOverview(asTutor(memberB), a.id, NOW);
  assert.equal(crossTutor.status, 403, "another tenant's member is refused, with no data");
  assert.equal("overview" in crossTutor, false);

  const member = await agencyOverview(asTutor(memberA), a.id, NOW);
  assert.equal(member.status, 403, "a member gets no overview");
  assert.equal("overview" in member, false);
  assert.equal(JSON.stringify(member).includes("North Child"), false);

  const nobody = await agencyOverview(asTutor(outsider), a.id, NOW);
  assert.equal(nobody.status, 403);
  assert.equal("overview" in nobody, false);

  const superadmin = await agencyOverview(SUPER, b.id, NOW);
  assert.ok("overview" in superadmin, "the superadmin sees any agency");
  assert.equal(superadmin.overview.agency.id, b.id);
});

test("the payload carries no child name, student id or private note", async () => {
  process.env.AGENCY_TENANTS = "1";
  const NOW = Date.now();
  const agency = await makeAgency("Privacy Academy");
  const admin = await addTutor(agency.id, "Prue Admin", "admin");
  const child = await makeStudent(admin.id, "Zed Secretpupil");
  const lesson = await makeLesson(child.id, "Private lesson");
  await store.updateLesson(lesson.id, {
    privateNote: "SECRET-PRIVATE-NOTE",
    homework: completedHomework(NOW),
  });

  const result = await agencyOverview(asTutor(admin), agency.id, NOW);
  assert.ok("overview" in result);
  const json = JSON.stringify(result.overview);

  assert.equal(json.includes("Zed"), false, "no child first name");
  assert.equal(json.includes("Secretpupil"), false, "no child family name");
  assert.equal(json.includes("SECRET-PRIVATE-NOTE"), false, "no private note text");
  assert.equal(json.includes(child.id), false, "not even the child's id");
  assert.equal("students" in result.overview, false);
  assert.equal(result.overview.tutors.every((row) => !("children" in row) && !("studentNames" in row)), true);
});

test("missing metrics are explicit and a finished lesson is never read as mastery", async () => {
  process.env.AGENCY_TENANTS = "1";
  const NOW = Date.now();
  const agency = await makeAgency("Honest Gaps");
  const admin = await addTutor(agency.id, "Hana Admin", "admin");
  const child = await makeStudent(admin.id, "Hana Learner");
  const lesson = await makeLesson(child.id, "Finished but unchecked");
  await store.updateLesson(lesson.id, { homework: completedHomework(NOW) });

  // The card says done and points at a lesson, but that lesson has no plan
  // check. objectiveProgress calls that "nothing recorded", not "met".
  await makePlan({
    tutorId: admin.id,
    studentId: child.id,
    lifecycle: "active",
    objectives: [objective("o1")],
    cards: [planCard("c1", ["o1"], "done", lesson.id)],
  });

  const result = await agencyOverview(asTutor(admin), agency.id, NOW);
  assert.ok("overview" in result);
  const { overview } = result;

  assert.equal(overview.totals.assignments.handedIn, 1, "the homework record supports handed-in");
  assert.equal(overview.totals.plans.objectivesMet, 0, "a finished lesson alone is not mastery");
  assert.equal(overview.totals.plans.objectivesTotal, 1);

  for (const metric of [
    overview.totals.assignments.due,
    overview.totals.assignments.overdue,
    overview.totals.assignments.reviewed,
  ]) {
    assert.equal(metric.value, null, "the count is absent, not zero");
    assert.equal(metric.available, false);
    assert.match(metric.note, /^not available/, "the payload says why in words");
  }
  assert.deepEqual(
    overview.unavailable.map((metric) => metric.key).sort(),
    ["assignments.due", "assignments.overdue", "assignments.reviewed"],
  );

  const json = JSON.stringify(overview).toLowerCase();
  for (const forbidden of ["rank", "atrisk", "mastery", "percent"]) {
    assert.equal(json.includes(forbidden), false, `no ${forbidden} is produced`);
  }
  for (const row of overview.tutors) {
    assert.equal("rank" in row, false);
    assert.equal("score" in row, false);
    assert.equal("atRisk" in row, false);
  }
});

test("a large roster pages, searches tutors only and filters by freshness", async () => {
  process.env.AGENCY_TENANTS = "1";
  const NOW = Date.now();
  const old = NOW - 30 * DAY;
  const agency = await makeAgency("Large Roster");
  const admin = await addTutor(agency.id, "Bulk Admin", "admin");
  const adminChild = await makeStudent(admin.id, "Admin Learner");
  await makeLesson(adminChild.id, "Admin lesson");

  const empty = await addTutor(agency.id, "Empty Member", "member");

  const quiet = await addTutor(agency.id, "Quiet Member", "member");
  const quietChild = await makeStudent(quiet.id, "Quiet Learner");
  await store.updateStudent(quietChild.id, { createdAt: new Date(old).toISOString() });
  const quietLesson = await makeLesson(quietChild.id, "Old lesson");
  await store.updateLesson(quietLesson.id, {
    createdAt: new Date(old).toISOString(),
    endedAt: new Date(old + 3_600_000).toISOString(),
  });

  const bulk = [];
  for (let i = 0; i < 22; i++) {
    const tutor = await addTutor(agency.id, `Bulk-${i}`, "member");
    const child = await makeStudent(tutor.id, `Bulk Learner ${i}`);
    await makeLesson(child.id, `Bulk lesson ${i}`);
    bulk.push(tutor);
  }

  const result = await agencyOverview(asTutor(admin), agency.id, NOW);
  assert.ok("overview" in result);
  const rows = result.overview.tutors;
  assert.equal(rows.length, 25);

  const first = pageTutorRows(rows, { pageSize: 10, page: 1 });
  assert.equal(first.total, 25);
  assert.equal(first.rows.length, 10);
  assert.equal(first.pages, 3);
  const last = pageTutorRows(rows, { pageSize: 10, page: 3 });
  assert.equal(last.page, 3);
  assert.equal(last.rows.length, 5);
  assert.equal(pageTutorRows(rows, { pageSize: 10, page: 99 }).page, 3, "a stale page is clamped");

  assert.equal(pageTutorRows(rows, { query: "Bulk-7" }).total, 1, "search finds a tutor");
  assert.equal(pageTutorRows(rows, { query: "bulk-7" }).total, 1, "search folds case");
  assert.equal(
    pageTutorRows(rows, { query: "Bulk Learner 7" }).total,
    0,
    "a child's name is not searchable and not in the roster",
  );

  const noRecords = pageTutorRows(rows, { status: "no_records" });
  assert.equal(noRecords.total, 1);
  assert.equal(noRecords.rows[0].tutorId, empty.id);

  const quietRows = pageTutorRows(rows, { status: "quiet" });
  assert.equal(quietRows.total, 1);
  assert.equal(quietRows.rows[0].tutorId, quiet.id);
  assert.equal(quietRows.rows[0].status, "quiet");

  assert.equal(pageTutorRows(rows, { status: "recent" }).total, 23);
  assert.equal(rows.some((row) => row.tutorId === bulk[0].id), true);
});

test("with the flag off the overview does not exist, even for the superadmin", async () => {
  process.env.AGENCY_TENANTS = "1";
  const NOW = Date.now();
  const agency = await makeAgency("Hidden Academy");
  const admin = await addTutor(agency.id, "Hidden Admin", "admin");
  await makeStudent(admin.id, "Hidden Learner");

  delete process.env.AGENCY_TENANTS;
  assert.equal(agencyTenantsEnabled(), false);

  const result = await agencyOverview(asTutor(admin), agency.id, NOW);
  assert.equal(result.status, 404);
  assert.equal("overview" in result, false);

  const superadmin = await agencyOverview(SUPER, agency.id, NOW);
  assert.equal(superadmin.status, 404);
  assert.equal("overview" in superadmin, false);
  assert.equal(JSON.stringify(superadmin).includes("Hidden Academy"), false);
});
