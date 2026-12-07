/**
 * F17-T05: cross-tenant authorization matrix, audit and release verification.
 * Fictional records only.
 *
 * Two halves, both fail-closed:
 *
 * 1. The tenant-door inventory (src/lib/tenantDoors.ts) is checked against the
 *    filesystem: every src/app route file and every HTTP method it exports,
 *    every page, and every registered background job must be declared, with a
 *    known policy and a guard token that is really in the file. A new route -
 *    including F17-T04's future resource/policy routes - has no declaration
 *    and turns this red instead of shipping an unchecked door.
 *
 * 2. The central checks are driven with two fictional tenants: another
 *    tenant's tutor/admin is refused, direct cross-tenant ids are 404/403, an
 *    archived agency cannot manage, a detached/suspended tutor loses access,
 *    the oversight payload carries no child data, a large roster stays scoped,
 *    background jobs refuse a revoked record's tenant, and AGENCY_TENANTS off
 *    changes nothing.
 *
 * The store writes under process.cwd()/data, so the temp folder is created and
 * entered BEFORE the app modules are imported. Route handlers themselves need
 * a request (cookies, NextResponse); where a handler cannot be invoked the
 * matrix calls the exact policy helper it uses - never a faked route call.
 *
 * Run with: node --import ./scripts/ts-resolve.mjs --test scripts/tenantMatrix.test.mjs
 */
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, readdirSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, test } from "node:test";
import { fileURLToPath } from "node:url";

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const ROOT = mkdtempSync(path.join(tmpdir(), "aloudli-matrix-"));
process.chdir(ROOT);

const store = await import("../src/lib/store.ts");
const { owns } = await import("../src/lib/access.ts");
const { homeworkViewer } = await import("../src/lib/accessRules.ts");
const { ownResource, usableFor } = await import("../src/lib/resources.ts");
const {
  TENANT_DOORS,
  TENANT_POLICIES,
  canActOnBackgroundRecord,
  canOpenTutorRecord,
  canUseAgencyDoor,
  checkAllowed,
  checkIsKnown,
  isSuperadmin,
} = await import("../src/lib/tenantDoors.ts");
const {
  agencyReadDoor,
  agencyStudents,
  agencyTenantsEnabled,
  agencyTutorIds,
  archiveAgencyAs,
  attachTutorToAgency,
  backgroundRecordOpen,
  canManageAgency,
  canReadAgency,
  createAgencyAs,
  detachTutorFromAgency,
  moveStudentWithinAgency,
  renameAgencyAs,
  setTutorAgencyRole,
} = await import("../src/lib/agency.ts");
const { agencyOverview } = await import("../src/lib/agencyOversight.ts");
const { runAutoHomework } = await import("../src/lib/autoHomework.ts");
const { runSchedule } = await import("../src/lib/scheduler.ts");

const SUPER = { role: "admin", id: "superadmin", name: "Administrator" };
const NOW = Date.parse("2026-12-07T12:00:00.000Z");
const asTutor = (tutor) => ({ role: "tutor", id: tutor.id, name: tutor.name });

let seq = 0;
/** Fictional tutors only: a made-up email and a placeholder hash (no login here). */
async function makeTutor(name = "Tutor") {
  seq += 1;
  return store.createTutor({
    email: `matrix${seq}@example.test`,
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
  return attached.tutor;
}

const makeStudent = (tutorId, name) => store.createStudent(name, tutorId);
const makeLesson = (studentId, title) =>
  store.createLesson({
    title,
    mode: "online",
    studentId,
    capture: "tutor",
    language: "en-US",
  });

afterEach(() => {
  delete process.env.AGENCY_TENANTS;
  delete process.env.LEARNING_TUTORS;
});

// --- the inventory -----------------------------------------------------------

function walk(dir) {
  const out = [];
  for (const entry of readdirSync(dir)) {
    const full = path.join(dir, entry);
    if (statSync(full).isDirectory()) out.push(...walk(full));
    else out.push(full);
  }
  return out;
}

function rel(file) {
  return path.relative(REPO, file).split(path.sep).join("/");
}

const ROUTE_FILES = walk(path.join(REPO, "src/app")).filter((f) => f.endsWith(`${path.sep}route.ts`));
const PAGE_FILES = walk(path.join(REPO, "src/app")).filter((f) => f.endsWith(`${path.sep}page.tsx`));
const HTTP = /export\s+(?:async\s+)?function\s+(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)\b/g;

function methodsOf(file) {
  return [...new Set([...readFileSync(file, "utf8").matchAll(HTTP)].map((m) => m[1]))];
}

test("the inventory is not a sample: every route file and every method on disk is declared once", () => {
  assert.ok(ROUTE_FILES.length > 50, "the app has a real route surface");

  const declared = new Map();
  for (const door of TENANT_DOORS.filter((d) => d.kind === "route")) {
    assert.ok(door.methods?.length, `${door.file} declares its methods`);
    for (const method of door.methods) {
      const key = `${door.file}\0${method}`;
      declared.set(key, (declared.get(key) ?? 0) + 1);
    }
  }

  for (const file of ROUTE_FILES) {
    const name = rel(file);
    const methods = methodsOf(file);
    assert.ok(methods.length, `${name} exports at least one HTTP method`);
    for (const method of methods) {
      assert.equal(
        declared.get(`${name}\0${method}`) ?? 0,
        1,
        `${name} ${method} must be declared exactly once in src/lib/tenantDoors.ts`,
      );
    }
  }

  for (const key of declared.keys()) {
    const [file] = key.split("\0");
    assert.ok(ROUTE_FILES.some((f) => rel(f) === file), `${file} is still a route on disk (no stale entry)`);
  }
});

test("every page is declared once, and no entry points at a file that is gone", () => {
  const declared = new Map();
  for (const door of TENANT_DOORS.filter((d) => d.kind === "page")) {
    declared.set(door.file, (declared.get(door.file) ?? 0) + 1);
  }
  for (const file of PAGE_FILES) {
    assert.equal(declared.get(rel(file)) ?? 0, 1, `${rel(file)} must be declared once in src/lib/tenantDoors.ts`);
  }
  for (const file of declared.keys()) {
    assert.ok(PAGE_FILES.some((f) => rel(f) === file), `${file} is still a page on disk (no stale entry)`);
  }
});

test("every background job is declared, exists, and calls the background tenant check", () => {
  const jobs = TENANT_DOORS.filter((d) => d.kind === "job");
  assert.ok(jobs.length >= 10, "the jobs that act on a record by id are all listed");
  const seen = new Set();
  for (const door of jobs) {
    assert.ok(door.job, `${door.file} names its job`);
    const file = path.join(REPO, door.file);
    assert.ok(existsSync(file), `${door.file} exists`);
    const key = `${door.file}\0${door.job}`;
    assert.ok(!seen.has(key), `${door.job} is declared once`);
    seen.add(key);
    const source = readFileSync(file, "utf8");
    assert.match(
      source,
      new RegExp(`export\\s+(?:async\\s+)?function\\s+${door.job}\\b`),
      `${door.job} is exported by ${door.file}`,
    );
    assert.ok(source.includes(door.token), `${door.file} calls ${door.token} for ${door.job}`);
  }
});

test("every door has a valid policy, a valid central check, and its guard token in the file", () => {
  assert.ok(TENANT_DOORS.length > 100, "the inventory covers routes, pages and jobs");
  for (const door of TENANT_DOORS) {
    assert.ok(door.policies.length > 0, `${door.file} has a policy`);
    for (const policy of door.policies) {
      assert.ok(TENANT_POLICIES.includes(policy), `${door.file}: ${policy} is a known policy`);
    }
    assert.ok(checkIsKnown(door.check), `${door.file}: ${door.check} is a known central check`);
    assert.ok(
      door.policies.some((policy) => checkAllowed(policy, door.check)),
      `${door.file}: ${door.check} belongs to one of its policies (${door.policies.join(", ")})`,
    );
    assert.ok(door.guard.trim().length > 0, `${door.file} says what guards it`);
    const file = path.join(REPO, door.file);
    assert.ok(existsSync(file), `${door.file} exists`);
    assert.ok(readFileSync(file, "utf8").includes(door.token), `${door.file} still contains its guard token "${door.token}"`);
  }
  // Every central check the inventory names is really exercised below.
  const checks = new Set(TENANT_DOORS.map((door) => door.check));
  for (const check of ["public", "tutor-record", "admin", "agency-read", "agency-manage", "background-record"]) {
    assert.ok(checks.has(check), `the matrix exercises the ${check} check`);
  }
});

// --- the flag off ------------------------------------------------------------

test("AGENCY_TENANTS off: every central rule answers exactly as before F17", async () => {
  delete process.env.AGENCY_TENANTS;
  assert.equal(agencyTenantsEnabled(), false);

  const tutor = await makeTutor("Off Flag");
  const student = await makeStudent(tutor.id, "Learner Off");
  assert.equal(owns(asTutor(tutor), student), true, "a tutor still owns their own student");
  assert.equal(owns(asTutor(await makeTutor("Other")), student), false, "and nobody else does");
  assert.equal(canOpenTutorRecord(SUPER, student.tutorId), true);

  assert.equal(await backgroundRecordOpen("no-such-tutor"), true, "background work is unchanged while off");
  assert.equal(canActOnBackgroundRecord({ tutorActive: false, agencyArchived: true }, false), true);

  assert.equal((await createAgencyAs(SUPER, "Off Flag Agency")).status, 404, "agency routes are hidden");
  assert.equal(await canManageAgency(SUPER, "anything"), false);
  assert.equal(await canReadAgency(SUPER, "anything"), false);
  assert.deepEqual(await agencyTutorIds("anything"), []);

  // The keyed public door is independent of tenants: a wrong key still gets nothing.
  assert.equal(
    homeworkViewer({
      lesson: { kind: "homework", homework: { sentAt: "2026-12-01T00:00:00.000Z" } },
      student,
      staff: null,
      familyId: null,
      key: "not-the-key",
    }),
    null,
    "a guessed private-link key is refused",
  );
  assert.equal(
    homeworkViewer({
      lesson: { kind: "homework", homework: { sentAt: "2026-12-01T00:00:00.000Z" } },
      student,
      staff: null,
      familyId: null,
      key: student.studentKey,
    }),
    "child",
    "the real key opens the child's homework",
  );
});

// --- the matrix, with AGENCY_TENANTS on -------------------------------------

test("two tenants: another tenant's tutor and admin are refused, and no direct id leaks", async () => {
  process.env.AGENCY_TENANTS = "1";
  const a = await makeAgency("Tenant A");
  const b = await makeAgency("Tenant B");
  const adminA = await addTutor(a.id, "Admin A", "admin");
  const memberA = await addTutor(a.id, "Member A", "member");
  const adminB = await addTutor(b.id, "Admin B", "admin");
  const studentA = await makeStudent(adminA.id, "Child A");
  const studentB = await makeStudent(adminB.id, "Child B");

  // The record door: another tenant's tutor is never the owner.
  assert.equal(canOpenTutorRecord(asTutor(adminA), studentA.tutorId), true, "the owning tutor");
  assert.equal(canOpenTutorRecord(asTutor(adminA), studentB.tutorId), false, "another tenant's tutor");
  assert.equal(canOpenTutorRecord(asTutor(memberA), studentA.tutorId), false, "a peer in the same agency");
  assert.equal(isSuperadmin(SUPER), true);
  assert.equal(canOpenTutorRecord(SUPER, studentB.tutorId), true, "the superadmin");

  // The agency read door: wrong tenant is a 404 that does not confirm it exists;
  // a member is a clean 403; the owning admin and superadmin may read.
  assert.equal((await agencyReadDoor(asTutor(adminA), b.id)).status, 404);
  // A member of any agency gets a clean 403: the role is refused before the
  // tenant, so it says nothing about whose agency B is.
  assert.equal((await agencyReadDoor(asTutor(memberA), b.id)).status, 403);
  assert.equal((await agencyReadDoor(asTutor(memberA), a.id)).status, 403);
  assert.ok("agency" in (await agencyReadDoor(asTutor(adminA), a.id)));
  assert.ok("agency" in (await agencyReadDoor(SUPER, b.id)));
  assert.equal(await canReadAgency(asTutor(adminB), a.id), false);
  assert.equal(await canManageAgency(asTutor(adminB), a.id), false);

  // Aggregate oversight for another tenant: 404, and no overview payload at all.
  const foreign = await agencyOverview(asTutor(adminA), b.id, NOW);
  assert.equal(foreign.status, 404);
  assert.equal("overview" in foreign, false, "no aggregate leaks across the tenant");

  // Direct ids through the agency libs.
  const wrongStudent = await moveStudentWithinAgency(asTutor(adminA), {
    agencyId: a.id,
    studentId: studentB.id,
    fromTutorId: adminB.id,
    toTutorId: memberA.id,
  });
  assert.equal(wrongStudent.status, 404, "another tenant's student is a 404");
  assert.equal((await store.getStudent(studentB.id)).tutorId, adminB.id, "and is not moved");

  const wrongTutor = await moveStudentWithinAgency(asTutor(adminA), {
    agencyId: a.id,
    studentId: studentA.id,
    fromTutorId: adminA.id,
    toTutorId: adminB.id,
  });
  assert.equal(wrongTutor.status, 404, "a move to another tenant's tutor is a 404");
  assert.equal((await store.getStudent(studentA.id)).tutorId, adminA.id, "and is not moved");

  const stale = await moveStudentWithinAgency(asTutor(adminA), {
    agencyId: a.id,
    studentId: studentA.id,
    fromTutorId: memberA.id,
    toTutorId: memberA.id,
  });
  assert.equal(stale.status, 409, "a stale expectation writes nothing");

  // Staffing is the superadmin's; an agency admin cannot re-staff the agency.
  assert.equal((await attachTutorToAgency(asTutor(adminA), a.id, memberA.id, "admin")).status, 403);
  // A tutor already in another agency is refused rather than silently moved.
  assert.equal((await attachTutorToAgency(SUPER, a.id, adminB.id, "member")).status, 409);
  assert.equal((await setTutorAgencyRole(SUPER, a.id, adminB.id, "admin")).status, 409);
  assert.equal((await detachTutorFromAgency(SUPER, a.id, adminB.id)).status, 409);
  // Resource permissions are the same tenant rule: another tenant's tutor
  // does not own the resource, and cannot attach it to their own plan.
  const resourceB = { tutorId: adminB.id, scope: { kind: "tutor", id: adminB.id } };
  assert.equal(ownResource(resourceB, adminA.id), false, "another tenant's resource is not owned");
  assert.equal(
    usableFor(resourceB, { tutorId: adminA.id, studentId: studentA.id }),
    false,
    "and cannot be used on the other tenant's plan",
  );
  assert.equal(ownResource(resourceB, adminB.id), true, "its owner still reaches it");

  assert.equal((await renameAgencyAs(asTutor(adminA), a.id, "Not Mine")).status, 403);
  assert.equal((await archiveAgencyAs(asTutor(adminA), a.id)).status, 403);
  assert.equal(await canManageAgency(asTutor(adminA), a.id), true, "the agency's own admin still may");
});

test("an archived agency cannot manage anything, and its records stay readable", async () => {
  process.env.AGENCY_TENANTS = "1";
  const agency = await makeAgency("Archive Me");
  const admin = await addTutor(agency.id, "Archive Admin", "admin");
  const member = await addTutor(agency.id, "Archive Member", "member");
  const student = await makeStudent(member.id, "Archive Child");
  const archived = await archiveAgencyAs(SUPER, agency.id);
  assert.ok("agency" in archived && archived.agency.archivedAt);

  assert.equal(await canManageAgency(asTutor(admin), agency.id), false, "the agency admin cannot manage");
  assert.equal(await canManageAgency(SUPER, agency.id), false, "nor the superadmin");

  assert.equal(
    (
      await moveStudentWithinAgency(asTutor(admin), {
        agencyId: agency.id,
        studentId: student.id,
        fromTutorId: member.id,
        toTutorId: admin.id,
      })
    ).status,
    409,
  );
  assert.equal((await renameAgencyAs(SUPER, agency.id, "Renamed")).status, 409);
  assert.equal((await attachTutorToAgency(SUPER, agency.id, (await makeTutor("Late")).id, "member")).status, 409);
  assert.equal((await setTutorAgencyRole(SUPER, agency.id, member.id, "admin")).status, 409);
  assert.equal((await detachTutorFromAgency(SUPER, agency.id, member.id)).status, 409);
  assert.equal((await store.getStudent(student.id)).tutorId, member.id, "nothing was moved");

  // Reading is kept: the records are archived, not deleted.
  assert.ok("agency" in (await agencyReadDoor(SUPER, agency.id)));
  assert.ok("agency" in (await agencyReadDoor(asTutor(admin), agency.id)));
  assert.ok("overview" in (await agencyOverview(asTutor(admin), agency.id, NOW)));
});

test("a detached or suspended tutor loses the agency and the background record", async () => {
  process.env.AGENCY_TENANTS = "1";
  const agency = await makeAgency("Revoke Me");
  const admin = await addTutor(agency.id, "Revoke Admin", "admin");
  const member = await addTutor(agency.id, "Revoke Member", "member");
  const student = await makeStudent(member.id, "Revoke Child");

  // Detached: no agency read/manage, and they leave the roster (with their student).
  assert.ok("tutor" in (await detachTutorFromAgency(SUPER, agency.id, member.id)));
  assert.equal(await canManageAgency(asTutor(member), agency.id), false);
  assert.equal(await canReadAgency(asTutor(member), agency.id), false);
  assert.equal(await canManageAgency(asTutor(admin), agency.id), true, "the remaining admin is unaffected");
  assert.ok(!(await agencyTutorIds(agency.id)).includes(member.id));
  assert.ok(!(await agencyStudents(agency.id)).some((s) => s.id === student.id));

  // Suspended: the request session already refuses (auth.ts); the background
  // door must refuse too, at execution.
  await store.updateTutor(member.id, { active: false });
  assert.equal(await backgroundRecordOpen(member.id), false, "a suspended tutor's records are inert to jobs");

  // No agency at all is the implicit single tenant, not a revoked record.
  const lone = await makeTutor("No Agency");
  assert.equal(await backgroundRecordOpen(lone.id), true);
});

test("aggregate oversight names no child, and a large roster stays inside its tenant", async () => {
  process.env.AGENCY_TENANTS = "1";
  const a = await makeAgency("Roster A");
  const b = await makeAgency("Roster B");
  const adminA = await addTutor(a.id, "Roster Admin A", "admin");
  const adminB = await addTutor(b.id, "Roster Admin B", "admin");

  const aStudents = [];
  for (let i = 0; i < 3; i += 1) {
    const tutor = await addTutor(a.id, `A Tutor ${i}`, "member");
    aStudents.push(await makeStudent(tutor.id, `A Child ${i}`));
  }

  const bTutors = [];
  const bStudents = [];
  for (let i = 0; i < 15; i += 1) {
    const tutor = await addTutor(b.id, `B Tutor ${i}`, "member");
    bTutors.push(tutor);
    for (let j = 0; j < 2; j += 1) bStudents.push(await makeStudent(tutor.id, `B Child ${i}-${j}`));
  }

  const bResult = await agencyOverview(asTutor(adminB), b.id, NOW);
  assert.ok("overview" in bResult);
  const overview = bResult.overview;
  assert.equal(overview.totals.tutors, 16, "only tenant B's tutors are counted (its admin and 15 members)");
  assert.equal(overview.totals.activeLearners, 30, "only tenant B's learners are counted");
  assert.equal(overview.tutors.length, 16);
  const bRoster = [adminB, ...bTutors];
  assert.ok(overview.tutors.every((row) => bRoster.some((t) => t.id === row.tutorId)), "rows are tenant B's tutors");

  const payload = JSON.stringify(overview);
  for (const student of [...bStudents, ...aStudents]) {
    assert.ok(!payload.includes(student.name), `no child name in the aggregate: ${student.name}`);
    assert.ok(!payload.includes(student.id), `no child id in the aggregate: ${student.id}`);
    assert.ok(!payload.includes(student.studentKey ?? "no-key"), "no private key in the aggregate");
  }
  for (const tutor of [...bTutors, adminB, adminA]) {
    assert.ok(!payload.includes(tutor.email), "no email in the aggregate");
  }

  const aResult = await agencyOverview(asTutor(adminA), a.id, NOW);
  assert.ok("overview" in aResult);
  assert.equal(aResult.overview.totals.tutors, 4, "tenant A sees only its own roster (its admin and 3 members)");
  assert.equal(aResult.overview.totals.activeLearners, 3);
});

test("a background job refuses a record whose tenant is revoked when it executes", async () => {
  process.env.AGENCY_TENANTS = "1";
  process.env.LEARNING_TUTORS = "*";
  const agency = await makeAgency("Jobs Tenant");
  const tutor = await addTutor(agency.id, "Jobs Tutor", "member");
  const student = await makeStudent(tutor.id, "Jobs Child");
  const lesson = await makeLesson(student.id, "Jobs Lesson");

  // While the tutor is active and the agency is open, the record door allows.
  assert.equal(await backgroundRecordOpen(tutor.id), true);

  // Suspended after the request: the homework pipeline must not act on it.
  await store.updateTutor(tutor.id, { active: false });
  const refused = await runAutoHomework(lesson.id);
  assert.equal(refused.ok, false);
  assert.equal(refused.status, 404, "a revoked record's lesson looks gone to the job");
  assert.equal((await store.getLesson(lesson.id)).homework, undefined, "and nothing was built or sent");
  assert.equal(await runSchedule(student.id), null, "the scheduler leaves a revoked record alone");

  // The same holds when the agency is archived rather than the tutor suspended.
  await store.updateTutor(tutor.id, { active: true });
  await archiveAgencyAs(SUPER, agency.id);
  assert.equal(await backgroundRecordOpen(tutor.id), false, "an archived agency's records are inert to jobs");
});

test("consequential agency changes leave append-only audit lines with the agency", async () => {
  process.env.AGENCY_TENANTS = "1";
  const agency = await makeAgency("Audit Me");
  const tutor = await makeTutor("Audited");
  const other = await makeTutor("Audited Peer");

  assert.ok("tutor" in (await attachTutorToAgency(SUPER, agency.id, tutor.id, "member")));
  assert.ok("tutor" in (await setTutorAgencyRole(SUPER, agency.id, tutor.id, "admin")));
  assert.ok("tutor" in (await detachTutorFromAgency(SUPER, agency.id, tutor.id)));
  assert.ok("agency" in (await archiveAgencyAs(SUPER, agency.id)));

  // The existing move line keeps working and keeps its own file/shape.
  const back = await createAgencyAs(SUPER, "Audit Moves");
  assert.ok("agency" in back);
  assert.ok("tutor" in (await attachTutorToAgency(SUPER, back.agency.id, other.id, "admin")));
  const student = await makeStudent(other.id, "Audit Child");
  const mover = await makeTutor("Audit Mover");
  assert.ok("tutor" in (await attachTutorToAgency(SUPER, back.agency.id, mover.id, "member")));
  assert.ok("student" in (await moveStudentWithinAgency(SUPER, {
    agencyId: back.agency.id,
    studentId: student.id,
    fromTutorId: other.id,
    toTutorId: mover.id,
  })));

  const file = path.join(ROOT, "data", "audit", "agency-events.jsonl");
  assert.ok(existsSync(file), "agency-events.jsonl was written");
  // Earlier tests in this file wrote their own lines to the same append-only
  // file; this test's agency is what it asserts on.
  const lines = readFileSync(file, "utf8")
    .trim()
    .split("\n")
    .filter(Boolean)
    .map((line) => JSON.parse(line))
    .filter((line) => line.agencyId === agency.id);
  assert.deepEqual(
    lines.map((line) => line.event),
    ["tutor.attached", "tutor.role", "tutor.detached", "agency.archived"],
  );
  for (const line of lines) {
    assert.ok(Number.isFinite(Date.parse(line.at)), "at is a timestamp");
    assert.equal(line.agencyId, agency.id);
    assert.equal(line.actor, "admin:superadmin");
  }
  assert.equal(lines[0].tutorId, tutor.id);
  assert.equal(lines[1].tutorId, tutor.id);
  assert.equal(lines[2].tutorId, tutor.id);
  assert.equal(lines[3].tutorId, undefined, "an archive has no tutor");

  const auditText = JSON.stringify(lines);
  assert.ok(!auditText.includes(tutor.email), "audit lines carry ids, never an email");
  assert.ok(!auditText.includes(tutor.name), "audit lines carry ids, never a name");

  const movesFile = path.join(ROOT, "data", "audit", "agency-moves.jsonl");
  const moves = readFileSync(movesFile, "utf8")
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line))
    .filter((line) => line.agencyId === back.agency.id);
  assert.equal(moves.length, 1);
  assert.equal(moves[0].agencyId, back.agency.id);
  assert.equal(moves[0].studentId, student.id);
  assert.equal(moves[0].by, "admin:superadmin");
});
