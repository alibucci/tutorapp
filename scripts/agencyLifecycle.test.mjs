/**
 * F17-T02 tutor, student and agency lifecycle (fictional records only).
 *
 * The store writes under process.cwd()/data, so the whole test runs in a temp
 * folder that is created and entered BEFORE the app modules are imported -
 * store.ts reads its data directory once, at import time.
 *
 * What is covered: the flag being off changes nothing; create/rename/archive;
 * attach/detach and the agency role; a move inside one agency keeps the
 * student, its id and its history and writes the audit line with agencyId;
 * a stale expected tutor, a cross-agency move and another agency's admin or
 * tutor are all refused; archived agencies and students are handled; and the
 * backfill is a dry run until --apply, then sets agencyId on a copy.
 *
 * Run with: node --import ./scripts/ts-resolve.mjs --test scripts/agencyLifecycle.test.mjs
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, test } from "node:test";
import { fileURLToPath } from "node:url";

const ROOT = mkdtempSync(path.join(tmpdir(), "aloudli-agency-"));
process.chdir(ROOT);

const store = await import("../src/lib/store.ts");
const { owns } = await import("../src/lib/access.ts");
const {
  agencyTenantsEnabled,
  canManageAgency,
  canManageTutor,
  canReadAgency,
  agencyReadDoor,
  agencyTutorIds,
  createAgencyAs,
  renameAgencyAs,
  archiveAgencyAs,
  attachTutorToAgency,
  setTutorAgencyRole,
  detachTutorFromAgency,
  moveStudentWithinAgency,
} = await import("../src/lib/agency.ts");

const SCRIPT = path.join(path.dirname(fileURLToPath(import.meta.url)), "backfill-agency.mjs");

const SUPER = { role: "admin", id: "superadmin", name: "Administrator" };
const asTutor = (tutor) => ({ role: "tutor", id: tutor.id, name: tutor.name });

let seq = 0;
/** Fictional tutors only: a made-up email and a placeholder hash (no login here). */
async function makeTutor(name = "Tutor") {
  seq += 1;
  return store.createTutor({ email: `tutor${seq}@example.test`, name: `${name} ${seq}`, passwordHash: "test-hash" });
}

function readAudit(file) {
  const full = path.join(ROOT, "data", "audit", file);
  if (!existsSync(full)) return [];
  return readFileSync(full, "utf8")
    .trim()
    .split("\n")
    .filter(Boolean)
    .map((line) => JSON.parse(line));
}

afterEach(() => {
  delete process.env.AGENCY_TENANTS;
});

test("with the flag off, owns() and the agency doors behave exactly as before", async () => {
  delete process.env.AGENCY_TENANTS;
  assert.equal(agencyTenantsEnabled(), false, "unset is off");
  process.env.AGENCY_TENANTS = "0";
  assert.equal(agencyTenantsEnabled(), false, "0 is off");
  process.env.AGENCY_TENANTS = "false";
  assert.equal(agencyTenantsEnabled(), false, "false is off");
  delete process.env.AGENCY_TENANTS;

  const tutor = await makeTutor("Plain");
  const student = await store.createStudent("Learner One", tutor.id);
  assert.equal(owns(asTutor(tutor), student), true, "owns() unchanged");
  assert.equal(owns({ role: "tutor", id: "another-tutor", name: "Other" }, student), false);
  assert.equal(owns(SUPER, student), true);

  assert.equal(await canManageTutor(SUPER, tutor), false);
  assert.equal(await canManageAgency(SUPER, "any-agency"), false);
  assert.equal(await canReadAgency(SUPER, "any-agency"), false);
  assert.deepEqual(await agencyTutorIds("any-agency"), []);

  const agenciesBefore = (await store.listAgencies()).length;
  const moved = await moveStudentWithinAgency(SUPER, {
    agencyId: "any-agency",
    studentId: student.id,
    fromTutorId: tutor.id,
    toTutorId: tutor.id,
  });
  assert.equal(moved.status, 404, "the move door does not exist while the flag is off");
  assert.equal((await store.getStudent(student.id)).tutorId, tutor.id);
  assert.equal((await store.listAgencies()).length, agenciesBefore, "nothing was created");
});

test("create, rename and archive one agency; an archived one is inert but kept", async () => {
  process.env.AGENCY_TENANTS = "1";

  const created = await createAgencyAs(SUPER, "  Sunrise Tutorial  ");
  assert.ok("agency" in created);
  assert.equal(created.agency.name, "Sunrise Tutorial");
  assert.ok(created.agency.id && created.agency.createdAt);

  assert.equal((await createAgencyAs(asTutor(await makeTutor("NotAdmin")), "Nope")).status, 403);
  assert.equal((await createAgencyAs(SUPER, "   ")).status, 400);

  const renamed = await renameAgencyAs(SUPER, created.agency.id, "Sunrise Learning");
  assert.ok("agency" in renamed);
  assert.equal(renamed.agency.name, "Sunrise Learning");
  assert.equal((await store.getAgency(created.agency.id)).name, "Sunrise Learning");

  const target = await makeTutor("Archive Target");
  const archived = await archiveAgencyAs(SUPER, created.agency.id);
  assert.ok("agency" in archived && archived.agency.archivedAt);

  const kept = await store.getAgency(created.agency.id);
  assert.equal(kept.name, "Sunrise Learning", "the record is kept");
  assert.ok(kept.archivedAt);
  assert.equal(await canManageAgency(SUPER, created.agency.id), false, "inert for managing");
  assert.equal(await canReadAgency(SUPER, created.agency.id), true, "the superadmin can still read it");

  const attach = await attachTutorToAgency(SUPER, created.agency.id, target.id, "member");
  assert.equal(attach.status, 409);
  assert.equal((await store.getTutor(target.id)).agencyId, undefined);
  assert.equal((await renameAgencyAs(SUPER, created.agency.id, "Another name")).status, 409);

  const twice = await archiveAgencyAs(SUPER, created.agency.id);
  assert.equal(twice.agency.archivedAt, archived.agency.archivedAt, "archiving again keeps the first time");
});

test("a tutor is attached, made admin, cleared and detached", async () => {
  process.env.AGENCY_TENANTS = "true";
  const north = (await createAgencyAs(SUPER, "Northside")).agency;
  const south = (await createAgencyAs(SUPER, "Southside")).agency;
  const tutor = await makeTutor("Nora");

  const attached = await attachTutorToAgency(SUPER, north.id, tutor.id, "member");
  assert.ok("tutor" in attached);
  assert.equal(attached.tutor.agencyId, north.id);
  assert.equal(attached.tutor.agencyRole, "member");
  assert.deepEqual(await agencyTutorIds(north.id), [tutor.id]);

  const promoted = await setTutorAgencyRole(SUPER, north.id, tutor.id, "admin");
  assert.ok("tutor" in promoted);
  assert.equal(promoted.tutor.agencyRole, "admin");
  assert.equal(await canManageAgency(asTutor(tutor), north.id), true);
  assert.equal(await canManageTutor(asTutor(tutor), promoted.tutor), true);
  assert.equal(await canManageAgency(asTutor(tutor), south.id), false, "never another agency");
  assert.equal(await canReadAgency(asTutor(tutor), south.id), false);
  assert.equal(await canManageTutor(asTutor(tutor), { id: "x", agencyId: south.id, agencyRole: "member" }), false);
  assert.equal(await canManageTutor(SUPER, promoted.tutor), true);

  const again = await attachTutorToAgency(SUPER, north.id, tutor.id, undefined);
  assert.ok("tutor" in again);
  assert.equal(again.tutor.agencyRole, "admin", "re-attaching with no role keeps the admin role");

  const cleared = await setTutorAgencyRole(SUPER, north.id, tutor.id, null);
  assert.ok("tutor" in cleared);
  assert.equal(cleared.tutor.agencyRole, undefined);
  assert.equal(await canManageAgency(asTutor(tutor), north.id), false, "a member manages nothing");

  const stolen = await attachTutorToAgency(SUPER, south.id, tutor.id, "member");
  assert.equal(stolen.status, 409, "one agency at a time");
  assert.equal((await store.getTutor(tutor.id)).agencyId, north.id);

  const detached = await detachTutorFromAgency(SUPER, north.id, tutor.id);
  assert.ok("tutor" in detached);
  assert.equal(detached.tutor.agencyId, undefined);
  assert.equal(detached.tutor.agencyRole, undefined);
  assert.equal((await detachTutorFromAgency(SUPER, north.id, tutor.id)).status, 409);
});

async function moveAgency() {
  const agency = (await createAgencyAs(SUPER, `Move Agency ${++seq}`)).agency;
  const admin = await makeTutor("Ada");
  const from = await makeTutor("Fiona");
  const to = await makeTutor("Tomas");
  for (const tutor of [admin, from, to]) {
    const result = await attachTutorToAgency(SUPER, agency.id, tutor.id, tutor.id === admin.id ? "admin" : "member");
    assert.ok("tutor" in result);
  }
  return { agency, admin, from, to };
}

test("a move inside the agency keeps the student, its history and writes the audit line", async () => {
  process.env.AGENCY_TENANTS = "1";
  const { agency, admin, from, to } = await moveAgency();
  const student = await store.createStudent("Mina", from.id);
  const lesson = await store.createLesson({
    title: "A first lesson",
    mode: "online",
    studentId: student.id,
    capture: "tutor",
    language: "en-US",
    startedAt: "2026-12-01T10:00:00.000Z",
  });
  // An attempt already handed in: it belongs to the lesson, which belongs to
  // the student, so a move must not touch or copy it.
  await store.updateLesson(lesson.id, {
    homework: {
      focus: "Past tense",
      sentAt: "2026-12-01T10:30:00.000Z",
      exercises: [
        {
          kind: "choose",
          title: "Past tense",
          topic: "Past tense",
          rounds: [{ sentence: "I ___ home.", options: ["went", "go"], answer: 0, why: "Yesterday." }],
        },
      ],
      results: [{ kind: "choose", index: 0, topic: "Past tense", right: 1, total: 1, finishedAt: "2026-12-01T12:00:00.000Z" }],
    },
  });

  const result = await moveStudentWithinAgency(asTutor(admin), {
    agencyId: agency.id,
    studentId: student.id,
    fromTutorId: from.id,
    toTutorId: to.id,
  });
  assert.ok("student" in result);
  assert.equal(result.student.id, student.id, "no duplicate student");
  assert.equal(result.student.tutorId, to.id);
  assert.equal((await store.getStudent(student.id)).id, student.id);
  assert.deepEqual(
    (await store.listLessons(student.id)).map((l) => l.id),
    [lesson.id],
    "lessons stay attached to the student",
  );
  const keptLesson = await store.getLesson(lesson.id);
  assert.equal(keptLesson.homework.results[0].right, 1, "the attempt stays on the same lesson");
  assert.equal(keptLesson.homework.results.length, 1, "nothing was copied");

  assert.equal(owns(asTutor(from), result.student), false, "the old tutor loses access");
  assert.equal(owns(asTutor(to), result.student), true, "the new tutor gains it");
  assert.equal(owns(SUPER, result.student), true);

  const audit = readAudit("agency-moves.jsonl");
  assert.equal(audit.length, 1);
  const line = audit[0];
  assert.equal(line.agencyId, agency.id);
  assert.equal(line.studentId, student.id);
  assert.equal(line.fromTutorId, from.id);
  assert.equal(line.toTutorId, to.id);
  assert.equal(line.by, `tutor:${admin.id}`);
  assert.ok(!Number.isNaN(Date.parse(line.at)), "the audit line carries a time");
});

test("a stale expected tutor is refused and nothing is written", async () => {
  process.env.AGENCY_TENANTS = "1";
  const { agency, admin, from, to } = await moveAgency();
  const bystander = await makeTutor("Bob");
  assert.ok("tutor" in (await attachTutorToAgency(SUPER, agency.id, bystander.id, "member")));
  const student = await store.createStudent("Teo", from.id);

  const stale = await moveStudentWithinAgency(asTutor(admin), {
    agencyId: agency.id,
    studentId: student.id,
    fromTutorId: bystander.id,
    toTutorId: to.id,
  });
  assert.equal(stale.status, 409);
  assert.equal((await store.getStudent(student.id)).tutorId, from.id);
  assert.equal(readAudit("agency-moves.jsonl").filter((l) => l.studentId === student.id).length, 0);

  const first = await moveStudentWithinAgency(asTutor(admin), {
    agencyId: agency.id,
    studentId: student.id,
    fromTutorId: from.id,
    toTutorId: to.id,
  });
  assert.ok("student" in first);

  const repeated = await moveStudentWithinAgency(asTutor(admin), {
    agencyId: agency.id,
    studentId: student.id,
    fromTutorId: from.id,
    toTutorId: to.id,
  });
  assert.equal(repeated.status, 409, "the old expectation is stale after the first move");
  assert.equal((await store.getStudent(student.id)).tutorId, to.id);
  assert.equal(readAudit("agency-moves.jsonl").filter((l) => l.studentId === student.id).length, 1);
});

test("another agency's admin or tutor cannot read or move a student", async () => {
  process.env.AGENCY_TENANTS = "1";
  const a = await moveAgency();
  const b = await moveAgency();
  const studentA = await store.createStudent("Ava", a.from.id);
  const studentB = await store.createStudent("Ben", b.from.id);
  const adminB = asTutor(b.admin);

  assert.equal(await canReadAgency(adminB, a.agency.id), false);
  assert.equal(await canManageAgency(adminB, a.agency.id), false);
  assert.equal(await canManageTutor(adminB, a.from), false);
  assert.equal((await agencyReadDoor(adminB, a.agency.id)).status, 404, "another tenant is never confirmed");
  assert.equal((await agencyReadDoor(asTutor(a.from), a.agency.id)).status, 403, "a member gets no roster");
  assert.equal((await agencyReadDoor(adminB, b.agency.id)).ok, true, "their own agency is readable");

  const crossMove = await moveStudentWithinAgency(adminB, {
    agencyId: a.agency.id,
    studentId: studentA.id,
    fromTutorId: a.from.id,
    toTutorId: a.to.id,
  });
  assert.equal(crossMove.status, 404, "another tenant is never confirmed");

  const crossStudent = await moveStudentWithinAgency(asTutor(a.admin), {
    agencyId: a.agency.id,
    studentId: studentB.id,
    fromTutorId: b.from.id,
    toTutorId: a.to.id,
  });
  assert.equal(crossStudent.status, 404, "a student of another agency is not readable here");

  const crossTutor = await moveStudentWithinAgency(asTutor(a.admin), {
    agencyId: a.agency.id,
    studentId: studentA.id,
    fromTutorId: a.from.id,
    toTutorId: b.to.id,
  });
  assert.equal(crossTutor.status, 404, "a target tutor of another agency is refused");

  const member = await moveStudentWithinAgency(asTutor(a.from), {
    agencyId: a.agency.id,
    studentId: studentA.id,
    fromTutorId: a.from.id,
    toTutorId: a.to.id,
  });
  assert.equal(member.status, 403, "a member does not manage the agency");

  const plainOutsider = await moveStudentWithinAgency(asTutor(b.to), {
    agencyId: a.agency.id,
    studentId: studentA.id,
    fromTutorId: a.from.id,
    toTutorId: a.to.id,
  });
  assert.equal(plainOutsider.status, 403);

  assert.equal((await store.getStudent(studentA.id)).tutorId, a.from.id);
  assert.equal((await store.getStudent(studentB.id)).tutorId, b.from.id);
  const audit = readAudit("agency-moves.jsonl");
  assert.equal(audit.filter((l) => l.studentId === studentA.id || l.studentId === studentB.id).length, 0);
});

test("an archived student or agency is handled", async () => {
  process.env.AGENCY_TENANTS = "1";
  const { agency, admin, from, to } = await moveAgency();
  const student = await store.createStudent("Lina", from.id);

  // Archiving is the existing students/[id] PATCH path; this slice only has
  // to stop being a way around it.
  await store.updateStudent(student.id, { archivedAt: "2026-12-02T09:00:00.000Z" });
  const archivedStudent = await moveStudentWithinAgency(asTutor(admin), {
    agencyId: agency.id,
    studentId: student.id,
    fromTutorId: from.id,
    toTutorId: to.id,
  });
  assert.equal(archivedStudent.status, 409);
  assert.equal((await store.getStudent(student.id)).tutorId, from.id);

  // Restoring is the same existing call, then the move is possible again.
  await store.updateStudent(student.id, { archivedAt: undefined });
  const restored = await moveStudentWithinAgency(asTutor(admin), {
    agencyId: agency.id,
    studentId: student.id,
    fromTutorId: from.id,
    toTutorId: to.id,
  });
  assert.ok("student" in restored);

  await archiveAgencyAs(SUPER, agency.id);
  const second = await store.createStudent("Omar", to.id);
  const inertMove = await moveStudentWithinAgency(asTutor(admin), {
    agencyId: agency.id,
    studentId: second.id,
    fromTutorId: to.id,
    toTutorId: admin.id,
  });
  assert.equal(inertMove.status, 409, "an archived agency is inert");
  assert.equal((await store.getStudent(second.id)).tutorId, to.id);
  assert.equal(await canManageAgency(asTutor(admin), agency.id), false);
});

test("backfill writes nothing on a dry run; --apply sets agencyId on the copy", async () => {
  delete process.env.AGENCY_TENANTS;
  const a = await makeTutor("Backfill A");
  const b = await makeTutor("Backfill B");

  function run(...args) {
    return execFileSync(process.execPath, [SCRIPT, ...args], {
      cwd: ROOT,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    });
  }

  const dry = run("--name", "Backfill Test", "--tutors", `${a.id},${b.email}`);
  assert.match(dry, /dry run/i);
  assert.equal((await store.listAgencies()).some((x) => x.name === "Backfill Test"), false);
  assert.equal((await store.getTutor(a.id)).agencyId, undefined);
  assert.equal((await store.getTutor(b.id)).agencyId, undefined);

  const applied = run("--name", "Backfill Test", "--tutors", `${a.id},${b.email}`, "--apply");
  assert.match(applied, /attached 2 tutor/i);
  const agency = (await store.listAgencies()).find((x) => x.name === "Backfill Test");
  assert.ok(agency, "the agency was created on the copy");
  assert.equal((await store.getTutor(a.id)).agencyId, agency.id, "found by id");
  assert.equal((await store.getTutor(b.id)).agencyId, agency.id, "found by email");

  // A second apply never moves a tutor who is already in an agency.
  let failed = null;
  try {
    run("--name", "Backfill Test", "--tutors", a.id, "--apply");
  } catch (error) {
    failed = error;
  }
  assert.ok(failed, "an attached tutor is refused");
  assert.match(String(failed.stderr ?? failed.message), /already belongs/);
});
