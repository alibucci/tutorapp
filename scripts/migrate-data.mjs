/**
 * Optional, explicit migration for one legacy overlap (F01-T11): a lesson
 * plan's older "parents' wish" copied onto each child's profile, where the
 * app now keeps it (StudentProfile.parentWish).
 *
 *   node --import ./scripts/ts-resolve.mjs scripts/migrate-data.mjs <data folder>            # dry run: prints, writes nothing
 *   node --import ./scripts/ts-resolve.mjs scripts/migrate-data.mjs <data folder> --apply    # writes, with backups
 *   node --import ./scripts/ts-resolve.mjs scripts/migrate-data.mjs <data folder> --restore <backup folder> [--apply]
 *
 * NOT run against real data without the founders' go-ahead: it is a product
 * change, not only a data one. A plan's wish is read today as an older note,
 * "work it in where it fits", and only by the lesson planner. On the profile
 * it becomes a MANDATORY line for everything written for the child -
 * homework, Smart Review, the parent's message - as if the tutor had typed it
 * there. Nothing needs it: without it, old plans keep being read exactly as
 * they are now (legacyPlanWishes in profile.ts).
 *
 * What it does, and what it leaves alone:
 * - Only a wish the app still reads: an active plan whose children (archived
 *   ones left out, as plans.ts studentsOf does) have no wish of their own.
 * - A plan is copied whole or not at all. Copying to some of its children
 *   would make the app stop reading it for the rest (legacyPlanWishes stops
 *   as soon as one child has a wish), so one child that cannot take it holds
 *   the plan back: an adult (no parents), a wish longer than the profile
 *   allows (never cut), a child with different wishes on two plans, or a
 *   child of another tutor. Every plan held back is listed with why.
 * - The plan's own wish is kept as it is: nothing is deleted. The board
 *   already says the older note is used only while no child has one.
 * - The tutor's "last changed" stamp is not touched: the tutor did not make
 *   this change, and the stamp names accounts only.
 *
 * Safety:
 * - Dry run unless --apply. A second run finds nothing to do (idempotent).
 * - Before a file is written, its original is copied to the backup folder
 *   (default: <data>/migration-backups/<time>), and a manifest records each
 *   file's hash before and after, ids only. A copy of every changed record
 *   lives there until someone deletes it - delete it once the change is
 *   confirmed, or a learner deleted later lingers in it.
 * - Each file is read again just before it is written; if it changed since
 *   the plan was made (a tutor saving at that moment), it is skipped and the
 *   next run picks it up. Stop the app while applying to rule that out.
 * - Writes go beside the file and are renamed over it, as store.ts does, so a
 *   crash leaves the old file or the new one, never half of each. Run again
 *   after an interruption: what was done is not done twice.
 * - --restore puts back the originals, but only of files still exactly as the
 *   migration left them; anything a tutor changed since is listed for a person.
 */
import { createHash, randomBytes } from "node:crypto";
import { appendFile, mkdir, readFile, readdir, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";

import { loadData } from "./check-data.mjs";
import { PARENT_WISH_MAX, hasParent, legacyPlanWishes, readParentWish } from "../src/lib/profile.ts";

export const MIGRATION = "plan-wishes-to-profile";

const sha = (text) => createHash("sha256").update(text).digest("hex");
const norm = (t) => t.trim().toLowerCase().replace(/\s+/g, " ");

/** As store.ts writes: the whole record beside the file, then renamed over it. */
async function writeAtomic(file, text) {
  const tmp = `${file}.${randomBytes(6).toString("hex")}.tmp`;
  await writeFile(tmp, text);
  await rename(tmp, file);
}

/** The record as store.ts writes it, so a migrated file looks like any other. */
const serialise = (value) => JSON.stringify(value, null, 2);

// ---------------------------------------------------------------------------
// The plan: what would change, and what is held back
// ---------------------------------------------------------------------------

/**
 * What earlier runs wrote, by plan: planId -> the learners given its wish.
 * Read from the manifests the audit log points at, so a run that stopped
 * half way (it logs "started" before its first write) is found too.
 */
export async function priorWrites(dataDir) {
  const out = new Map();
  let lines = [];
  try {
    lines = (await readFile(path.join(dataDir, "audit", "migrations.jsonl"), "utf8")).split("\n").filter(Boolean);
  } catch {
    return out; // never run here
  }
  const folders = new Set();
  for (const line of lines) {
    try {
      const entry = JSON.parse(line);
      if (entry.migration === MIGRATION && entry.backup) folders.add(path.resolve(dataDir, entry.backup));
    } catch {
      // A line cut short by a crash says nothing; the manifests do.
    }
  }
  for (const folder of folders) {
    let manifest;
    try {
      manifest = JSON.parse(await readFile(path.join(folder, "manifest.json"), "utf8"));
    } catch {
      continue;
    }
    for (const f of manifest.files ?? []) {
      for (const planId of f.planIds ?? []) out.set(planId, new Set([...(out.get(planId) ?? []), f.id]));
    }
  }
  return out;
}

/**
 * Pure: from loaded records to { changes, held }. `changes` has one entry per
 * learner: the wish, and the plans it comes from. `held` names every plan
 * with a wish that is left alone, and why. `prior` is priorWrites(): what
 * earlier runs of this migration wrote.
 */
export function planWishMigration(data, prior = new Map()) {
  const { students, plans, groups } = data.records;
  const held = [];
  const candidates = [];

  for (const [id, plan] of plans) {
    const raw = typeof plan.parentWishes === "string" ? plan.parentWishes : "";
    if (!raw.trim()) continue;
    if (plan.archivedAt) {
      held.push({ planId: id, why: "archived plan: its wish is not read" });
      continue;
    }
    const group = plan.groupId ? groups.get(plan.groupId) : undefined;
    if (plan.groupId && !group) {
      held.push({ planId: id, why: "its saved group is not there" });
      continue;
    }
    const memberIds = plan.studentId ? [plan.studentId] : group.studentIds ?? [];
    const living = memberIds.map((sid) => students.get(sid)).filter((s) => s && !s.archivedAt);
    if (!living.length) {
      held.push({ planId: id, why: "no active learner on the plan" });
      continue;
    }
    // A group plan an earlier run stopped half way through (interrupted, or a
    // record skipped because it changed): the children that run gave the wish
    // to have it, so the app no longer reads the plan's, and the rest must
    // get it too. Known only from the migration's own manifests, never by
    // matching text: a tutor who typed the same words on one child's profile
    // did not decide anything for the others.
    const own = living.filter((s) => s.profile?.parentWish?.trim());
    const ours = (s) => prior.get(id)?.has(s.id) && norm(s.profile.parentWish) === norm(raw);
    const resuming = own.length > 0 && own.every(ours);
    // Otherwise the same rule the app reads by: once any child has a wish, the plan's is not read.
    if (!resuming && !legacyPlanWishes(plan.parentWishes, living.map((s) => s.profile))) {
      held.push({ planId: id, why: "not read any more: a child on the plan has the parents' requirement on the profile" });
      continue;
    }
    const targets = living.filter((s) => !own.includes(s));
    if (!targets.length) continue; // finished by an earlier run
    const why = [];
    if (raw.trim().length > PARENT_WISH_MAX) why.push(`longer than the profile allows (${PARENT_WISH_MAX} characters); never cut`);
    if (targets.some((s) => !hasParent(s))) why.push("an adult learner: no parents to want anything");
    if (targets.some((s) => s.tutorId !== plan.tutorId)) why.push("a learner of another tutor");
    candidates.push({ planId: id, wish: readParentWish(raw), studentIds: targets.map((s) => s.id), why });
  }

  // A child given different wishes by two plans: which is meant is the tutor's to say.
  const wishesOf = new Map();
  for (const c of candidates) {
    for (const sid of c.studentIds) wishesOf.set(sid, new Set([...(wishesOf.get(sid) ?? []), norm(c.wish ?? "")]));
  }
  for (const c of candidates) {
    if (c.studentIds.some((sid) => wishesOf.get(sid).size > 1)) c.why.push("a child on it has a different wish on another plan");
  }

  // Whole plans only: a child held back on one plan holds back every plan it is on,
  // or copying another plan's wish to it would silence the plan held back.
  let changed = true;
  while (changed) {
    changed = false;
    const blocked = new Set(candidates.filter((c) => c.why.length).flatMap((c) => c.studentIds));
    for (const c of candidates) {
      if (!c.why.length && c.studentIds.some((sid) => blocked.has(sid))) {
        c.why.push("a child on it is held back on another plan");
        changed = true;
      }
    }
  }

  const byStudent = new Map();
  for (const c of candidates) {
    if (c.why.length) {
      held.push({ planId: c.planId, why: c.why.join("; ") });
      continue;
    }
    for (const sid of c.studentIds) {
      const entry = byStudent.get(sid) ?? { studentId: sid, wish: c.wish, planIds: [] };
      entry.planIds.push(c.planId);
      byStudent.set(sid, entry);
    }
  }
  return {
    changes: [...byStudent.values()].sort((a, b) => a.studentId.localeCompare(b.studentId)),
    held: held.sort((a, b) => a.planId.localeCompare(b.planId)),
  };
}

// ---------------------------------------------------------------------------
// Applying, with backups
// ---------------------------------------------------------------------------

/**
 * Write the planned changes. Returns what was written and what was skipped.
 * `data` must be the load the plan was made from: a file whose hash moved
 * since is left for the next run.
 */
export async function applyWishMigration(data, planned, opts = {}) {
  const at = opts.now ?? new Date().toISOString();
  const result = { backupDir: null, written: [], skipped: [] };
  if (!planned.changes.length) return result;

  const backupDir = path.resolve(opts.backupDir ?? path.join(data.dir, "migration-backups", `${MIGRATION}-${at.replace(/[:.]/g, "-")}`));
  // A fresh folder every time: an older run's originals must never be mixed with these.
  await mkdir(backupDir, { recursive: true });
  if ((await readdir(backupDir)).length) throw new Error("The backup folder is not empty: pick a new one.");
  await mkdir(path.join(backupDir, "students"));
  result.backupDir = backupDir;
  const manifest = { migration: MIGRATION, at, dataDir: data.dir, files: [] };
  const saveManifest = () => writeAtomic(path.join(backupDir, "manifest.json"), serialise(manifest));
  await saveManifest();
  // Logged before the first write, so a run that stops half way is still found (priorWrites).
  const log = (line) =>
    appendFile(
      path.join(data.dir, "audit", "migrations.jsonl"),
      `${JSON.stringify({ at, migration: MIGRATION, by: opts.by ?? "script:migrate-data", backup: path.relative(data.dir, backupDir), ...line })}\n`,
    );
  await mkdir(path.join(data.dir, "audit"), { recursive: true });
  await log({ event: "started", planned: planned.changes.length });

  for (const change of planned.changes) {
    const loaded = data.files.students.get(change.studentId);
    if (!loaded) {
      result.skipped.push({ studentId: change.studentId, why: "not loaded" });
      continue;
    }
    // Read again now: a tutor may have saved the record since the plan was made.
    const text = await readFile(loaded.file, "utf8");
    if (sha(text) !== loaded.sha) {
      result.skipped.push({ studentId: change.studentId, why: "changed since it was read: run again" });
      continue;
    }
    const record = JSON.parse(text);
    if (record.profile?.parentWish?.trim()) {
      result.skipped.push({ studentId: change.studentId, why: "already has a wish" });
      continue;
    }
    const next = serialise({ ...record, profile: { ...(record.profile ?? {}), parentWish: change.wish } });
    // The original first, then the manifest saying what is about to change, then the change.
    await writeFile(path.join(backupDir, "students", `${change.studentId}.json`), text);
    const entry = { kind: "students", id: change.studentId, planIds: change.planIds, before: sha(text), after: sha(next) };
    manifest.files.push(entry);
    await saveManifest();
    await writeAtomic(loaded.file, next);
    result.written.push(change.studentId);
  }

  // What ran, when, how many. The ids are in the manifest, never in the log.
  await log({ event: "finished", written: result.written.length });
  return result;
}

/**
 * Put the originals back from a backup folder: only files still exactly as
 * the migration wrote them. Dry run unless `apply`.
 */
export async function restoreWishMigration(dataDir, backupDir, { apply = false } = {}) {
  const manifest = JSON.parse(await readFile(path.join(backupDir, "manifest.json"), "utf8"));
  const out = { restore: [], already: [], byHand: [] };
  for (const f of manifest.files) {
    const file = path.join(dataDir, f.kind, `${f.id}.json`);
    let current = "";
    try {
      current = await readFile(file, "utf8");
    } catch {
      out.byHand.push({ id: f.id, why: "the record is not there any more" });
      continue;
    }
    const now = sha(current);
    if (now === f.before) out.already.push(f.id);
    else if (now === f.after) {
      out.restore.push(f.id);
      if (apply) await writeAtomic(file, await readFile(path.join(backupDir, f.kind, `${f.id}.json`), "utf8"));
    } else out.byHand.push({ id: f.id, why: "changed since the migration: compare with the backup by hand" });
  }
  return out;
}

// ---------------------------------------------------------------------------
// Command line
// ---------------------------------------------------------------------------

async function main() {
  const args = process.argv.slice(2);
  const apply = args.includes("--apply");
  const flag = (name) => {
    const i = args.indexOf(name);
    return i >= 0 ? args[i + 1] : undefined;
  };
  const dir = args.find((a, i) => !a.startsWith("--") && !["--backup-dir", "--restore"].includes(args[i - 1]));
  if (!dir) {
    console.error("Usage: node --import ./scripts/ts-resolve.mjs scripts/migrate-data.mjs <data folder> [--apply] [--backup-dir <folder>] [--restore <backup folder>]");
    process.exit(1);
  }
  const dataDir = path.resolve(dir);

  if (flag("--restore")) {
    const r = await restoreWishMigration(dataDir, path.resolve(flag("--restore")), { apply });
    console.log(`${apply ? "Restored" : "Would restore"}: ${r.restore.length}${r.restore.length ? ` (${r.restore.join(", ")})` : ""}`);
    console.log(`Already as before: ${r.already.length}`);
    console.log(`For a person to look at: ${r.byHand.length}`);
    for (const b of r.byHand) console.log(`  ${b.id}: ${b.why}`);
    if (!apply && r.restore.length) console.log("\nDry run: nothing was written. Add --apply to restore.");
    return;
  }

  const data = await loadData(dataDir);
  const planned = planWishMigration(data, await priorWrites(dataDir));
  console.log(`Migration ${MIGRATION} on ${dataDir}`);
  console.log(`\nLearners whose profile would get the plan's wish: ${planned.changes.length}`);
  for (const c of planned.changes) console.log(`  ${c.studentId}  from ${c.planIds.join(", ")}`);
  console.log(`\nPlans with a wish left as they are: ${planned.held.length}`);
  for (const h of planned.held) console.log(`  ${h.planId}: ${h.why}`);
  if (!apply) {
    console.log("\nDry run: nothing was written. Add --apply to make these changes (founders' go-ahead first).");
    return;
  }
  const result = await applyWishMigration(data, planned, { backupDir: flag("--backup-dir") && path.resolve(flag("--backup-dir")) });
  console.log(`\nWritten: ${result.written.length}`);
  for (const s of result.skipped) console.log(`  skipped ${s.studentId}: ${s.why}`);
  if (result.backupDir) console.log(`Originals and manifest: ${result.backupDir}`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  main().catch((e) => {
    console.error("The migration stopped:", e instanceof Error ? e.message : "unknown error");
    process.exit(1);
  });
}
