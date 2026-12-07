import test from "node:test";
import assert from "node:assert/strict";
import { gameSkillLine } from "../src/lib/reviewCard.ts";

const topics = { a: "Question word order", b: "-ed sounds" };

test("a game shows the skill it tests", () => {
  assert.equal(gameSkillLine({ skillIds: ["b"] }, topics), "Tests: -ed sounds");
});
test("a game naming two skills shows both", () => {
  assert.equal(gameSkillLine({ skillIds: ["a", "b"] }, topics), "Tests: Question word order · -ed sounds");
});
test("an unlinked game or unknown skill shows nothing, so the card keeps its own topic", () => {
  assert.equal(gameSkillLine({}, topics), null);
  assert.equal(gameSkillLine({ skillIds: ["zzz"] }, topics), null);
});
