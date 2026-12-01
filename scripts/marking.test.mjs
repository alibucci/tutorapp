/**
 * One definition of a right answer (F05 LI-01): the marking homework uses is
 * the marking a live lesson uses. Fictional data only, no model calls. Run
 * with `npm test`.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { markRound } from "../src/lib/marking.ts";

const choose = {
  kind: "choose",
  title: "Pick the right word",
  topic: "Past simple",
  rounds: [{ sentence: "Yesterday I ___ to the park.", options: ["go", "went", "going"], answer: 1, why: "Yesterday: past." }],
};

test("choose: the picked option is marked against the answer", () => {
  assert.deepEqual(markRound(choose, 0, 1), { asked: "Yesterday I ___ to the park.", answered: "went", right: true });
  assert.equal(markRound(choose, 0, 0)?.right, false);
});

test("a reply of the wrong shape, or a round that is not there, is not marked", () => {
  assert.equal(markRound(choose, 0, "went"), null);
  assert.equal(markRound(choose, 5, 1), null);
});

test("build: the words must come back in order", () => {
  const build = { kind: "build", title: "Build", topic: "Questions", rounds: [{ answer: ["Where", "did", "you", "go"], why: "Question order." }] };
  assert.equal(markRound(build, 0, ["Where", "did", "you", "go"])?.right, true);
  assert.equal(markRound(build, 0, ["Where", "went", "you"])?.right, false);
});

test("catch: keeping or sending away is marked against the rule", () => {
  const c = { kind: "catch", title: "Keep", topic: "Past", rule: "past tense words", rounds: [{ word: "saw", keep: true }] };
  assert.equal(markRound(c, 0, true)?.right, true);
  assert.equal(markRound(c, 0, false)?.right, false);
});

test("speak: nothing heard is a skip, never wrong", () => {
  const s = { kind: "speak", title: "Speak", topic: "Weekend", rounds: [{ question: "What did you do?", example: "I played football." }] };
  const r = markRound(s, 0, "");
  assert.equal(r?.skipped, true);
});
