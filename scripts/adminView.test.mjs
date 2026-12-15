/**
 * Admin V2 (screens 26 and 29): the directory's search, filters, sort and
 * pages, pseudonymous learners, read-only feature access, partner counts and
 * the workspace links' host check. Pure functions over fictional records.
 *
 * Run with `npm test`.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  adminDestinations,
  countByPartner,
  directory,
  featureAccess,
  listedHow,
  PAGE_SIZE,
  pseudonym,
  readDirectoryQuery,
  readTutorSection,
  tutorRows,
} from "../src/lib/adminView.ts";
import { workspaceLinks } from "../src/lib/workspaceLinks.ts";

const NOW = Date.parse("2026-12-15T12:00:00Z");
const DAY = 86_400_000;
const iso = (ms) => new Date(ms).toISOString();

const row = (over) => ({ id: "t", name: "T", email: "t@example.test", active: true, setup: null, agency: null, students: 0, lessons30: 0, lastLessonAt: null, ...over });

test("five destinations, home first", () => {
  assert.deepEqual(
    adminDestinations().map((d) => d.href),
    ["/admin", "/admin/learning", "/admin/usage", "/admin/partnerships", "/admin/billing"],
  );
});

test("directory query: unknown values fall back, page is bounded, search is trimmed", () => {
  assert.deepEqual(readDirectoryQuery({}), { q: "", status: "all", sort: "name", page: 1 });
  assert.deepEqual(readDirectoryQuery({ status: "nope", sort: "x", page: "-4", q: "  Ann " }), { q: "Ann", status: "all", sort: "name", page: 1 });
  assert.equal(readDirectoryQuery({ page: "99999" }).page, 1000);
  assert.equal(readDirectoryQuery({ q: "x".repeat(200) }).q.length, 80);
});

test("directory: search over name, login and agency; status filters", () => {
  const rows = [
    row({ id: "a", name: "Anna Fictional", email: "anna@example.test" }),
    row({ id: "b", name: "Boris Sample", email: "b@example.test", setup: "waiting for password", agency: "Maple Agency" }),
    row({ id: "c", name: "Chen Demo", email: "c@example.test", active: false }),
  ];
  const ids = (q) => directory(rows, { ...readDirectoryQuery({}), ...q }).rows.map((r) => r.id);
  assert.deepEqual(ids({ q: "maple" }), ["b"]);
  assert.deepEqual(ids({ q: "ANNA@" }), ["a"]);
  assert.deepEqual(ids({ status: "active" }), ["a"]);
  assert.deepEqual(ids({ status: "setup" }), ["b"]);
  assert.deepEqual(ids({ status: "suspended" }), ["c"]);
});

test("directory: sorts by learners and by latest lesson, and pages", () => {
  const rows = Array.from({ length: PAGE_SIZE + 3 }, (_, i) =>
    row({ id: `t${i}`, name: `Tutor ${String(i).padStart(2, "0")}`, students: i % 4, lastLessonAt: i === 7 ? iso(NOW) : null }),
  );
  const q = readDirectoryQuery({});
  assert.equal(directory(rows, { ...q, sort: "recent" }).rows[0].id, "t7");
  assert.equal(directory(rows, { ...q, sort: "students" }).rows[0].students, 3);
  const p2 = directory(rows, { ...q, page: 2 });
  assert.equal(p2.pages, 2);
  assert.equal(p2.rows.length, 3);
  assert.equal(directory(rows, { ...q, page: 9 }).page, 2, "a page past the end shows the last one");
});

test("tutor rows count live learners and taught lessons only", () => {
  const tutors = [{ id: "t1", name: "Anna", email: "anna@example.test", active: true, createdAt: iso(NOW - 90 * DAY), agencyId: "ag1" }];
  const students = [
    { id: "s1", tutorId: "t1", name: "Kid One" },
    { id: "s2", tutorId: "t1", name: "Kid Two", archivedAt: iso(NOW - DAY) },
  ];
  const lessons = [
    { id: "l1", studentId: "s1", createdAt: iso(NOW - 2 * DAY) },
    { id: "l2", studentId: "s1", createdAt: iso(NOW - 40 * DAY) },
    { id: "l3", studentId: "s1", createdAt: iso(NOW - DAY), kind: "practice" },
  ];
  const [r] = tutorRows(tutors, students, lessons, new Map([["ag1", "Maple Agency"]]), NOW);
  assert.equal(r.students, 1);
  assert.equal(r.lessons30, 1);
  assert.equal(r.lastLessonAt, iso(NOW - 2 * DAY));
  assert.equal(r.agency, "Maple Agency");
  assert.equal(r.email, "anna@example.test");
});

test("pseudonyms are stable, carry no name and differ per learner", () => {
  assert.equal(pseudonym("3f9a1c2b-0000"), "Learner 3f9a1c");
  assert.equal(pseudonym("3f9a1c2b-0000"), pseudonym("3f9a1c2b-0000"));
  assert.notEqual(pseudonym("aaaaaa11"), pseudonym("bbbbbb11"));
  assert.equal(readTutorSection("learners"), "learners");
  assert.equal(readTutorSection("../etc"), "overview");
});

test("feature access is read from the lists and explains itself", () => {
  const tutor = { id: "T-1", email: "anna@example.test" };
  assert.equal(listedHow("X", tutor, {}), "unset");
  assert.equal(listedHow("X", tutor, { X: "*" }), "everyone");
  assert.equal(listedHow("X", tutor, { X: "t-1" }), "by id");
  assert.equal(listedHow("X", tutor, { X: " Anna@Example.test ,b@x.test" }), "by login");
  assert.equal(listedHow("X", tutor, { X: "b@x.test" }), "not listed");

  const env = { CHARACTER_TUTORS: "anna@example.test", COPILOT_TUTORS: "*" };
  const access = Object.fromEntries(featureAccess(tutor, env).map((f) => [f.variable, f]));
  assert.equal(access.COPILOT_TUTORS.on, true);
  assert.equal(access.CHARACTER_TUTORS.on, false, "character needs lesson plans too");
  assert.match(access.CHARACTER_TUTORS.reason, /LESSON_PLANS_TUTORS/);
  assert.equal(access.LEARNING_TUTORS.on, false);
  assert.match(access.LEARNING_TUTORS.reason, /empty/);
});

test("partner counts: by partner and state, unattributed only when present", () => {
  const refd = { referral: { partner: "cheerplay", recordedAt: iso(NOW), by: "admin" } };
  const counts = countByPartner([refd, refd, refd, {}], ["trial", "paid", "paused", "waiting"]);
  assert.deepEqual(counts, [
    { partner: "cheerplay", total: 3, trial: 1, paid: 1, unpaid: 1 },
    { partner: "none", total: 1, trial: 0, paid: 0, unpaid: 0 },
  ]);
  assert.deepEqual(countByPartner([], []), [{ partner: "cheerplay", total: 0, trial: 0, paid: 0, unpaid: 0 }]);
});

test("workspace links: only Notion or Google hosts, only known records, bad JSON is no links", () => {
  const raw = JSON.stringify({
    crm: "https://app.notion.com/p/abc",
    tasks: "https://evil.example/p",
    agreement: "http://app.notion.com/p/plain-http",
    unknown: "https://app.notion.com/p/x",
    payments: "https://docs.google.com/spreadsheets/d/1",
  });
  assert.deepEqual(workspaceLinks(raw), { crm: "https://app.notion.com/p/abc", payments: "https://docs.google.com/spreadsheets/d/1" });
  assert.deepEqual(workspaceLinks(""), {});
  const err = console.error;
  console.error = () => {};
  try {
    assert.deepEqual(workspaceLinks("{nope"), {});
  } finally {
    console.error = err;
  }
});
