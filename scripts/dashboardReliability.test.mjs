/**
 * F14-T05 reliability checks for the tutor dashboard's pure logic: a large
 * roster, mixed groups, no / conflicting / stale evidence, pagination reach,
 * hostile names, deterministic ranking at volume, and links that never point
 * at another child. Synthetic, fictional names only. Latency bounds are
 * generous ceilings to catch accidental quadratic work, not performance
 * targets (those are still deferred). Run with `npm test`.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { ROSTER_PAGE, filterRoster, groupLabel, groupMembers, pageRoster } from "../src/lib/roster.ts";
import { rankSuggestions } from "../src/lib/suggestionRanking.ts";

const T0 = "2026-11-01T10:00:00.000Z";
const N = 5000;
const kids = Array.from({ length: N }, (_, i) => ({ id: `s${i}`, name: `Child ${String(i).padStart(4, "0")} Example` }));
const groups = [
  { id: "g-even", name: "Even", studentIds: kids.filter((_, i) => i % 2 === 0).map((k) => k.id) },
  { id: "g-all", name: "Everyone", studentIds: kids.map((k) => k.id) },
  { id: "g-ghost", name: "Ghosts", studentIds: ["gone1", "gone2"] },
];

const timed = (fn) => {
  const t = performance.now();
  const r = fn();
  return { r, ms: performance.now() - t };
};

test("a 5,000-child roster filters and pages well inside a generous ceiling", () => {
  const f = timed(() => filterRoster(kids, groups, "child 49", "g-even"));
  assert.ok(f.ms < 1500, `filter took ${f.ms}ms`);
  assert.ok(f.r.length > 0 && f.r.every((k) => Number(k.id.slice(1)) % 2 === 0));
  const p = timed(() => pageRoster(kids, 1));
  assert.equal(p.r.shown.length, ROSTER_PAGE);
  assert.equal(p.r.hidden, N - ROSTER_PAGE);
});

test("paging never hides a child from search, and the last page drains to zero hidden", () => {
  const hit = filterRoster(kids, groups, "child 4999", null);
  assert.deepEqual(hit.map((k) => k.id), ["s4999"]);
  const pages = Math.ceil(N / ROSTER_PAGE);
  assert.equal(pageRoster(kids, pages).hidden, 0);
  assert.equal(pageRoster(kids, pages + 10).shown.length, N);
  assert.equal(pageRoster(kids, 0).shown.length, ROSTER_PAGE);
  assert.equal(pageRoster(kids, -3).shown.length, ROSTER_PAGE);
  assert.equal(pageRoster(kids, Number.NaN).shown.length >= 0, true);
});

test("a group of ghosts (archived children) lists them plainly and links nobody", () => {
  const m = groupMembers(groups[2], kids);
  assert.equal(m.length, 2);
  assert.ok(m.every((x) => x.href === null && x.name === "(archived child)"));
  assert.equal(filterRoster(kids, groups, "", "g-ghost").length, 0);
});

test("hostile names are data: searched literally, links built only from ids", () => {
  const odd = [
    { id: "x1", name: "<script>alert(1)</script> Kid" },
    { id: "x2", name: "Regex (.*) [a-z]+ Kid" },
    { id: "x3", name: "" },
  ];
  assert.deepEqual(filterRoster(odd, [], "<script>", null).map((k) => k.id), ["x1"]);
  assert.deepEqual(filterRoster(odd, [], "(.*)", null).map((k) => k.id), ["x2"]);
  assert.equal(filterRoster(odd, [], "", null).length, 3);
  assert.equal(groupLabel("x1", [{ id: "g", name: "A", studentIds: ["x1"] }]), "In group: A");
  for (const m of groupMembers({ studentIds: ["x1", "x2"] }, odd)) assert.match(m.href, /^\/student\/x\d$/);
});

const pending = (id, over = {}) => ({
  id, kind: "interest", key: `interest:${id}`, proposed: "football", reason: "r", basis: "learner",
  source: "lesson_summary", evidence: [{ at: T0, lessonId: "l1", quote: "q" }], state: "pending",
  createdAt: T0, updatedAt: T0, ...over,
});

test("no evidence at all gives an empty, honest list", () => {
  const r = rankSuggestions({ studentId: "s1", queue: { pending: [], dismissed: [] }, steps: [] });
  assert.deepEqual(r, { items: [], stale: 0, dismissed: 0, more: 0 });
});

test("all-stale and all-dismissed evidence is counted, never listed", () => {
  const r = rankSuggestions({
    studentId: "s1",
    queue: { pending: [pending("a", { stale: true }), pending("b", { stale: true })], dismissed: [pending("c", { state: "dismissed" })] },
    steps: [],
  });
  assert.equal(r.items.length, 0);
  assert.equal(r.stale, 2);
  assert.equal(r.dismissed, 1);
});

test("conflicting evidence stays visible as separate items, never merged or averaged", () => {
  const r = rankSuggestions({
    studentId: "s1",
    queue: {
      pending: [
        pending("up", { kind: "level", proposed: "B1", source: "evidence_rules" }),
        pending("down", { kind: "level", proposed: "A2", source: "evidence_rules" }),
      ],
      dismissed: [],
    },
    steps: [],
  });
  assert.equal(r.items.length, 2);
  assert.deepEqual(r.items.map((i) => i.id), ["suggestion:up", "suggestion:down"]);
  assert.ok(r.items.every((i) => i.uncertainty.length > 0));
});

test("2,000 suggestions rank deterministically, fast, and the limit counts the rest", () => {
  const queue = { pending: Array.from({ length: 2000 }, (_, i) => pending(`p${i}`, i % 3 === 0 ? { kind: "level", proposed: "B1" } : {})), dismissed: [] };
  const a = timed(() => rankSuggestions({ studentId: "s1", queue, steps: [], limit: 5 }));
  const b = rankSuggestions({ studentId: "s1", queue, steps: [], limit: 5 });
  assert.ok(a.ms < 1500, `ranking took ${a.ms}ms`);
  assert.deepEqual(a.r, b);
  assert.equal(a.r.items.length, 5);
  assert.equal(a.r.more, 1995);
  assert.ok(a.r.items.every((i) => i.urgency === 2));
});

test("every link points at the child asked about, including odd ids", () => {
  const id = "s 1/../2?x=1";
  const r = rankSuggestions({ studentId: id, queue: { pending: [pending("a")], dismissed: [] }, steps: [], copilotOpen: true });
  const item = r.items[0];
  assert.ok(item.href.startsWith(`/student/${encodeURIComponent(id)}`));
  assert.ok(!item.href.includes("../"));
  assert.equal(item.copilotHref, `/copilot?student=${encodeURIComponent(id)}`);
  assert.ok(!item.copilotHref.slice("/copilot?student=".length).includes("/"));
});

test("copilot entry is absent unless that pilot is open", () => {
  const r = rankSuggestions({ studentId: "s1", queue: { pending: [pending("a")], dismissed: [] }, steps: [] });
  assert.equal(r.items[0].copilotHref, undefined);
});
