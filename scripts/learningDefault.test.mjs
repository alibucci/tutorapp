/**
 * FF-009: continuous learning as part of the product. The core (memory,
 * brief, suggestions, Smart Review by hand, the family's practice, the
 * per-learner Automatic Smart Reviews) opens to LEARNING_TUTORS and to
 * LEARNING_CORE_TUTORS; the pilot report and internal analytics stay on
 * LEARNING_TUTORS alone. Unset, nothing changes. Opening the core never
 * turns on scheduled practice for a learner. Fictional records only.
 */
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

const REPO = process.cwd();
const ROOT = mkdtempSync(path.join(tmpdir(), "aloudli-learning-default-"));
process.chdir(ROOT);

const store = await import("../src/lib/store.ts");
const lists = await import("../src/lib/tutorList.ts");
const { runSchedule } = await import("../src/lib/scheduler.ts");

const pilot = await store.createTutor({ email: "pilot@example.test", name: "Pilot", passwordHash: "x" });
const plain = await store.createTutor({ email: "plain@example.test", name: "Plain", passwordHash: "x" });

test("unset, the core is exactly the pilot", async () => {
  process.env.LEARNING_TUTORS = pilot.id;
  delete process.env.LEARNING_CORE_TUTORS;
  assert.equal(await lists.learningCoreOpenTo(pilot.id), true);
  assert.equal(await lists.learningCoreOpenTo(plain.id), false);
});

test("LEARNING_CORE_TUTORS opens the core, never the pilot", async () => {
  process.env.LEARNING_TUTORS = pilot.id;
  process.env.LEARNING_CORE_TUTORS = "*";
  assert.equal(await lists.learningCoreOpenTo(plain.id), true);
  assert.equal(await lists.learningOpenTo(plain.id), false, "the pilot report stays closed");
  process.env.LEARNING_CORE_TUTORS = "plain@example.test";
  assert.equal(await lists.learningCoreOpenTo(plain.id), true, "by email too");
  process.env.COPILOT_TUTORS = plain.id;
  assert.equal(await lists.copilotIntelligenceOpenTo(plain.id), true, "the copilot reads the evidence it may see");
  delete process.env.COPILOT_TUTORS;
});

test("opening the core does not make practice for a learner nobody scheduled", async () => {
  process.env.LEARNING_CORE_TUTORS = "*";
  const kid = await store.createStudent("Juniper Wexley", plain.id);
  assert.equal(await runSchedule(kid.id), null, "no schedule, nothing made");
  assert.equal((await store.listLessons(kid.id)).length, 0);
});

test("the pilot report and the internal analytics keep the pilot gate", () => {
  for (const file of [
    "src/app/(tutor)/student/[id]/pilot/page.tsx",
    "src/app/api/students/[id]/pilot/route.ts",
    "src/app/(admin)/admin/learning/page.tsx",
  ]) {
    const src = readFileSync(path.join(REPO, file), "utf8");
    assert.match(src, /\blearningOpenTo\(/, `${file} stays on the pilot`);
    assert.doesNotMatch(src, /learningCoreOpenTo/, `${file} is not opened by the core`);
  }
  const card = readFileSync(path.join(REPO, "src/components/LearningOverviewCard.tsx"), "utf8");
  assert.match(card, /\{pilot && \(/, "the pilot report link shows only on the pilot");
});
