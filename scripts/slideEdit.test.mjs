/**
 * The slide workspace (F06-T02): the operations the editor sends
 * (slideEdit.ts), how the server applies them (slideSave.ts applySlideOps),
 * how the editor takes the answer in, undo and redo, and the deck's one-slide
 * preview. The editor and the server are run against each other here, the
 * way the browser and the route do.
 *
 * Fictional lessons only. Run with `npm test`.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { renderDeck } from "../src/lib/deck.ts";
import { cleanSlide } from "../src/lib/lessonPlan.ts";
import {
  change,
  duplicate,
  idOf,
  moved,
  opsFor,
  redo,
  slideHash,
  startEditing,
  takeSaved,
  takeServer,
  undo,
  unsaved,
} from "../src/lib/slideEdit.ts";
import { OpsIn, SLIDES_MAX, applySlideOps } from "../src/lib/slideSave.ts";
import { deckInput, runDeck, serialize } from "./deckDom.mjs";

const T0 = "2026-12-04T09:00:00.000Z";
const quiz = {
  kind: "choose",
  title: "Weekend quiz",
  rounds: [
    { sentence: "Yesterday I ___ to the park.", options: ["went", "go", "goes"], answer: 0, why: "Yesterday is over: went." },
    { sentence: "Last night we ___ a film.", options: ["see", "saw", "sees"], answer: 1, why: "Last night is over: saw." },
  ],
};

function lesson() {
  const made = (id, raw, extra = {}) => ({ id, ...cleanSlide(raw, { topic: "Weekend", activity: { objectives: ["o-1"], practice: "recall" } }), ...extra });
  return [
    made("s1", { part: "warmup", title: "Your weekend", text: "What did you do?", icon: "calendar" }, { activityId: "a1" }),
    made("s2", { part: "activity", layout: "concept", title: "Past simple", points: ["went", "saw", "played"] }, { activityId: "a2", image: "own-1.png" }),
    made("s3", { part: "check", layout: "check", title: "Quick quiz", exercise: quiz }, { activityId: "a2" }),
    made("s4", { part: "wrapup", title: "Well done", notes: "Ask about Sunday." }, { editedAt: "2026-12-03T08:00:00.000Z" }),
  ];
}

let n = 0;
const ctx = (now = "2026-12-04T10:00:00.000Z") => ({ topic: "Weekend", now, hashOf: slideHash, newId: () => `id-${++n}` });

/** One round: the editor's operations, through the route's parser, applied, and the answer taken in. */
function roundTrip(st, stored, now) {
  const ops = opsFor(st);
  const parsed = OpsIn.parse(JSON.parse(JSON.stringify({ ops })));
  const out = applySlideOps(stored, parsed.ops, ctx(now));
  assert.ok(!("error" in out), out.error);
  const updatedAt = now ?? "2026-12-04T10:00:00.000Z";
  const next = takeSaved(st, st.drafts, { slides: out.slides, updatedAt, keys: out.keys, refused: out.refused });
  return { st: next, stored: out.slides, ops, refused: out.refused };
}

const edit = (st, key, patch) => change(st, st.drafts.map((d) => (d.key === key ? { ...d, ...patch } : d)), { key });

test("an untouched lesson has nothing to send", () => {
  assert.deepEqual(opsFor(startEditing(lesson(), T0)), []);
});

test("changing the words sends one change, naming the slide as it was; the slide becomes the tutor's", () => {
  const stored = lesson();
  const st = edit(startEditing(stored, T0), "s1", { title: "Your weekend plans" });
  const ops = opsFor(st);
  assert.deepEqual(ops.map((o) => o.op), ["set"]);
  assert.equal(ops[0].was, slideHash(stored[0]));
  const r = roundTrip(st, stored);
  assert.equal(r.stored[0].title, "Your weekend plans");
  assert.equal(r.stored[0].icon, "calendar");
  assert.equal(r.stored[0].activityId, "a1");
  assert.ok(r.stored[0].editedAt);
  assert.deepEqual(r.stored.slice(1), stored.slice(1), "the other slides stay exactly as they were");
  // Saved: nothing more to send, and the tutor's typing is kept as typed.
  assert.deepEqual(opsFor(r.st), []);
  assert.equal(unsaved(r.st, r.st.drafts[0]), false);
});

test("a change to the look only does not make a slide the tutor's", () => {
  const stored = lesson();
  const st = edit(startEditing(stored, T0), "s2", { variant: "steps", icon: "list-checks" });
  const r = roundTrip(st, stored);
  assert.equal(r.stored[1].variant, "steps");
  assert.equal(r.stored[1].editedAt, undefined, "a rebuild may still write it again");
  // The words then: now it is.
  const r2 = roundTrip(edit(r.st, "s2", { points: ["went", "saw"] }), r.stored, "2026-12-04T10:01:00.000Z");
  assert.ok(r2.stored[1].editedAt);
});

test("moving slides sends their order and marks nothing changed", () => {
  const stored = lesson();
  const st = change(startEditing(stored, T0), moved(startEditing(stored, T0).drafts, "s4", 0));
  assert.deepEqual(opsFor(st).map((o) => o.op), ["order"]);
  const r = roundTrip(st, stored);
  assert.deepEqual(r.stored.map((s) => s.id), ["s4", "s1", "s2", "s3"]);
  assert.deepEqual(r.stored.map((s) => s.editedAt), [stored[3].editedAt, undefined, undefined, undefined]);
  assert.deepEqual(opsFor(r.st), []);
});

test("a new slide gets its id from the server, after the one it was added behind", () => {
  const stored = lesson();
  let st = startEditing(stored, T0);
  st = change(st, [st.drafts[0], { key: "new-a", part: "activity", title: "Guess the word" }, ...st.drafts.slice(1)]);
  const r = roundTrip(st, stored);
  assert.equal(r.stored[1].title, "Guess the word");
  assert.ok(r.stored[1].editedAt);
  assert.equal(idOf(r.st, r.st.drafts[1]), r.stored[1].id);
  assert.deepEqual(opsFor(r.st), []);
});

test("a duplicate is its own slide: new id, a new quiz at version 1, the source's picture and activity", () => {
  const stored = lesson();
  const st0 = startEditing(stored, T0);
  const st = change(st0, duplicate(st0, "s3", "copy-1"));
  const ops = opsFor(st);
  assert.equal(ops[0].op, "add");
  assert.equal(ops[0].from, "s3");
  const r = roundTrip(st, stored);
  const [orig, copy] = [r.stored[2], r.stored[3]];
  assert.notEqual(copy.id, orig.id);
  assert.notEqual(copy.check.id, orig.check.id);
  assert.equal(copy.check.version, 1);
  assert.deepEqual(copy.check.exercise, orig.check.exercise);
  assert.equal(copy.activityId, "a2");
  // A copy of a slide with a drawn picture keeps showing it.
  const st2 = change(r.st, duplicate(r.st, "s2", "copy-2"));
  const r2 = roundTrip(st2, r.stored, "2026-12-04T10:02:00.000Z");
  assert.equal(r2.stored[2].image, "own-1.png");
});

test("a slide that changed since the tutor saw it is not written over", () => {
  const stored = lesson();
  const st = edit(startEditing(stored, T0), "s2", { title: "My version" });
  // Meanwhile the app wrote slide 2 shorter.
  const shortened = stored.map((s) => (s.id === "s2" ? { ...s, points: ["went", "saw"] } : s));
  const r = roundTrip(st, shortened);
  assert.deepEqual(r.refused, [{ id: "s2", reason: "changed" }]);
  assert.deepEqual(r.stored, shortened);
  // The editor now shows the server's slide, with nothing left to send.
  assert.equal(r.st.drafts[1].title, "Past simple");
  assert.deepEqual(r.st.drafts[1].points, ["went", "saw"]);
  assert.deepEqual(opsFor(r.st), []);
});

test("a change made elsewhere is taken in, unless the tutor has unsaved changes to that slide", () => {
  const stored = lesson();
  let st = edit(startEditing(stored, T0), "s1", { title: "Typing…" });
  const elsewhere = stored.map((s) => (s.id === "s2" || s.id === "s1" ? { ...s, text: "Changed by the app" } : s));
  st = takeServer(st, elsewhere, "2026-12-04T10:05:00.000Z");
  assert.equal(st.drafts[1].text, "Changed by the app", "a clean slide takes the server's");
  assert.equal(st.drafts[0].title, "Typing…", "the tutor's unsaved typing stays");
  // Older news than what the editor has is ignored.
  const older = takeServer(st, stored, "2026-12-04T09:30:00.000Z");
  assert.equal(older, st);
});

test("delete, then undo: the slide comes back with its id", () => {
  const stored = lesson();
  const st0 = startEditing(stored, T0);
  const r = roundTrip(change(st0, st0.drafts.filter((d) => d.key !== "s4")), stored);
  assert.deepEqual(r.stored.map((s) => s.id), ["s1", "s2", "s3"]);
  const back = undo(r.st);
  const ops = opsFor(back);
  assert.deepEqual(ops.map((o) => o.op), ["add"]);
  assert.equal(ops[0].id, "s4");
  const r2 = roundTrip(back, r.stored, "2026-12-04T10:03:00.000Z");
  assert.deepEqual(r2.stored.map((s) => s.id), ["s1", "s2", "s3", "s4"]);
  assert.equal(r2.stored[3].notes, "Ask about Sunday.");
  // And redo takes it away again.
  assert.deepEqual(opsFor(redo(r2.st)).map((o) => o.op), ["delete"]);
});

test("typing in one slide is one step to undo; another slide is the next", () => {
  let st = startEditing(lesson(), T0);
  st = change(st, st.drafts.map((d) => (d.key === "s1" ? { ...d, title: "Y" } : d)), { key: "s1", now: 1000 });
  st = change(st, st.drafts.map((d) => (d.key === "s1" ? { ...d, title: "Yo" } : d)), { key: "s1", now: 1500 });
  st = change(st, st.drafts.map((d) => (d.key === "s2" ? { ...d, title: "P" } : d)), { key: "s2", now: 1600 });
  assert.equal(st.past.length, 2);
  st = undo(st);
  assert.equal(st.drafts[1].title, "Past simple");
  assert.equal(st.drafts[0].title, "Yo");
  st = undo(st);
  assert.equal(st.drafts[0].title, "Your weekend");
  assert.equal(undo(st), st, "nothing more to undo");
});

test("the server keeps a lesson within its limits and never empty", () => {
  const stored = lesson();
  const many = Array.from({ length: SLIDES_MAX }, (_, k) => ({ op: "add", key: `k${k}`, after: null, slide: { part: "activity", title: `S${k}` } }));
  assert.match(applySlideOps(stored, OpsIn.parse({ ops: many }).ops, ctx()).error, /at most/);
  const gone = stored.map((s) => ({ op: "delete", id: s.id }));
  assert.match(applySlideOps(stored, OpsIn.parse({ ops: gone }).ops, ctx()).error, /at least one/);
});

test("what only the server sets never comes from the editor", () => {
  const stored = lesson();
  const ops = [
    { op: "set", id: "s1", was: slideHash(stored[0]), slide: { part: "warmup", title: "Your weekend", text: "What did you do?", image: "someone-else.png", icon: "calendar" } },
    { op: "add", key: "x", after: "s1", slide: { part: "activity", title: "New", image: "../../etc/passwd" } },
  ];
  const out = applySlideOps(stored, OpsIn.parse({ ops }).ops, ctx());
  assert.equal(out.slides[0].image, undefined);
  assert.equal(out.slides[1].image, undefined);
  assert.equal(out.slides[1].art, undefined);
  // Fields the editor may not send at all are dropped by the route's parser.
  const loose = OpsIn.parse({ ops: [{ op: "set", id: "s1", was: "x", slide: { part: "warmup", title: "t", art: "a.png", activityId: "a9", editedAt: "z" } }] });
  assert.deepEqual(Object.keys(loose.ops[0].slide).sort(), ["part", "title"]);
});

test("the deck shows one slide by id for the editor's preview, without the tutor's notes", () => {
  const card = { id: "c1", topic: "Weekend", words: [], goal: "" };
  const html = renderDeck(deckInput({ title: "Weekend", card, slides: lesson() }, { theme: "teen" }));
  const page = runDeck(html);
  assert.equal(page.window.AloudliDeck.view("s4"), true);
  const shown = page.doc.body.childNodes.at(-1);
  assert.equal(shown.className, "screen");
  const drawn = serialize(shown);
  assert.match(drawn, /Well done/);
  assert.doesNotMatch(drawn, /Ask about Sunday/);
  assert.equal(page.window.AloudliDeck.view("nope"), false);
  assert.equal(serialize(shown), "<div class=\"screen\"></div>");
});

test("a quiz put back by Undo keeps its id and version, so answers already given still point at it", () => {
  const stored = lesson();
  const before = stored[2].check;
  const st0 = startEditing(stored, T0);
  const r = roundTrip(change(st0, st0.drafts.filter((d) => d.key !== "s3")), stored);
  const r2 = roundTrip(undo(r.st), r.stored, "2026-12-04T10:04:00.000Z");
  const back = r2.stored.find((s) => s.id === "s3");
  assert.equal(back.check.id, before.id);
  assert.equal(back.check.version, before.version);
  assert.equal(back.check.mode, before.mode);
  // Never a quiz id another slide already has.
  const taken = [...r.stored, { ...r.stored[0], id: "other", check: before }];
  const r3 = roundTrip(undo(r.st), taken, "2026-12-04T10:05:00.000Z");
  assert.notEqual(r3.stored.find((s) => s.id === "s3").check.id, before.id);
});

test("a copied quiz checks what the original checks", () => {
  const stored = lesson().map((s) => (s.check ? { ...s, check: { ...s.check, mode: "check", objectiveIds: ["o-1"] } } : s));
  const st0 = startEditing(stored, T0);
  const r = roundTrip(change(st0, duplicate(st0, "s3", "copy-q")), stored);
  const copy = r.stored[3];
  assert.equal(copy.check.mode, "check");
  assert.deepEqual(copy.check.objectiveIds, ["o-1"]);
  assert.equal(copy.check.version, 1);
});
