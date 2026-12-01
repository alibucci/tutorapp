/**
 * The F01-T11 data check and the optional plan-wish migration, on a fictional
 * folder of records written the way the app wrote them before wave 1
 * (scripts/fixtures/data-legacy). Every run works on a copy in a temporary
 * folder: the fixture itself is never written. Run with `npm test`.
 */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { cp, mkdtemp, readFile, readdir, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";

import { checkData, failed, formatReport, loadData } from "./check-data.mjs";
import { MIGRATION, applyWishMigration, planWishMigration, priorWrites, restoreWishMigration } from "./migrate-data.mjs";
import { legacyPlanWishes } from "../src/lib/profile.ts";

const FIXTURE = path.join(path.dirname(fileURLToPath(import.meta.url)), "fixtures", "data-legacy");
const NOW = "2026-11-30T12:00:00.000Z";
const made = [];

async function copy() {
  const dir = await mkdtemp(path.join(tmpdir(), "aloudli-data-"));
  made.push(dir);
  await cp(FIXTURE, dir, { recursive: true });
  return dir;
}
after(() => Promise.all(made.map((d) => rm(d, { recursive: true, force: true }))));

/** Every file under a folder with its bytes' hash and modification time. */
async function snapshot(dir) {
  const out = {};
  const walk = async (d) => {
    for (const entry of await readdir(d, { withFileTypes: true })) {
      const p = path.join(d, entry.name);
      if (entry.isDirectory()) await walk(p);
      else out[path.relative(dir, p)] = `${createHash("sha256").update(await readFile(p)).digest("hex")}@${(await stat(p)).mtimeMs}`;
    }
  };
  await walk(dir);
  return out;
}

const readJson = async (dir, kind, id) => JSON.parse(await readFile(path.join(dir, kind, `${id}.json`), "utf8"));

// ------------------------------------------------------------------ the check

test("old records read without error: only the two broken on purpose fail", async () => {
  const report = await checkData(await copy(), { now: NOW });
  assert.deepEqual(
    report.failures.map((f) => `${f.kind}/${f.id}`),
    ["students/broken-json", "students/stu-odd"],
  );
  assert.equal(report.failures[0].why, "not valid JSON");
  assert.match(report.failures[1].why, /^readers failed: /);
  assert.equal(failed(report), true);
});

test("the checker counts what the fixture holds", async () => {
  const r = await checkData(await copy(), { now: NOW });
  const count = (section, code) => r[section][code]?.count ?? 0;
  const ids = (section, code) => r[section][code]?.ids ?? [];

  assert.deepEqual(r.counts, {
    tutors: 2, students: 12, archivedStudents: 1, skills: 5, lessons: 8, groupLessons: 1, plans: 9, archivedPlans: 1, groups: 3, reports: 1,
  });
  assert.equal(r.strayTempFiles, 1);

  // Legacy overlaps.
  assert.deepEqual(ids("legacy", "skill-no-id"), ["stu-01#0", "stu-01#1", "stu-01#2", "stu-02#1"]);
  assert.deepEqual(ids("legacy", "skill-area-comprehension"), ["stu-01#1"]);
  assert.equal(count("legacy", "evidence-no-kind"), 3);
  assert.deepEqual(ids("legacy", "skill-lesson-only"), ["stu-01#1"]);
  assert.deepEqual(ids("legacy", "plan-wish-in-effect"), ["plan-01", "plan-03", "plan-04", "plan-05", "plan-06", "plan-07", "plan-09"]);
  assert.equal(count("legacy", "group-no-membership"), 3);
  assert.deepEqual(ids("legacy", "plancheck-no-unclear"), ["les-07"]);
  assert.deepEqual(ids("legacy", "card-materials-no-blueprint"), ["plan-02/card-21"]);

  // What reads differently now.
  assert.deepEqual(ids("meaning", "state-differs"), ["stu-01#0", "stu-02#1"]);
  assert.deepEqual(r.stateTable, {
    "improving -> needs_practice": 1,
    "learning -> needs_practice": 1,
    "retained -> demonstrated_strength": 2,
    "retained -> introduced": 1,
  });
  assert.deepEqual(ids("meaning", "plan-wish-shadowed"), ["plan-02"]);
  assert.deepEqual(ids("meaning", "plan-wish-shadowed-differs"), ["plan-02"]);
  assert.deepEqual(ids("meaning", "plan-wish-too-long"), ["plan-05"]);
  assert.deepEqual(ids("meaning", "programme-now-mandatory"), ["stu-02"]);
  assert.deepEqual(ids("meaning", "mistake-technical"), ["stu-01#0"]);
  assert.deepEqual(ids("meaning", "synonym-skills"), ["stu-01"]);

  // Shapes, links and privacy.
  assert.deepEqual(Object.keys(r.shape).sort(), [
    "lessons.debrief", "lessons.debriefTranscript", "lessons.interruptions", "lessons.transcript", "students.profile", "students.skills",
  ]);
  assert.deepEqual(r.integrity, { "orphan-lesson": { count: 1, ids: ["les-bad-shape"] } });
  assert.deepEqual(r.privacy, {});
  // Nothing in a pre-wave-1 folder is lost by going back to the version it came from.
  assert.deepEqual(r.rollback, {});
});

test("records made by the new version are counted for a rollback", async () => {
  const dir = await copy();
  const stu03 = await readJson(dir, "students", "stu-03");
  await writeFile(path.join(dir, "students", "stu-03.json"), JSON.stringify({ ...stu03, profile: { interests: "trains" } }));
  const group = await readJson(dir, "groups", "group-01");
  await writeFile(path.join(dir, "groups", "group-01.json"), JSON.stringify({ ...group, membership: [{ studentId: "stu-02", from: NOW }] }));
  const r = await checkData(dir, { now: NOW });
  assert.deepEqual(r.rollback["rollback-profile-fields"]?.ids, ["stu-03"]);
  assert.deepEqual(r.rollback["rollback-group-membership"]?.ids, ["group-01"]);
});

test("the checker never writes", async () => {
  const dir = await copy();
  const before = await snapshot(dir);
  await checkData(dir, { now: NOW });
  assert.deepEqual(await snapshot(dir), before);
});

test("the report names no learner and quotes no text", async () => {
  const dir = await copy();
  const text = formatReport(await checkData(dir, { now: NOW }), { all: true }) + JSON.stringify(await checkData(dir, { now: NOW }));
  for (const words of ["Fictional", "phonics", "Story understanding", "Animal names", "speaking practice", "example.test", "went", "robots", "not json"]) {
    assert.equal(text.toLowerCase().includes(words.toLowerCase()), false, `the report contains "${words}"`);
  }
});

test("a lesson design naming an objective that is not there is flagged", async () => {
  const dir = await copy();
  const plan = await readJson(dir, "plans", "plan-01");
  plan.cards[0].blueprint = {
    version: 1, minutes: 45, approach: "Short games", skills: [], prerequisites: [], madeAt: NOW,
    objectives: [{ id: "o1", text: "Name five animals" }],
    activities: [{ id: "a1", type: "game", title: "Animal game", minutes: 10, objectives: ["o9"], instructions: "Play", materials: [] }],
  };
  await writeFile(path.join(dir, "plans", "plan-01.json"), JSON.stringify(plan));
  const r = await checkData(dir, { now: NOW });
  assert.deepEqual(r.integrity["blueprint-bad-ref"]?.ids, ["plan-01/card-011"]);
  assert.equal(r.failures.length, 2, "the design itself still reads");
});

// ------------------------------------------------------------------ the migration

test("dry run: says what it would change and writes nothing", async () => {
  const dir = await copy();
  const before = await snapshot(dir);
  const planned = planWishMigration(await loadData(dir));
  assert.deepEqual(planned.changes, [
    { studentId: "stu-01", wish: "More speaking practice, please", planIds: ["plan-01"] },
    { studentId: "stu-10", wish: "Reading at home every week", planIds: ["plan-09"] },
    { studentId: "stu-11", wish: "Reading at home every week", planIds: ["plan-09"] },
  ]);
  assert.deepEqual(
    Object.fromEntries(planned.held.map((h) => [h.planId, h.why])),
    {
      "plan-02": "not read any more: a child on the plan has the parents' requirement on the profile",
      "plan-03": "no active learner on the plan",
      "plan-04": "an adult learner: no parents to want anything",
      "plan-05": "longer than the profile allows (200 characters); never cut",
      "plan-06": "a child on it has a different wish on another plan",
      "plan-07": "a child on it has a different wish on another plan",
      "plan-08": "archived plan: its wish is not read",
    },
  );
  assert.deepEqual(await snapshot(dir), before);
});

test("apply: profiles get the wish, plans keep theirs, originals backed up", async () => {
  const dir = await copy();
  const originals = Object.fromEntries(
    await Promise.all(["stu-01", "stu-10", "stu-11"].map(async (id) => [id, await readFile(path.join(dir, "students", `${id}.json`), "utf8")])),
  );
  const plansBefore = await readFile(path.join(dir, "plans", "plan-09.json"), "utf8");
  const data = await loadData(dir);
  const result = await applyWishMigration(data, planWishMigration(data), { now: NOW });

  assert.deepEqual(result.written, ["stu-01", "stu-10", "stu-11"]);
  assert.deepEqual(result.skipped, []);
  const stu01 = await readJson(dir, "students", "stu-01");
  assert.equal(stu01.profile.parentWish, "More speaking practice, please");
  // Nothing else on the profile moved, and the tutor's stamp was not invented.
  assert.deepEqual({ ...stu01.profile, parentWish: undefined }, { ...JSON.parse(originals["stu-01"]).profile, parentWish: undefined });
  assert.equal(stu01.profile.changed, undefined);
  assert.equal((await readJson(dir, "students", "stu-11")).profile.parentWish, "Reading at home every week");
  // The plan is not touched, and the app now reads the profile's wish instead of the plan's.
  assert.equal(await readFile(path.join(dir, "plans", "plan-09.json"), "utf8"), plansBefore);
  const after = await loadData(dir);
  const plan09 = after.records.plans.get("plan-09");
  assert.equal(legacyPlanWishes(plan09.parentWishes, ["stu-10", "stu-11"].map((id) => after.records.students.get(id).profile)), undefined);
  // Held-back learners are untouched.
  assert.equal((await readJson(dir, "students", "stu-07")).profile.parentWish, undefined);
  assert.equal((await readJson(dir, "students", "stu-08")).profile.parentWish, undefined);

  // Backups: the original bytes of every changed file, and a manifest of ids and hashes.
  for (const [id, text] of Object.entries(originals)) {
    assert.equal(await readFile(path.join(result.backupDir, "students", `${id}.json`), "utf8"), text);
  }
  const manifest = JSON.parse(await readFile(path.join(result.backupDir, "manifest.json"), "utf8"));
  assert.equal(manifest.migration, MIGRATION);
  assert.deepEqual(manifest.files.map((f) => f.id), ["stu-01", "stu-10", "stu-11"]);
  assert.equal(JSON.stringify(manifest).includes("Reading at home"), false, "the manifest holds no wish text");
  const audit = (await readFile(path.join(dir, "audit", "migrations.jsonl"), "utf8")).trim().split("\n").map((l) => JSON.parse(l));
  assert.deepEqual(audit.map((a) => a.event), ["started", "finished"]);
  assert.equal(audit[1].written, 3);
  assert.equal(JSON.stringify(audit).includes("stu-"), false, "the log holds no ids");

  // The app's readers still read everything after the change.
  const report = await checkData(dir, { now: NOW });
  assert.deepEqual(report.failures.map((f) => f.id), ["broken-json", "stu-odd"]);
  assert.deepEqual(report.legacy["plan-wish-in-effect"].ids, ["plan-03", "plan-04", "plan-05", "plan-06", "plan-07"]);
});

test("idempotent: a second run finds nothing and makes no backup", async () => {
  const dir = await copy();
  const first = await loadData(dir);
  await applyWishMigration(first, planWishMigration(first), { now: NOW });
  const between = await snapshot(dir);

  const again = await loadData(dir);
  const planned = planWishMigration(again, await priorWrites(dir));
  assert.deepEqual(planned.changes, []);
  const result = await applyWishMigration(again, planned, { now: "2026-11-30T13:00:00.000Z" });
  assert.equal(result.backupDir, null);
  assert.deepEqual(await snapshot(dir), between);
});

test("a record changed after it was read is skipped, and the next run picks it up", async () => {
  const dir = await copy();
  const data = await loadData(dir);
  const planned = planWishMigration(data);
  // A tutor saves stu-10 between the plan and the write.
  const stu10 = await readJson(dir, "students", "stu-10");
  await writeFile(path.join(dir, "students", "stu-10.json"), JSON.stringify({ ...stu10, gameStyle: "ocean" }, null, 2));

  const result = await applyWishMigration(data, planned, { now: NOW });
  assert.deepEqual(result.written, ["stu-01", "stu-11"]);
  assert.deepEqual(result.skipped, [{ studentId: "stu-10", why: "changed since it was read: run again" }]);
  assert.equal((await readJson(dir, "students", "stu-10")).gameStyle, "ocean");

  // stu-11 has the wish now, so the app no longer reads plan-09's for the group:
  // the next run must finish the plan for stu-10, knowing from the manifest it began it.
  const next = await loadData(dir);
  assert.deepEqual(planWishMigration(next).changes, [], "without the earlier run's record, nothing is guessed");
  const rerun = await applyWishMigration(next, planWishMigration(next, await priorWrites(dir)), { now: "2026-11-30T13:00:00.000Z" });
  assert.deepEqual(rerun.written, ["stu-10"]);
  const stu10After = await readJson(dir, "students", "stu-10");
  assert.equal(stu10After.gameStyle, "ocean", "the tutor's save is kept");
  assert.equal(stu10After.profile.parentWish, "Reading at home every week");
});

test("an interrupted run is finished by the next one, without repeating anything", async () => {
  const dir = await copy();
  const data = await loadData(dir);
  const planned = planWishMigration(data);
  // As if the run stopped after its first group member: logged as started, never finished.
  const stopped = { changes: planned.changes.filter((c) => c.studentId === "stu-10"), held: [] };
  await applyWishMigration(data, stopped, { now: NOW });

  const next = await loadData(dir);
  const resumed = planWishMigration(next, await priorWrites(dir));
  assert.deepEqual(resumed.changes.map((c) => c.studentId), ["stu-01", "stu-11"]);
  const result = await applyWishMigration(next, resumed, { now: "2026-11-30T13:00:00.000Z" });
  assert.deepEqual(result.written, ["stu-01", "stu-11"]);
  for (const id of ["stu-10", "stu-11"]) assert.equal((await readJson(dir, "students", id)).profile.parentWish, "Reading at home every week");

  const last = await loadData(dir);
  assert.deepEqual(planWishMigration(last, await priorWrites(dir)).changes, []);
});

test("a tutor's own matching wish on one child is not taken as a half-done run", async () => {
  const dir = await copy();
  const stu10 = await readJson(dir, "students", "stu-10");
  await writeFile(path.join(dir, "students", "stu-10.json"), JSON.stringify({ ...stu10, profile: { ...stu10.profile, parentWish: "Reading at home every week" } }, null, 2));
  const data = await loadData(dir);
  const planned = planWishMigration(data, await priorWrites(dir));
  assert.equal(planned.changes.some((c) => c.studentId === "stu-11"), false);
  assert.match(planned.held.find((h) => h.planId === "plan-09").why, /not read any more/);
});

test("restore puts back only files the migration left as they were", async () => {
  const dir = await copy();
  const original01 = await readFile(path.join(dir, "students", "stu-01.json"), "utf8");
  const original11 = await readFile(path.join(dir, "students", "stu-11.json"), "utf8");
  const data = await loadData(dir);
  const { backupDir } = await applyWishMigration(data, planWishMigration(data), { now: NOW });
  // Later, a tutor edits stu-10: restoring must not undo that.
  const stu10 = await readJson(dir, "students", "stu-10");
  await writeFile(path.join(dir, "students", "stu-10.json"), JSON.stringify({ ...stu10, gameStyle: "ocean" }, null, 2));

  const dry = await restoreWishMigration(dir, backupDir);
  assert.deepEqual(dry.restore, ["stu-01", "stu-11"]);
  assert.deepEqual(dry.byHand.map((b) => b.id), ["stu-10"]);
  assert.notEqual(await readFile(path.join(dir, "students", "stu-01.json"), "utf8"), original01, "a dry run writes nothing");

  await restoreWishMigration(dir, backupDir, { apply: true });
  assert.equal(await readFile(path.join(dir, "students", "stu-01.json"), "utf8"), original01);
  assert.equal(await readFile(path.join(dir, "students", "stu-11.json"), "utf8"), original11);
  assert.equal((await readJson(dir, "students", "stu-10")).gameStyle, "ocean");

  const twice = await restoreWishMigration(dir, backupDir, { apply: true });
  assert.deepEqual(twice.restore, []);
  assert.deepEqual(twice.already, ["stu-01", "stu-11"]);
});

test("a backup folder already in use is refused before anything is written", async () => {
  const dir = await copy();
  const used = await mkdtemp(path.join(tmpdir(), "aloudli-backup-"));
  made.push(used);
  await writeFile(path.join(used, "manifest.json"), "{}");
  const before = await snapshot(dir);
  const data = await loadData(dir);
  await assert.rejects(applyWishMigration(data, planWishMigration(data), { now: NOW, backupDir: used }), /not empty/);
  assert.deepEqual(await snapshot(dir), before);
});
