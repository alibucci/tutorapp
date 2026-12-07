/**
 * F17-T04 shared curriculum and resources: fictional records only.
 *
 * The store writes under process.cwd()/data, so the temp folder is created and
 * entered BEFORE the app modules are imported - store.ts reads its data
 * directory once, at import time.
 *
 * What is covered: a tutor shares their own resource with their open agency
 * (one record, one file - never a copy); every active tutor of that agency
 * sees and may use it, another agency and a tutor in no agency see nothing;
 * a peer cannot share or revoke it, that agency's admin and the superadmin
 * can revoke it; revocation stops new retrieval but leaves a lesson that
 * already used the resource exactly as it was; a resource for one child or
 * group cannot be shared; the precedence note and the supplement-only rule
 * are asserted directly, so a shared resource never overrides plan or
 * student-specific requirements; and AGENCY_TENANTS off hides and inerts
 * every part of it.
 *
 * Run with: node --import ./scripts/ts-resolve.mjs --test scripts/agencyResources.test.mjs
 */
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, test } from "node:test";

const ROOT = mkdtempSync(path.join(tmpdir(), "aloudli-agency-resources-"));
process.chdir(ROOT);
process.env.LEARNING_TUTORS = "*";
process.env.LESSON_PLANS_TUTORS = "*";

const store = await import("../src/lib/store.ts");
const {
  agencyScopeOf,
  agencyTenantsEnabled,
  attachTutorToAgency,
  createAgencyAs,
} = await import("../src/lib/agency.ts");
const { shareResourceWithAgency, unshareResourceAs } = await import("../src/lib/agencyResources.ts");
const resources = await import("../src/lib/resources.ts");
const { TENANT_DOORS } = await import("../src/lib/tenantDoors.ts");

const SUPER = { role: "admin", id: "superadmin", name: "Administrator" };
const asTutor = (tutor) => ({ role: "tutor", id: tutor.id, name: tutor.name });

let seq = 0;
/** Fictional tutors only: a made-up email and a placeholder hash (no login here). */
async function makeTutor(name = "Tutor") {
  seq += 1;
  return store.createTutor({
    email: `agency-resource${seq}@example.test`,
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

/** A plain-text resource with readable text, so a build can quote it. */
async function makeResource(tutorId, title = "Farm Book") {
  const added = await resources.addResource({
    tutorId,
    bytes: new Uint8Array(Buffer.from("Unit 3: Farm animals\nA cow says moo. A hen lays eggs. A duck swims on the pond.")),
    name: "farm.txt",
    meta: { title, kind: "textbook" },
    scope: { kind: "tutor", id: tutorId },
    rightsConfirmed: true,
  });
  assert.equal(added.ok, true, "the resource was stored");
  return added.resource;
}

/** A plan for one of the tutor's students, with one card (optionally given fields). */
async function makePlan(tutorId, studentId, card = {}) {
  const plan = await store.createPlan({ tutorId, studentId, durationMinutes: 45 });
  const one = {
    id: `card-${++seq}`,
    topic: "Farm animals",
    words: ["cow", "hen"],
    goal: "Say what farm animals can do",
    source: "tutor",
    status: "planned",
    updatedAt: new Date().toISOString(),
    ...card,
  };
  const updated = await store.updatePlan(plan.id, { cards: [one] });
  assert.ok(updated);
  return updated;
}

afterEach(() => {
  delete process.env.AGENCY_TENANTS;
});

// ---------------------------------------------------------------------------
// Sharing and listing
// ---------------------------------------------------------------------------

test("a tutor shares their own resource to their agency: the same record, never a copy", async () => {
  process.env.AGENCY_TENANTS = "1";
  const agency = await makeAgency("Share Agency");
  const owner = await addTutor(agency.id, "Owner", "member");
  const peer = await addTutor(agency.id, "Peer", "member");
  const r = await makeResource(owner.id);

  const shared = await shareResourceWithAgency(asTutor(owner), r.id);
  assert.ok("resource" in shared, "the owner may share it");
  assert.equal(shared.resource.id, r.id, "the same record, not a second one");
  assert.equal(shared.resource.tutorId, owner.id, "the creator stays the owner, for provenance");
  assert.equal(shared.resource.agencyId, agency.id);
  assert.equal(shared.resource.sharedBy, `tutor:${owner.id}`);
  assert.ok(Number.isFinite(Date.parse(shared.resource.sharedAt)));

  // One record and one file: no duplicate, no second store.
  const all = await store.listAllResources();
  assert.equal(all.filter((x) => x.hash === r.hash && !x.deletedAt).length, 1, "no duplicate resource record");
  assert.ok(await store.readResourceFile(shared.resource.fileName), "the original file is still the one served");

  // The owner's list has it once; so does the peer's, from the same record.
  const own = await resources.visibleLibraryOf(owner.id);
  assert.equal(own.filter((x) => x.id === r.id).length, 1);
  const peerOwn = await makeResource(peer.id, "Peer's Own Worksheet");
  const peerList = await resources.visibleLibraryOf(peer.id);
  assert.equal(peerList.filter((x) => x.id === r.id).length, 1, "listed once, not once per owner");
  assert.equal(peerList.find((x) => x.id === r.id).tutorId, owner.id);
  assert.ok(peerList.some((x) => x.id === peerOwn.id), "the peer still sees their own resource too");
  assert.ok(peerList.some((x) => x.id === r.id), "and the one the agency shared with them");

  // It is usable on the peer's plan and only as a shared resource.
  const student = await makeStudent(peer.id, "Peer Child");
  const plan = await makePlan(peer.id, student.id);
  const pool = await resources.agencySharedPool(peer.id);
  const sharedIds = new Set(pool.rows.map((x) => x.id));
  assert.equal(resources.usableByPlan(r, plan, sharedIds), true, "the agency tutor may attach it");
  const offered = await resources.offeredFor(plan);
  assert.ok(offered.some((x) => x.id === r.id), "and it is offered on their card");
});

test("another agency and a tutor in no agency see nothing; a peer cannot share across the tenant", async () => {
  process.env.AGENCY_TENANTS = "1";
  const a = await makeAgency("Tenant A");
  const b = await makeAgency("Tenant B");
  const owner = await addTutor(a.id, "A Owner", "member");
  const peer = await addTutor(a.id, "A Peer", "member");
  const adminB = await addTutor(b.id, "B Admin", "admin");
  const lone = await makeTutor("No Agency");
  const r = await makeResource(owner.id);
  assert.ok("resource" in (await shareResourceWithAgency(asTutor(owner), r.id)));

  assert.ok(!(await resources.visibleLibraryOf(adminB.id)).some((x) => x.id === r.id), "another agency sees nothing");
  assert.ok(!(await resources.visibleLibraryOf(lone.id)).some((x) => x.id === r.id), "the implicit tenant sees nothing");
  assert.deepEqual((await resources.agencySharedPool(adminB.id))?.rows ?? [], [], "another agency's shared pool is empty");
  assert.equal(await resources.agencySharedPool(lone.id), null, "no shared pool without an agency");

  // Sharing is the owner's alone: a peer and another tenant's admin are refused.
  assert.equal((await shareResourceWithAgency(asTutor(peer), r.id)).status, 404, "a peer cannot share another tutor's resource");
  assert.equal((await shareResourceWithAgency(asTutor(adminB), r.id)).status, 404, "another tenant cannot share it");
  assert.equal((await shareResourceWithAgency(SUPER, r.id)).status, 403, "the superadmin has no agency of their own");

  // The peer's plan of another agency is not offered it either.
  const studentB = await makeStudent(adminB.id, "B Child");
  const planB = await makePlan(adminB.id, studentB.id);
  const poolB = await resources.agencySharedPool(adminB.id);
  assert.equal(resources.usableByPlan(r, planB, new Set(poolB?.rows.map((x) => x.id) ?? [])), false);
  assert.ok(!(await resources.offeredFor(planB)).some((x) => x.id === r.id));
});

test("a resource for one child or group stays personal and cannot be shared", async () => {
  process.env.AGENCY_TENANTS = "1";
  const agency = await makeAgency("Personal Agency");
  const owner = await addTutor(agency.id, "Personal Owner", "member");
  const student = await makeStudent(owner.id, "Personal Child");
  const added = await resources.addResource({
    tutorId: owner.id,
    bytes: new Uint8Array(Buffer.from("A worksheet only for this child.")),
    name: "one-child.txt",
    meta: { title: "Only for one child", kind: "worksheet" },
    scope: { kind: "student", id: student.id },
    rightsConfirmed: true,
  });
  assert.equal(added.ok, true);
  const refused = await shareResourceWithAgency(asTutor(owner), added.resource.id);
  assert.equal(refused.status, 409);
  assert.match(refused.error, /stays personal/);
  assert.equal((await store.getResource(added.resource.id)).agencyId, undefined);
});

// ---------------------------------------------------------------------------
// Revocation
// ---------------------------------------------------------------------------

test("an agency admin revokes any shared resource in their agency; a peer and another tenant cannot", async () => {
  process.env.AGENCY_TENANTS = "1";
  const a = await makeAgency("Revoke A");
  const b = await makeAgency("Revoke B");
  const admin = await addTutor(a.id, "Revoke Admin", "admin");
  const owner = await addTutor(a.id, "Revoke Owner", "member");
  const peer = await addTutor(a.id, "Revoke Peer", "member");
  const adminB = await addTutor(b.id, "Revoke B Admin", "admin");
  const student = await makeStudent(peer.id, "Revoke Child");
  const r = await makeResource(owner.id);
  assert.ok("resource" in (await shareResourceWithAgency(asTutor(owner), r.id)));
  assert.ok((await resources.visibleLibraryOf(peer.id)).some((x) => x.id === r.id));

  // A peer member may not revoke another tutor's share; another tenant gets a 404.
  assert.equal((await unshareResourceAs(asTutor(peer), r.id)).status, 403);
  assert.equal((await unshareResourceAs(asTutor(adminB), r.id)).status, 404);

  // That agency's admin may revoke it, and new retrieval stops for the peers.
  const revoked = await unshareResourceAs(asTutor(admin), r.id);
  assert.ok("resource" in revoked);
  assert.equal(revoked.resource.agencyId, undefined);
  assert.equal(revoked.resource.sharedAt, undefined);
  assert.equal(revoked.resource.sharedBy, undefined);
  assert.equal(revoked.resource.tutorId, owner.id, "the owner and provenance are untouched");
  assert.ok(!(await resources.visibleLibraryOf(peer.id)).some((x) => x.id === r.id), "revocation stops new retrieval");
  assert.ok((await resources.visibleLibraryOf(owner.id)).some((x) => x.id === r.id), "the owner keeps their own resource");

  const plan = await makePlan(peer.id, student.id);
  assert.ok(!(await resources.offeredFor(plan)).some((x) => x.id === r.id), "and it is no longer offered");
});

test("the superadmin can revoke any shared resource", async () => {
  process.env.AGENCY_TENANTS = "1";
  const agency = await makeAgency("Super Revoke");
  const owner = await addTutor(agency.id, "Super Owner", "member");
  const peer = await addTutor(agency.id, "Super Peer", "member");
  const r = await makeResource(owner.id);
  assert.ok("resource" in (await shareResourceWithAgency(asTutor(owner), r.id)));
  const revoked = await unshareResourceAs(SUPER, r.id);
  assert.ok("resource" in revoked);
  assert.equal(revoked.resource.agencyId, undefined);
  assert.ok(!(await resources.visibleLibraryOf(peer.id)).some((x) => x.id === r.id));
});

test("revocation stops new retrieval but a lesson that already used the resource keeps its snapshot", async () => {
  process.env.AGENCY_TENANTS = "1";
  const agency = await makeAgency("History Agency");
  const owner = await addTutor(agency.id, "History Owner", "member");
  const reader = await addTutor(agency.id, "History Reader", "member");
  const r = await makeResource(owner.id, "Farm Book");
  assert.ok("resource" in (await shareResourceWithAgency(asTutor(owner), r.id)));

  const student = await makeStudent(reader.id, "History Child");
  // A card that asks for the shared resource as a must-use: the build must still treat it as a supplement.
  const plan = await makePlan(reader.id, student.id, { resources: [{ id: r.id, use: "mandatory" }] });
  const card = plan.cards[0];
  const built = await resources.resourceContext(plan, card);
  assert.ok(built, "the shared resource is part of the build");
  assert.match(built.prompt, /moo/, "its text is quoted for the lesson writer");
  assert.ok(built.references.some((ref) => ref.resourceId === r.id && ref.use === "supplement"), "only ever a supplement");
  assert.equal(built.references.find((ref) => ref.resourceId === r.id).use, "supplement");

  // The lesson that used it, as a build would leave it on the card.
  const snapshot = {
    ...card,
    resources: [{ id: r.id, use: "mandatory" }],
    sources: built.references,
    materials: { slides: [{ id: "s1", title: "Farm animals", blocks: [] }] },
  };
  const saved = await store.updatePlan(plan.id, { cards: [snapshot] });
  assert.ok(saved);
  const before = (await store.getPlan(plan.id)).cards[0];

  // Revoke: the agency scope is cleared, the lesson is not rewritten.
  assert.ok("resource" in (await unshareResourceAs(asTutor(owner), r.id)));
  const after = (await store.getPlan(plan.id)).cards[0];
  assert.deepEqual(after.sources, before.sources, "the lesson's source references are unchanged");
  assert.deepEqual(after.materials, before.materials, "the lesson's own snapshot is unchanged");
  assert.deepEqual(after.resources, before.resources, "the card's attachment is not rewritten either");

  // New retrieval is refused, and a new build no longer receives its text.
  assert.ok(!(await resources.visibleLibraryOf(reader.id)).some((x) => x.id === r.id));
  assert.ok(!(await resources.offeredFor(plan)).some((x) => x.id === r.id));
  const rebuilt = await resources.resourceContext(plan, after);
  assert.ok(rebuilt);
  assert.doesNotMatch(rebuilt.prompt, /moo/, "nothing from the revoked resource is quoted again");
  assert.match(rebuilt.prompt, /no longer available/, "the build says plainly that it is gone");
  assert.ok(rebuilt.references.some((ref) => ref.resourceId === r.id && ref.status === "unavailable"));
});

// ---------------------------------------------------------------------------
// Precedence: a shared resource is additive only
// ---------------------------------------------------------------------------

test("a shared resource cannot override a plan requirement, a mandatory objective or personalization", async () => {
  assert.match(resources.SHARED_RESOURCE_NOTE, /additive suggestion/);
  assert.match(resources.SHARED_RESOURCE_NOTE, /approved mandatory objective/);
  assert.match(resources.SHARED_RESOURCE_NOTE, /personalization/);
  assert.match(resources.SHARED_RESOURCE_NOTE, /never overrides/);

  // However it is asked for, a shared attachment is a supplement: no card-wide
  // mandatory role, no per-activity mandatory role.
  const asked = { id: "shared-1", use: "mandatory", pages: "3-4", blocks: { act1: "mandatory", act2: "excluded" } };
  const asShared = resources.sharedAttachment(asked);
  assert.equal(asShared.use, "supplement");
  assert.equal(asShared.blocks, undefined, "no activity can make it mandatory or excluded");
  assert.equal(asShared.pages, "3-4", "the pages the tutor chose are kept");

  // The plan's own requirements are not touched by attaching a shared resource.
  process.env.AGENCY_TENANTS = "1";
  const agency = await makeAgency("Precedence Agency");
  const owner = await addTutor(agency.id, "Precedence Owner", "member");
  const reader = await addTutor(agency.id, "Precedence Reader", "member");
  const r = await makeResource(owner.id, "Suggested Curriculum");
  assert.ok("resource" in (await shareResourceWithAgency(asTutor(owner), r.id)));
  const student = await makeStudent(reader.id, "Precedence Child");
  const plan = await makePlan(reader.id, student.id, {
    objectiveIds: ["objective-keep"],
    brief: { objectives: ["The student's own requirement"] },
    resources: [{ id: r.id, use: "supplement" }],
  });
  const card = plan.cards[0];
  const planBefore = JSON.stringify({ objectiveIds: card.objectiveIds, brief: card.brief, goal: card.goal });
  await resources.resourceContext(plan, card);
  const planAfter = JSON.stringify({ objectiveIds: card.objectiveIds, brief: card.brief, goal: card.goal });
  assert.equal(planAfter, planBefore, "the plan requirement, objective and personalization are exactly as they were");
});

// ---------------------------------------------------------------------------
// Flag off, and the tenant-door inventory
// ---------------------------------------------------------------------------

test("AGENCY_TENANTS off hides and inerts every shared part", async () => {
  process.env.AGENCY_TENANTS = "1";
  const agency = await makeAgency("Off Agency");
  const owner = await addTutor(agency.id, "Off Owner", "member");
  const peer = await addTutor(agency.id, "Off Peer", "member");
  const r = await makeResource(owner.id);
  assert.ok("resource" in (await shareResourceWithAgency(asTutor(owner), r.id)));
  assert.ok((await resources.visibleLibraryOf(peer.id)).some((x) => x.id === r.id));

  delete process.env.AGENCY_TENANTS;
  assert.equal(agencyTenantsEnabled(), false);
  assert.equal(await agencyScopeOf(peer.id), undefined);
  assert.ok(!(await resources.visibleLibraryOf(peer.id)).some((x) => x.id === r.id), "shared material is hidden while off");
  assert.ok((await resources.visibleLibraryOf(owner.id)).some((x) => x.id === r.id), "the owner's own library is unchanged");
  assert.equal((await shareResourceWithAgency(asTutor(owner), r.id)).status, 404, "sharing is inert");
  assert.equal((await unshareResourceAs(asTutor(owner), r.id)).status, 404, "revoking is inert");
});

test("the share route is declared in the tenant-door inventory with both methods", () => {
  const doors = TENANT_DOORS.filter((door) => door.file === "src/app/api/resources/[id]/share/route.ts");
  assert.deepEqual(doors.flatMap((door) => door.methods).sort(), ["DELETE", "POST"]);
  for (const door of doors) {
    assert.ok(door.policies.length > 0, "each method declares its policy");
    assert.ok(door.guard.trim().length > 0, "and says what guards it");
  }
});
