/**
 * The tutor's student page as one interface (F01-T10): which tab a URL
 * opens, history one page at a time, the suggested next step, and that a
 * learner with little or no evidence is never shown as doing badly.
 * Fictional learners only. Run with `npm test`.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { analyseLearner } from "../src/lib/learningOutputs.ts";
import { skillMemory } from "../src/lib/learningMemory.ts";
import {
  HISTORY_PAGE_SIZE,
  insightLevel,
  lessonKind,
  nextStep,
  pageOf,
  readPage,
  readTab,
  recentObservations,
  stateCounts,
  suggestedNext,
  tabHref,
} from "../src/lib/studentPage.ts";

const T0 = "2026-11-01T10:00:00.000Z";
const day = (n) => new Date(Date.parse(T0) + n * 86_400_000).toISOString();

/** A lesson of fictional learner "stu-pip", with only what the page reads. */
function lesson(id, at, extra = {}) {
  return { id, studentId: "stu-pip", title: `Lesson ${id}`, mode: "online", createdAt: at, debrief: [], ...extra };
}

/** A topic for "stu-pip". */
function skill(id, topic, extra = {}) {
  return { id, topic, status: "improving", note: "Keep going", firstSeen: T0, lastSeen: T0, lessonIds: [], ...extra };
}

// --- tabs and links ----------------------------------------------------------

test("an unknown or missing tab is the overview, so old links still work", () => {
  assert.equal(readTab(undefined), "overview");
  assert.equal(readTab(""), "overview");
  assert.equal(readTab("memory"), "overview");
  assert.equal(readTab("progress"), "progress");
  assert.equal(readTab("settings"), "settings");
  assert.equal(readTab(["materials", "settings"]), "materials");
});

test("a link made before V2 lands in the same content", () => {
  assert.equal(readTab("learning"), "progress");
  assert.equal(readTab("history"), "materials");
  assert.equal(readTab("profile"), "settings");
});

test("the overview keeps the bare student address; other tabs add ?tab=", () => {
  assert.equal(tabHref("stu-pip", "overview"), "/student/stu-pip");
  assert.equal(tabHref("stu-pip", "settings"), "/student/stu-pip?tab=settings");
  assert.equal(tabHref("stu-pip", "materials", { page: 1 }), "/student/stu-pip?tab=materials");
  assert.equal(tabHref("stu-pip", "materials", { page: 3 }), "/student/stu-pip?tab=materials&page=3");
  assert.equal(tabHref("stu-pip", "progress", { skill: "sk-1" }), "/student/stu-pip?tab=progress&skill=sk-1#skill-sk-1");
  // A page or skill on the wrong tab is not carried along.
  assert.equal(tabHref("stu-pip", "settings", { page: 2, skill: "sk-1" }), "/student/stu-pip?tab=settings");
});

// --- history pages -------------------------------------------------------------

test("page numbers from the URL: whole numbers from 1, anything else is 1", () => {
  assert.equal(readPage(undefined), 1);
  assert.equal(readPage("2"), 2);
  assert.equal(readPage("0"), 1);
  assert.equal(readPage("-4"), 1);
  assert.equal(readPage("1.5"), 1);
  assert.equal(readPage("abc"), 1);
  assert.equal(readPage(["3", "4"]), 3);
});

test("history comes a page at a time, newest first as given, and a page past the end shows the last", () => {
  const items = Array.from({ length: 2 * HISTORY_PAGE_SIZE + 4 }, (_, i) => i + 1);
  const p1 = pageOf(items, 1);
  assert.equal(p1.items.length, HISTORY_PAGE_SIZE);
  assert.deepEqual([p1.page, p1.pages, p1.total, p1.first, p1.last], [1, 3, items.length, 1, HISTORY_PAGE_SIZE]);
  const p3 = pageOf(items, 3);
  assert.deepEqual(p3.items, [31, 32, 33, 34]);
  assert.deepEqual([p3.first, p3.last], [31, 34]);
  assert.deepEqual(pageOf(items, 99).items, p3.items, "past the end: the last page, not an empty one");
  const none = pageOf([], 2);
  assert.deepEqual([none.page, none.pages, none.total, none.first, none.last, none.items.length], [1, 1, 0, 0, 0, 0]);
});

test("each row says what it is: lesson, extra homework, Smart Review, programme, note", () => {
  assert.equal(lessonKind({ mode: "online" }), "online");
  assert.equal(lessonKind({ mode: "classroom" }), "in the room");
  assert.equal(lessonKind({ kind: "practice", mode: "online" }), "extra homework");
  assert.equal(lessonKind({ kind: "practice", review: { state: "approved" }, mode: "online" }), "Smart Review");
  assert.equal(lessonKind({ kind: "practice", module: "christianity", mode: "online" }), "Christianity");
  assert.equal(lessonKind({ kind: "intro", mode: "online" }), "note about the learner");
});

test("a live lesson taught from a Christianity or Character plan card shows its track, not its delivery format", () => {
  assert.equal(lessonKind({ mode: "online", planCard: { planId: "p1", cardId: "c1", storyId: "genesis-day-5" } }), "Christianity");
  assert.equal(lessonKind({ mode: "classroom", planCard: { planId: "p1", cardId: "c1", storyId: "genesis-day-5" } }), "Christianity");
  assert.equal(
    lessonKind({ mode: "online", planCard: { planId: "p1", cardId: "c2", characterId: "two-invitations" } }),
    "Character Development",
  );
  // No track on this card: the delivery format is all there is to show.
  assert.equal(lessonKind({ mode: "online", planCard: { planId: "p1", cardId: "c3" } }), "online");
});

// --- the suggested next step ---------------------------------------------------

test("a new learner with nothing: the first step is a note, nothing about practice", () => {
  const steps = suggestedNext({ studentId: "stu-pip", archived: false, lessons: [], waiting: [], picks: [] });
  assert.deepEqual(steps.map((s) => s.kind), ["intro"]);
});

test("an archived learner gets no suggestions", () => {
  assert.deepEqual(suggestedNext({ studentId: "stu-pip", archived: true, lessons: [], waiting: [], picks: [] }), []);
});

test("the newest lesson waiting comes first, then Smart Reviews to approve; practice waits its turn", () => {
  const newest = lesson("l2", day(2), { endedAt: day(2) });
  const steps = suggestedNext({
    studentId: "stu-pip",
    archived: false,
    lessons: [newest, lesson("l1", day(1), { homework: { sentAt: day(1) } })],
    waiting: [{ id: "r1", title: "Smart Review: past simple" }],
    picks: [{ skillId: "sk-1", topic: "past simple", why: "due for review" }],
  });
  assert.deepEqual(steps.map((s) => s.kind), ["lesson", "review"]);
  assert.equal(steps[0].text, "Debrief: Lesson l2");
  assert.equal(steps[0].href, "/lesson/l2/debrief");
  assert.equal(steps[1].href, "/lesson/r1/review#homework");
  for (const s of steps) assert.ok(s.why, "every suggestion says where it comes from");
});

test("a Smart Review that is itself the newest lesson is not listed twice", () => {
  const review = lesson("r1", day(3), { kind: "practice", review: { state: "ready" }, homework: { exercises: [{}] } });
  const steps = suggestedNext({ studentId: "stu-pip", archived: false, lessons: [review], waiting: [{ id: "r1", title: review.title }], picks: [] });
  assert.equal(steps.length, 1);
});

test("with nothing waiting, Smart Review's picks are offered, linking to the topic's evidence", () => {
  const steps = suggestedNext({
    studentId: "stu-pip",
    archived: false,
    lessons: [lesson("l1", day(1), { homework: { sentAt: day(1) } })],
    waiting: [],
    picks: [
      { skillId: "sk-1", topic: "past simple", why: "due for review" },
      { skillId: "sk-2", topic: "animals", why: "keeps coming back" },
      { skillId: "sk-3", topic: "colours", why: "not seen lately" },
    ],
  });
  assert.deepEqual(steps.map((s) => s.kind), ["practice", "practice"]);
  assert.equal(steps[0].href, "/student/stu-pip?tab=progress&skill=sk-1#skill-sk-1");
  assert.match(steps[0].why, /^Smart Review's pick: /);
});

test("nextStep is the lesson list's own wording (unchanged from the old page)", () => {
  assert.equal(nextStep(lesson("a", T0)).text, "Not recorded");
  assert.equal(nextStep(lesson("a", T0, { startedAt: T0 })).text, "Finish lesson");
  assert.equal(nextStep(lesson("a", T0, { kind: "intro" })).text, "Record note");
  assert.equal(nextStep(lesson("a", T0, { homework: { sentAt: T0 } })).text, "Homework sent");
});

// --- never more than the evidence says --------------------------------------------

test("a learner with no topics has no insight level, not empty strengths", () => {
  assert.equal(insightLevel([]), "none");
  const a = analyseLearner({ id: "stu-pip", skills: [] }, []);
  assert.equal(insightLevel(a.skills.map((s) => s.state)), "none");
  assert.deepEqual([a.strengths.length, a.needs.length], [0, 0]);
});

test("topics only met, not yet assessed, are 'too little' - never a need", () => {
  const met = skill("sk-1", "weather words", { lessonIds: [], evidence: [] });
  const a = analyseLearner({ id: "stu-pip", skills: [met] }, [], { now: day(1) });
  assert.equal(a.skills[0].state, "insufficient_evidence");
  assert.equal(insightLevel(a.skills.map((s) => s.state)), "too_little");
  assert.equal(a.needs.length, 0, "no evidence is not a weakness");
  assert.equal(insightLevel(["introduced", "insufficient_evidence"]), "too_little");
  assert.equal(insightLevel(["introduced", "developing"]), "some");
});

test("state counts list every state, zero included", () => {
  assert.deepEqual(stateCounts(["developing", "developing", "needs_practice"]), {
    insufficient_evidence: 0,
    introduced: 0,
    needs_practice: 1,
    developing: 2,
    demonstrated_strength: 0,
  });
});

test("recent observations: lessons and the tutor's word, newest first; games are left out", () => {
  const a = skill("sk-1", "past simple", {
    evidence: [
      { at: day(1), source: "lesson", lessonId: "l1", status: "struggling", note: "Mixed up went and goed" },
      { at: day(3), source: "homework", lessonId: "l1", kind: "build", right: 3, total: 4 },
    ],
  });
  const b = skill("sk-2", "animals", {
    evidence: [{ at: day(2), source: "tutor", lessonId: "", status: "solid", by: "tutor-ana" }],
  });
  const views = [skillMemory(a, [], day(4)), skillMemory(b, [], day(4))];
  const seen = recentObservations(views);
  assert.deepEqual(seen.map((o) => [o.topic, o.at]), [["animals", day(2)], ["past simple", day(1)]]);
  assert.equal(seen[1].note, "Mixed up went and goed");
  assert.equal(recentObservations(views, 1).length, 1);
});
