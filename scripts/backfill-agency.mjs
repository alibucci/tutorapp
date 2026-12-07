#!/usr/bin/env node
/**
 * F17-T02 backfill: create one agency and set `agencyId` on the chosen tutors.
 *
 * DRY RUN BY DEFAULT. Writes only with --apply. Run it on a copy of data,
 * never against real tutors/students, and only when Alibi says the backfill
 * goes ahead (ARCH-F17). Re-running is safe: an active agency with the same
 * name is reused, and a tutor already in an agency is refused rather than
 * moved.
 *
 * Usage:
 *   node scripts/backfill-agency.mjs --name "Example Agency" --tutors id1,tutor@example.test
 *   node scripts/backfill-agency.mjs --name "Example Agency" --tutors id1,tutor@example.test --apply
 *
 * It reads the same data/ folder as the app, so run it from the app root.
 */
import "./ts-resolve.mjs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const store = await import("../src/lib/store.ts");

const USAGE = `Usage:
  node scripts/backfill-agency.mjs --name "Agency name" --tutors <id-or-email,...> [--apply]

Without --apply it prints what it would do and writes nothing.`;

function readArgs(argv) {
  const args = { name: "", tutors: "", apply: false, help: false };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--apply") args.apply = true;
    else if (arg === "--name") args.name = argv[(i += 1)] ?? "";
    else if (arg === "--tutors") args.tutors = argv[(i += 1)] ?? "";
    else if (arg === "--help" || arg === "-h") args.help = true;
    else throw new Error(`Unknown argument: ${arg}`);
  }
  return args;
}

/**
 * Work out the chosen tutors by id or email, refuse anything ambiguous, and
 * create/attach only when `apply` is true. Exported so a test can drive it
 * without a child process; the CLI below is the normal way.
 */
export async function runBackfill({ name, tutors, apply }) {
  const cleanName = String(name ?? "").trim();
  if (!cleanName) throw new Error("--name is required.");
  const wanted = String(tutors ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  if (wanted.length === 0) throw new Error("--tutors needs at least one tutor id or email.");

  const all = await store.listTutors();
  const chosen = [];
  const missing = [];
  for (const key of wanted) {
    const tutor = all.find((t) => t.id === key || t.email.toLowerCase() === key.toLowerCase());
    if (!tutor) missing.push(key);
    else if (!chosen.some((t) => t.id === tutor.id)) chosen.push(tutor);
  }
  if (missing.length > 0) throw new Error(`No tutor found for: ${missing.join(", ")}`);

  const already = chosen.find((t) => t.agencyId);
  if (already) {
    throw new Error(`Tutor ${already.id} already belongs to agency ${already.agencyId}. Detach first.`);
  }

  const existing = (await store.listAgencies()).find((a) => a.name === cleanName);
  if (existing?.archivedAt) {
    throw new Error(`An archived agency is already named "${cleanName}". Choose another name.`);
  }

  if (!apply) {
    return { applied: false, agency: existing ?? null, tutors: chosen, name: cleanName };
  }

  const agency = existing ?? (await store.createAgency(cleanName));
  for (const tutor of chosen) {
    const updated = await store.updateTutor(tutor.id, { agencyId: agency.id });
    if (!updated) throw new Error(`Tutor ${tutor.id} disappeared while the backfill ran.`);
  }
  return { applied: true, agency, tutors: chosen, name: cleanName };
}

const isMain = process.argv[1] !== undefined && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isMain) {
  try {
    const args = readArgs(process.argv.slice(2));
    if (args.help) {
      console.log(USAGE);
    } else {
      const result = await runBackfill(args);
      if (result.applied) {
        console.log(
          `${result.agency === null ? "Created" : "Reused"} agency "${result.agency.name}" (${result.agency.id}).`,
        );
        console.log(`Attached ${result.tutors.length} tutor(s):`);
      } else {
        console.log("Dry run - nothing written.");
        console.log(
          `${result.agency === null ? "Would create" : "Would reuse"} agency "${result.agency?.name ?? result.name}" and attach ${result.tutors.length} tutor(s):`,
        );
      }
      for (const tutor of result.tutors) console.log(`  ${tutor.id}  ${tutor.email}`);
      if (!result.applied) console.log("Run again with --apply to write.");
    }
  } catch (error) {
    console.error(`Backfill failed: ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  }
}
