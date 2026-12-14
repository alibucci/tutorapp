/**
 * FF-008 finding materials: fictional records only.
 *
 * The store writes under process.cwd()/data, so the temp folder is entered
 * before the app modules are imported. Covered: own resources are found by
 * their text and their details with the reason that actually matched; a book
 * held as details only is never said to be read; archived, deleted and older
 * revisions are left out; another tutor's resources and lessons never appear,
 * and an agency share appears only while it is shared; a learner's own
 * resource counts only for that learner; lessons come with their level and
 * the tutor's mark; the next planned lesson is the target to attach to.
 *
 * Run with: node --import ./scripts/ts-resolve.mjs --test scripts/resourceDiscovery.test.mjs
 */
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, test } from "node:test";

const ROOT = mkdtempSync(path.join(tmpdir(), "aloudli-discovery-"));
process.chdir(ROOT);
process.env.LEARNING_TUTORS = "*";
process.env.LESSON_PLANS_TUTORS = "*";

const store = await import("../src/lib/store.ts");
const { attachTutorToAgency, createAgencyAs } = await import("../src/lib/agency.ts");
const { shareResourceWithAgency, unshareResourceAs } = await import("../src/lib/agencyResources.ts");
const resources = await import("../src/lib/resources.ts");
const { discoverMaterials, discoverTerms, learnerContext, nextLessonOf } = await import("../src/lib/resourceDiscovery.ts");
const { TENANT_DOORS } = await import("../src/lib/tenantDoors.ts");

const SUPER = { role: "admin", id: "superadmin", name: "Administrator" };
let seq = 0;

async function makeTutor(name = "Tutor") {
  seq += 1;
  return store.createTutor({ email: `discover${seq}@example.test`, name: `${name} ${seq}`, passwordHash: "test-hash" });
}

async function addText(tutorId, title, text, extra = {}) {
  const added = await resources.addResource({
    tutorId,
    bytes: new Uint8Array(Buffer.from(text)),
    name: `${title.toLowerCase().replace(/\W+/g, "-")}-${++seq}.txt`,
    meta: { title, kind: "worksheet" },
    scope: { kind: "tutor", id: tutorId },
    rightsConfirmed: true,
    ...extra,
  });
  assert.equal(added.ok, true, `${title} was stored`);
  return added.resource;
}

function card(fields) {
  return {
    id: `card-${++seq}`,
    topic: "Farm animals",
    words: ["cow", "hen"],
    goal: "Say what farm animals can do",
    source: "tutor",
    status: "planned",
    updatedAt: new Date().toISOString(),
    ...fields,
  };
}

const written = (n = 6) => ({ slides: Array.from({ length: n }, (_, i) => ({ title: `Slide ${i + 1}` })), builtAt: new Date().toISOString() });

afterEach(() => {
  delete process.env.AGENCY_TENANTS;
});

test("own resources are found by text and details, with the reason that matched", async () => {
  const tutor = await makeTutor();
  const farm = await addText(tutor.id, "Farm Friends", "Unit 3: Farm animals\nA cow says moo. A hen lays eggs. A duck swims on the pond.");
  await addText(tutor.id, "Space Trip", "Planets and stars. The moon goes round the earth.");
  const found = await discoverMaterials(tutor.id, { text: "hen and duck" });
  assert.deepEqual(found.query, ["hen", "duck"]);
  assert.equal(found.resources.length, 1, "only the resource that matches");
  const hit = found.resources[0];
  assert.equal(hit.id, farm.id);
  assert.equal(hit.access, "own");
  assert.equal(hit.read, true);
  assert.match(hit.why, /text has hen and duck/);
  assert.ok(hit.place, "says where the match is");

  const byTitle = await discoverMaterials(tutor.id, { text: "farm" });
  assert.match(byTitle.resources[0].why, /title or details mention farm/);
  const typed = await discoverMaterials(tutor.id, { text: "Farm Animals" });
  assert.match(typed.resources[0].why, /text also has farm and animals\./, "the reason uses the words as typed");
  assert.deepEqual((await discoverMaterials(tutor.id, { text: "the and of" })).query, [], "common words alone search nothing");
});

test("a book held as details only is never said to be read; archived, deleted and old revisions stay out", async () => {
  const tutor = await makeTutor();
  const book = await resources.addMetadataResource({
    tutorId: tutor.id,
    sourceKind: "book",
    meta: { title: "Jungle Animals Reader", kind: "textbook" },
    book: { author: "A. Writer" },
    scope: { kind: "tutor", id: tutor.id },
    rightsConfirmed: true,
  });
  assert.equal(book.ok, true);
  const hit = (await discoverMaterials(tutor.id, { text: "jungle animals" })).resources.find((r) => r.id === book.resource.id);
  assert.ok(hit);
  assert.equal(hit.read, false);
  assert.match(hit.why, /details only, not read/);
  assert.doesNotMatch(hit.why, /text has/);

  const v1 = await addText(tutor.id, "Rainforest Words", "Rainforest: parrot, monkey, frog.");
  const v2 = await resources.addResource({
    tutorId: tutor.id,
    bytes: new Uint8Array(Buffer.from("Rainforest: parrot, monkey, frog, sloth.")),
    name: "rainforest-2.txt",
    meta: { title: "Rainforest Words", kind: "worksheet", edition: "2nd" },
    scope: { kind: "tutor", id: tutor.id },
    rightsConfirmed: true,
    replaces: v1.id,
  });
  assert.equal(v2.ok, true);
  let ids = (await discoverMaterials(tutor.id, { text: "parrot" })).resources.map((r) => r.id);
  assert.deepEqual(ids, [v2.resource.id], "only the newest revision");

  await store.updateResource(v2.resource.id, { archivedAt: new Date().toISOString() });
  ids = (await discoverMaterials(tutor.id, { text: "parrot" })).resources.map((r) => r.id);
  assert.ok(!ids.includes(v2.resource.id), "an archived one is not offered");

  const gone = await addText(tutor.id, "Desert Words", "Desert: camel, cactus.");
  await store.updateResource(gone.id, { deletedAt: new Date().toISOString() });
  assert.equal((await discoverMaterials(tutor.id, { text: "camel" })).resources.length, 0, "a deleted one is gone");
});

test("another tutor's resources and lessons never appear; an agency share only while shared", async () => {
  process.env.AGENCY_TENANTS = "1";
  const created = await createAgencyAs(SUPER, "Discovery Agency");
  const agency = created.agency;
  const owner = (await attachTutorToAgency(SUPER, agency.id, (await makeTutor("Owner")).id, "member")).tutor;
  const peer = (await attachTutorToAgency(SUPER, agency.id, (await makeTutor("Peer")).id, "member")).tutor;
  const outsider = await makeTutor("Outsider");
  const r = await addText(owner.id, "Ocean Animals", "Ocean: whale, shark, octopus.");
  const student = await store.createStudent("Fictional Learner", owner.id);
  const plan = await store.createPlan({ tutorId: owner.id, studentId: student.id, durationMinutes: 45 });
  await store.updatePlan(plan.id, { cards: [card({ topic: "Ocean animals", words: ["whale"], status: "done", materials: written() })] });

  assert.equal((await discoverMaterials(peer.id, { text: "whale" })).resources.length, 0, "not shared yet");
  assert.equal((await discoverMaterials(outsider.id, { text: "whale" })).lessons.length, 0, "never another tutor's lessons");

  const shared = await shareResourceWithAgency({ role: "tutor", id: owner.id, name: owner.name }, r.id);
  assert.ok("resource" in shared);
  const seen = await discoverMaterials(peer.id, { text: "whale" });
  assert.equal(seen.resources.length, 1);
  assert.equal(seen.resources[0].access, "shared");
  assert.equal(seen.lessons.length, 0, "a share is the resource, never the owner's lessons");
  assert.equal((await discoverMaterials(outsider.id, { text: "whale" })).resources.length, 0, "outside the agency: nothing");

  await unshareResourceAs({ role: "tutor", id: owner.id, name: owner.name }, r.id);
  assert.equal((await discoverMaterials(peer.id, { text: "whale" })).resources.length, 0, "revoked: gone");
  assert.equal(await learnerContext(peer.id, student.id), null, "another tutor's learner is not found");
});

test("a learner's own resource counts only for that learner; lessons carry level and mark; the next lesson is the target", async () => {
  const tutor = await makeTutor();
  const a = await store.createStudent("Learner A", tutor.id);
  const b = await store.createStudent("Learner B", tutor.id);
  await store.updateStudent(a.id, { profile: { level: "beginner", age: 8 } });
  const onlyA = await addText(tutor.id, "Pets for A", "Pets: cat, dog, rabbit.", { scope: { kind: "student", id: a.id } });
  const plan = await store.createPlan({ tutorId: tutor.id, studentId: a.id, durationMinutes: 45 });
  const done = card({ topic: "Pets at home", words: ["cat", "dog"], status: "done", materials: written(), audience: { ages: [8], level: "intermediate" }, mark: "worked" });
  const next = card({ topic: "My pet", words: ["rabbit"] });
  await store.updatePlan(plan.id, { cards: [done, next] });

  const ctxA = await learnerContext(tutor.id, a.id);
  assert.equal(ctxA.level, "beginner");
  assert.deepEqual(ctxA.next && { planId: ctxA.next.planId, cardId: ctxA.next.cardId }, { planId: plan.id, cardId: next.id });
  const forA = await discoverMaterials(tutor.id, { text: "pets cat", level: ctxA.level, scope: ctxA.scope });
  assert.deepEqual(forA.resources.map((r) => r.id), [onlyA.id]);
  const ctxB = await learnerContext(tutor.id, b.id);
  assert.equal(ctxB.next, undefined, "no plan: nothing to attach to");
  assert.equal((await discoverMaterials(tutor.id, { text: "cat", scope: ctxB.scope })).resources.length, 0, "not offered for another learner");

  const lesson = forA.lessons[0];
  assert.equal(lesson.cardId, done.id);
  assert.match(lesson.why, /topic is Pets at home; it teaches cat/);
  assert.match(lesson.why, /written for Intermediate/);
  assert.match(lesson.why, /marked it as having worked/);
  assert.equal(forA.lessons.some((l) => l.cardId === next.id), false, "a lesson without slides is not offered");

  assert.equal(nextLessonOf([{ ...plan, cards: [done, next], archivedAt: new Date().toISOString() }], a.id), undefined, "an archived plan is not a target");
});

test("the discover route is in the tenant inventory and the query is bounded", () => {
  assert.ok(TENANT_DOORS.some((d) => d.file.endsWith("api/resources/discover/route.ts")));
  assert.ok(TENANT_DOORS.some((d) => d.file.endsWith("(tutor)/resources/[id]/page.tsx")));
  assert.ok(discoverTerms("word ".repeat(500)).length <= 24);
});
