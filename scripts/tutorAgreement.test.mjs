/**
 * How often the rules agree with a tutor's judgement (F02-T05 verification).
 *
 * Reads scripts/fixtures/tutor-judged-learners.json - fictional learners,
 * each with the state a tutor would give - runs the real rules (evidence.ts)
 * and reports agreement with every disagreement listed, so the founders can
 * calibrate the thresholds. It does not fail on disagreement: the rules are
 * not tuned to pass it. It fails only if a fixture is malformed or a case
 * stops running.
 *
 * Run alone, with the report printed:
 *   node --import ./scripts/ts-resolve.mjs --test --test-reporter=spec scripts/tutorAgreement.test.mjs
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { RULES_VERSION, assessSkill } from "../src/lib/evidence.ts";
import { LEARNING_STATE_LABEL } from "../src/lib/types.ts";

const fx = JSON.parse(readFileSync(new URL("./fixtures/tutor-judged-learners.json", import.meta.url), "utf8"));
const T0 = Date.UTC(2026, 10, 1, 10);
const at = (day) => new Date(T0 + day * 86_400_000).toISOString();

/** A fixture skill as the record holds it: days become dates. */
function skillOf(c) {
  const s = c.skill;
  const days = (s.evidence ?? []).map((e) => e.day);
  return {
    id: c.id,
    topic: s.topic,
    status: s.status,
    note: "",
    firstSeen: at(Math.min(0, ...days)),
    lastSeen: at(Math.max(0, ...days)),
    lessonIds: s.lessonIds ?? [],
    evidence: (s.evidence ?? []).map(({ day, ...e }) => ({ at: at(day), ...e })),
    mistakes: (s.mistakes ?? []).map(({ day, ...m }) => ({ at: at(day), ...m })),
  };
}

function agreement() {
  const rows = fx.cases.map((c) => {
    const a = assessSkill(skillOf(c), at(c.now));
    const stateAgrees = a.state === c.tutor.state;
    const flagAgrees = c.tutor.uncertain === undefined || c.tutor.uncertain === a.uncertain;
    return { c, a, agrees: stateAgrees && flagAgrees };
  });
  return { rows, agreed: rows.filter((r) => r.agrees).length, total: rows.length };
}

test("every fixture is well formed and fictional", () => {
  const states = Object.keys(LEARNING_STATE_LABEL);
  const ids = new Set();
  for (const c of fx.cases) {
    assert.ok(!ids.has(c.id), `duplicate case ${c.id}`);
    ids.add(c.id);
    assert.ok(states.includes(c.tutor.state), `${c.id}: unknown state ${c.tutor.state}`);
    assert.ok(c.covers && c.story && c.tutor.note, `${c.id}: says what it covers, what happened and why the tutor judged so`);
    // No names anywhere: a fixture learner is a case, not a person.
    assert.equal(JSON.stringify(c).match(/"name"/), null);
  }
  // The cases F02-T05 asks for are all here.
  const covered = fx.cases.map((c) => c.covers).join(" | ");
  for (const need of ["recognition", "skipped", "assisted", "repeated", "no recent", "different individual", "correction", "typo", "alternative", "transcription", "improvement"]) {
    assert.match(covered, new RegExp(need), `no fixture covers "${need}"`);
  }
});

test("agreement with the tutor's judgement, reported (not a pass mark)", (t) => {
  const { rows, agreed, total } = agreement();
  t.diagnostic(`Rules v${RULES_VERSION}: agree with the tutor on ${agreed} of ${total} fixture learners.`);
  for (const { c, a, agrees } of rows) {
    if (agrees) continue;
    t.diagnostic(
      `DISAGREE ${c.id} (${c.covers}): tutor ${c.tutor.state}${c.tutor.uncertain ? " (uncertain)" : ""}, rules ${a.state}${a.uncertain ? " (uncertain)" : ""} - rules: "${a.why}"; tutor: "${c.tutor.note}"`,
    );
  }
  assert.equal(total, fx.cases.length);
});
