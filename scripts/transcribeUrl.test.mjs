/**
 * Where a lesson clip is sent: with the lesson's id, so its paid recognition
 * is put down against that lesson and child (V3 cost measurement).
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { transcribeUrl } from "../src/lib/transcribeUrl.ts";

const parse = (url) => {
  const [path, query] = url.split("?");
  return { path, params: Object.fromEntries(new URLSearchParams(query)) };
};

test("a plain clip asks only for its language", () => {
  assert.deepEqual(parse(transcribeUrl("en-US")), { path: "/api/transcribe", params: { lang: "en-US" } });
});

test("a group lesson's clip asks for lines and names its lesson", () => {
  assert.deepEqual(parse(transcribeUrl("zh-CN", { lines: true, lessonId: "lesson-1" })), {
    path: "/api/transcribe",
    params: { lang: "zh-CN", lines: "1", lesson: "lesson-1" },
  });
});

test("no lesson, no lesson parameter; lines off leaves it out", () => {
  const { params } = parse(transcribeUrl("en-US", { lines: false, lessonId: undefined }));
  assert.equal("lesson" in params, false);
  assert.equal("lines" in params, false);
});

test("an odd id is carried safely, not spliced into the query", () => {
  const { params } = parse(transcribeUrl("en-US", { lessonId: "a&lines=1" }));
  assert.equal(params.lesson, "a&lines=1");
  assert.equal("lines" in params, false);
});
