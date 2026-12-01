/**
 * The AI quality scaffold (F01-T13): the representative cases are all there
 * and fictional, the live script refuses to spend money by accident, and its
 * code checks pass a sound design and fail a poor one. No model is called.
 * Run with `npm test`.
 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { fitTiming } from "../src/lib/blueprint.ts";
import { checkLesson, programmeOf } from "../src/lib/lessonCheck.ts";
import { judge, liveAllowed, loadCases } from "./live-quality.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const { cases } = loadCases();
const byId = Object.fromEntries(cases.map((c) => [c.id, c]));

test("the F03 representative cases are all there, each with code checks and tutor questions", () => {
  for (const id of ["young-beginner", "a2-child", "b1-teen", "adult", "mixed-group", "incomplete-profile", "textbook-constraint", "outline-modification", "invalid-grammar-timing"]) {
    assert.ok(byId[id], `missing case ${id}`);
    assert.ok(Object.keys(byId[id].expect).length > 0, `${id} has no code checks`);
    assert.ok(byId[id].tutor.length > 0, `${id} has no tutor questions`);
  }
});

test("every learner in the cases is fictional", () => {
  for (const c of cases) for (const l of c.learners) assert.match(l.name, / Example$/, `${c.id}: ${l.name}`);
});

test("the live script refuses without --live, and without a key, calling nothing", () => {
  assert.equal(liveAllowed([], { DEEPSEEK_API_KEY: "x" }).ok, false);
  assert.equal(liveAllowed(["--live"], {}).ok, false);
  assert.equal(liveAllowed(["--live"], { DEEPSEEK_API_KEY: "x" }).ok, true);
  const env = { ...process.env };
  delete env.DEEPSEEK_API_KEY;
  for (const args of [[], ["--live"]]) {
    const r = spawnSync(process.execPath, ["--import", "./scripts/ts-resolve.mjs", "scripts/live-quality.mjs", ...args], { cwd: ROOT, env, encoding: "utf8" });
    assert.equal(r.status, 2, r.stderr);
    assert.match(r.stderr, /Not run/);
  }
  const keyOnly = spawnSync(process.execPath, ["--import", "./scripts/ts-resolve.mjs", "scripts/live-quality.mjs"], {
    cwd: ROOT,
    env: { ...env, DEEPSEEK_API_KEY: "not-a-real-key" },
    encoding: "utf8",
  });
  assert.equal(keyOnly.status, 2, "a key alone is not consent");
});

function design(over = {}) {
  return {
    version: 1,
    minutes: 45,
    madeAt: "2026-12-01T10:00:00.000Z",
    approach: "Spoken turns with pictures, then a story she tells alone.",
    objectives: [{ id: "o1", text: "Tell what they did last weekend with went and saw", skill: "Past simple" }],
    skills: ["Past simple"],
    prerequisites: [],
    activities: [
      { id: "a1", type: "conversation", title: "Warm-up", minutes: 8, objectives: ["o1"], instructions: "Ask about the weekend.", materials: [], check: "One sentence with went.", practice: "recall" },
      { id: "a2", type: "storytelling", title: "Picture story", minutes: 20, objectives: ["o1"], instructions: "She tells the story alone.", materials: [], check: "Three past forms.", practice: "application" },
      { id: "a3", type: "role_play", title: "Interview", minutes: 15, objectives: ["o1"], instructions: "She asks about the tutor's weekend.", materials: [], check: "Two questions with did." , practice: "application" },
    ],
    ...over,
  };
}
const checksFor = (c, bp) => checkLesson({ ...c.card, blueprint: bp }, { minutes: c.minutes, programme: programmeOf(c.learners.map((l) => l.profile)) });

test("judge: a sound design for the A2 child passes the code checks", () => {
  const c = byId["a2-child"];
  const bp = design();
  assert.deepEqual(judge(c, { blueprint: bp, checks: checksFor(c, bp) }), []);
});

test("judge: a poor design fails, each fault said", () => {
  const c = byId["a2-child"];
  const bp = design({
    approach: "Rosa loves football.",
    activities: [{ id: "a1", type: "game", title: "Quiz", minutes: 10, objectives: ["o1"], instructions: "Pick the right form.", materials: [], practice: "recognition" }],
  });
  const fails = judge(c, { blueprint: bp, checks: checksFor(c, bp) });
  assert.ok(fails.some((f) => f.startsWith("core minutes")), fails.join("; "));
  assert.ok(fails.some((f) => f.includes("application/recall")), fails.join("; "));
  assert.ok(fails.some((f) => f.includes('"Rosa"')), fails.join("; "));
});

test("judge: the outline change keeps ids and drops what the tutor asked to drop", () => {
  const c = byId["outline-modification"];
  const kept = design({
    minutes: 30,
    activities: [
      { id: "a1", type: "conversation", title: "Weekend warm-up", minutes: 6, objectives: ["o1"], instructions: "Ask.", materials: [], check: "One sentence." },
      { id: "a2", type: "storytelling", title: "Picture story", minutes: 14, objectives: ["o1"], instructions: "Tell.", materials: [], check: "Three forms." },
      { id: "a4", type: "role_play", title: "Weekend interview", minutes: 8, objectives: ["o1"], instructions: "Ask the tutor.", materials: [], check: "Two questions." },
    ],
  });
  assert.deepEqual(judge(c, { blueprint: kept, checks: checksFor(c, kept) }), []);
  const lost = { ...kept, activities: kept.activities.map((a) => (a.id === "a2" ? { ...a, id: "a9" } : a)).concat({ ...kept.activities[0], id: "a5", title: "Past tense bingo", type: "game", minutes: 1 }) };
  const fails = judge(c, { blueprint: lost, checks: checksFor(c, lost) });
  assert.ok(fails.some((f) => f.includes("ids not kept: a2")), fails.join("; "));
  assert.ok(fails.some((f) => f.includes("bingo")), fails.join("; "));
});

test("invalid timing is caught now, by code: 90 minutes planned for 45 is cut and said", () => {
  const c = byId["invalid-grammar-timing"];
  const timing = fitTiming(c.rawTiming.activityMinutes.map((m, i) => ({ minutes: m, title: `activity ${i + 1}` })), c.rawTiming.minutes);
  assert.ok(timing.issues.length > 0);
  assert.ok(timing.activities.reduce((n, a) => n + a.minutes, 0) <= 45);
  assert.deepEqual(judge({ expect: { timingFlagged: true } }, { timing }), []);
});

test("judge: a language check that passes the wrong slides fails; one naming each passes", () => {
  const c = byId["invalid-grammar-timing"];
  const e = { expect: { languageFlagsSlides: c.expect.languageFlagsSlides } };
  assert.ok(judge(e, { review: { ok: true, items: [] } }).length > 0);
  const named = { ok: false, items: [1, 2, 3].map((n) => ({ where: `slide ${n}`, problem: "wrong past form", fix: "went" })) };
  assert.deepEqual(judge(e, { review: named }), []);
});
