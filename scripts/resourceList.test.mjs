/**
 * The Resources page as one list (UI/UX V2): tabs, type filter, search and
 * sort over resources grouped with their versions. Fictional resources only.
 * Run with `npm test`.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { filterResources, resourceIcon, resourceType } from "../src/lib/resourceList.ts";

const r = (title, extra = {}) => [{ title, kind: "textbook", createdAt: "2026-12-01T00:00:00.000Z", ...extra }];
const farm = r("Farm Friends", { unit: "Units 3-4", createdAt: "2026-12-03T00:00:00.000Z" });
const dict = r("Picture dictionary", { sourceKind: "book", book: { author: "A. Writer" }, createdAt: "2026-12-02T00:00:00.000Z" });
const song = r("Th sound song", { sourceKind: "video" });
const old = r("Old worksheet", { kind: "worksheet", archivedAt: "2026-12-05T00:00:00.000Z" });
const all = [farm, dict, song, old];
const titles = (rows) => rows.map((x) => x[0].title);

test("a resource is a file unless it is a book or a video held as details only", () => {
  assert.equal(resourceType({}), "file");
  assert.equal(resourceType({ sourceKind: "book" }), "book");
  assert.equal(resourceType({ sourceKind: "video" }), "video");
  assert.equal(resourceIcon({ kind: "worksheet" }), "📝");
  assert.equal(resourceIcon({ kind: "textbook", sourceKind: "video" }), "▶️");
});

test("active and archived are separate, newest first by default", () => {
  assert.deepEqual(titles(filterResources(all, { archived: false })), ["Farm Friends", "Picture dictionary", "Th sound song"]);
  assert.deepEqual(titles(filterResources(all, { archived: true })), ["Old worksheet"]);
  assert.deepEqual(titles(filterResources(all, { archived: false, sort: "name" })), ["Farm Friends", "Picture dictionary", "Th sound song"]);
});

test("type filter and search by title, unit or author", () => {
  assert.deepEqual(titles(filterResources(all, { archived: false, type: "book" })), ["Picture dictionary"]);
  assert.deepEqual(titles(filterResources(all, { archived: false, type: "file" })), ["Farm Friends"]);
  assert.deepEqual(titles(filterResources(all, { archived: false, query: "writer" })), ["Picture dictionary"]);
  assert.deepEqual(titles(filterResources(all, { archived: false, query: "units 3" })), ["Farm Friends"]);
  assert.deepEqual(titles(filterResources(all, { archived: false, query: "nothing" })), []);
});
