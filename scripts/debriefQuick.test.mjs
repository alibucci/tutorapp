/**
 * Quick debrief (UI/UX V2): one reflection saved as one answer, labelled for
 * the summary like any other question. Run with `npm test`.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { DEBRIEF_PROMPTS, QUICK_PROMPT, promptLabel } from "../src/lib/types.ts";
import { debriefSource, hasDebrief } from "../src/lib/debrief.ts";

test("the quick reflection has its own id and reads as a question in the summary", () => {
  assert.equal(promptLabel(QUICK_PROMPT.id), "How did the lesson go?");
  assert.ok(!DEBRIEF_PROMPTS.some((p) => p.id === QUICK_PROMPT.id), "never one of the five");
  assert.ok(QUICK_PROMPT.id.length <= 40, "fits the transcript tag and the API's id limit");
});

test("a quick debrief counts as a debrief once it has words", () => {
  assert.equal(hasDebrief({ debrief: [{ promptId: QUICK_PROMPT.id, text: "  " }] }), false);
  assert.equal(hasDebrief({ debrief: [{ promptId: QUICK_PROMPT.id, text: "We read the kite story." }] }), true);
  assert.equal(debriefSource("we read", "", undefined), "said");
});
