/**
 * How the Pilot page reads a pilot (UI/UX V2): planned, active in week n, or
 * completed; and a count with nothing to count is "no data", not zero.
 * Run with `npm test`.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { outOf, pilotState, readPilotView } from "../src/lib/pilotView.ts";

const pilot = { startedAt: "2026-12-01T00:00:00.000Z", weeks: 3 };
const at = (iso) => Date.parse(iso);

test("a pilot is planned, then active week by week, then completed", () => {
  assert.deepEqual(pilotState(pilot, at("2026-11-30T12:00:00.000Z")), { kind: "planned", startsOn: "2026-12-01" });
  assert.deepEqual(pilotState(pilot, at("2026-12-01T00:00:00.000Z")), { kind: "active", week: 1, weeks: 3 });
  assert.deepEqual(pilotState(pilot, at("2026-12-09T00:00:00.000Z")), { kind: "active", week: 2, weeks: 3 });
  assert.deepEqual(pilotState(pilot, at("2026-12-21T23:00:00.000Z")), { kind: "active", week: 3, weeks: 3 });
  assert.deepEqual(pilotState(pilot, at("2026-12-22T00:00:00.000Z")), { kind: "completed", endedOn: "2026-12-21" });
});

test("missing is not zero, and an unknown view opens the overview", () => {
  assert.equal(outOf({ right: 0, total: 0 }), null);
  assert.equal(outOf({ right: 0, total: 4 }), "0 of 4");
  assert.equal(readPilotView("notes"), "notes");
  assert.equal(readPilotView("costs"), "overview");
});
