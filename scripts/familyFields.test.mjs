/**
 * Every field of a Student and a Lesson has a declared audience (F01-T13):
 * the family's or the tutor's. A field added to src/lib/types.ts fails here
 * until it is placed in STUDENT_FIELDS or LESSON_FIELDS (familyView.ts), and
 * the family's copy is checked against that table with every field filled
 * in. Fictional data only. Run with `npm test`.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { LESSON_FIELDS, STUDENT_FIELDS, forFamily, forFamilyLesson } from "../src/lib/familyView.ts";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const TYPES = readFileSync(path.join(ROOT, "src/lib/types.ts"), "utf8").split("\n");

/** The top-level field names of `export type <name> = { ... };`, read from the source. */
function fieldsOf(name) {
  const start = TYPES.findIndex((l) => l.startsWith(`export type ${name} = {`));
  assert.ok(start >= 0, `type ${name} not found`);
  const fields = [];
  for (let i = start + 1; i < TYPES.length && TYPES[i] !== "};"; i++) {
    const m = /^ {2}([A-Za-z_][A-Za-z0-9_]*)\??:/.exec(TYPES[i]);
    if (m) fields.push(m[1]);
  }
  return fields;
}

test("every Student field is declared family-visible or tutor-only", () => {
  const fields = fieldsOf("Student");
  assert.ok(fields.length > 15, "the parser found the fields");
  const missing = fields.filter((f) => !(f in STUDENT_FIELDS));
  assert.deepEqual(missing, [], `classify these in STUDENT_FIELDS (familyView.ts): ${missing.join(", ")}`);
  const stale = Object.keys(STUDENT_FIELDS).filter((f) => !fields.includes(f));
  assert.deepEqual(stale, [], `no longer on Student: ${stale.join(", ")}`);
});

test("every Lesson field is declared family-visible or tutor-only", () => {
  const fields = fieldsOf("Lesson");
  assert.ok(fields.length > 20, "the parser found the fields");
  const missing = fields.filter((f) => !(f in LESSON_FIELDS));
  assert.deepEqual(missing, [], `classify these in LESSON_FIELDS (familyView.ts): ${missing.join(", ")}`);
  const stale = Object.keys(LESSON_FIELDS).filter((f) => !fields.includes(f));
  assert.deepEqual(stale, [], `no longer on Lesson: ${stale.join(", ")}`);
});

const AT = "2026-11-20T10:00:00.000Z";
const S = (field) => `PRIVATE-${field}`;

/** A fictional learner with every field filled, tutor-only text marked PRIVATE-. */
function everyStudentField() {
  return {
    id: "stu-x",
    tutorId: "tutor-x",
    name: "Tess Example",
    createdAt: AT,
    recordingConsent: { grantedAt: AT, grantedBy: S("recordingConsent") },
    voiceConsent: { at: AT, version: 1 },
    studentKey: "child-key",
    parentKey: "parent-key",
    login: { username: "tess", passwordHash: S("login"), tokenVersion: 1 },
    gameStyle: "custom",
    skills: [
      {
        id: "sk1",
        topic: "past simple",
        status: "improving",
        note: "Say went and saw",
        firstSeen: AT,
        lastSeen: AT,
        lessonIds: ["les-x"],
        evidence: [
          { at: AT, source: "lesson", lessonId: "les-x", status: "struggling", note: "mixed up went" },
          { at: AT, source: "tutor", lessonId: "", status: "improving", by: S("evidence.by"), note: S("correction-why") },
        ],
        mistakes: [{ at: AT, lessonId: "les-x", asked: "go", answered: "goed", correct: "went", type: "slip", typedBy: { at: AT, by: "tutor-x", reason: S("slip-reason") } }],
        removed: [{ at: AT, by: "tutor-x", reason: S("removed") }],
      },
    ],
    archivedAt: undefined,
    profile: {
      age: 9,
      level: "elementary",
      look: "game",
      shortTasks: true,
      about: S("about"),
      tutorNotes: S("tutorNotes"),
      parentWish: S("parentWish"),
      interests: S("interests"),
      background: S("background"),
      nativeLanguage: S("nativeLanguage"),
      learning: { avoid: S("avoid") },
      changed: { at: AT, by: S("changed") },
    },
    customStyle: {
      name: "Rockets",
      imageStyle: "flat",
      madeFrom: S("madeFrom"),
      madeAt: AT,
      words: { start: "Go", step: "Next", done: "Done", reward: "Star", submit: "Send", cheer: "Yes" },
      palette: { ground: "#fff", panel: "#fff", ink: "#000", accent: "#f00", accentInk: "#fff" },
    },
    modules: {},
    redo: [{ fromLesson: "les-x", kind: "choose", topic: "t", asked: S("redo"), answered: "x", savedAt: AT }],
    schedule: { enabled: true, reviewDays: [3], time: "17:00", timezone: "Asia/Shanghai", minutes: 10, maxPerWeek: 2, mode: "auto", updatedAt: AT, log: [{ slot: "2026-11-20", at: AT, outcome: "sent", reason: S("schedule.log") }] },
    brief: { at: AT, headline: S("brief") },
    pilot: { startedAt: AT, weeks: 3, notes: [{ week: "1", tutor: S("pilot") }] },
    teaching: { instructions: S("teaching") },
    memoryLog: [{ id: "c1", at: AT, studentId: "stu-x", source: "correction", write: "skill_correction", by: "tutor-x", summary: "s", reason: S("memoryLog") }],
    suggestions: [{ id: "g1", kind: "interest", key: "k", proposed: "rockets", reason: S("suggestion"), basis: "learner", source: "lesson_summary", evidence: [{ at: AT, quote: S("quote") }], state: "pending", createdAt: AT, updatedAt: AT }],
    lessonTimes: { slots: [{ day: 2, time: "16:30" }], minutes: 45, updatedAt: AT },
    avatar: { kind: "photo", file: "stu-x-0a1b2c3d4e5f.jpg", at: AT, consent: { by: S("avatar.consent"), at: AT } },
  };
}

function everyLessonField() {
  return {
    id: "les-x",
    title: "Rockets",
    studentId: "stu-x",
    mode: "online",
    language: "en",
    capture: "tutor",
    kind: "practice",
    module: { storyId: "s1" },
    request: S("request"),
    copiedFrom: S("copiedFrom"),
    review: { reason: S("review.reason"), skillIds: ["sk1"], minutes: 10, by: "tutor", comment: S("review.comment"), state: "deferred", stateReason: S("review.stateReason") },
    groupStudentIds: [S("groupStudentIds")],
    groupLessonIds: [S("groupLessonIds")],
    groupId: "les-group",
    studentGroupId: S("studentGroupId"),
    planCard: { planId: "p", cardId: "c" },
    planCheck: { done: [S("planCheck")], partial: [], missed: [] },
    taughtFrom: { at: AT, points: [{ text: S("taughtFrom"), kind: "goal" }], words: [S("taughtFrom.words")], goal: S("taughtFrom.goal") },
    shown: [{ id: S("shown"), at: AT, screen: "class" }],
    createdAt: AT,
    startedAt: AT,
    endedAt: AT,
    recordedMs: 1000,
    interruptions: [],
    transcript: [{ t: 0, text: S("transcript") }],
    debrief: [{ promptId: "went", text: S("debrief") }],
    debriefTranscript: [{ t: 0, text: S("debriefTranscript") }],
    privateNote: S("privateNote"),
    debriefSkipped: { at: AT },
    debriefAt: AT,
    conflicts: [{ what: S("conflicts"), debrief: S("conflicts.debrief"), lesson: S("conflicts.lesson") }],
    transcriptClearedAt: AT,
    summary: { covered: [S("summary")] },
    parentMessage: { en: S("parentMessage-unsent"), zh: "", generatedAt: AT, model: "m" },
    homework: { focus: "Rockets", sentAt: AT, exercises: [], candidates: [S("candidates")] },
    autoFailed: { at: AT, error: S("autoFailed") },
    skillsAppliedAt: AT,
    skillsUndone: { at: AT, by: "tutor-x", reason: S("skillsUndone") },
    materialMeta: { summary: { title: S("materialMeta"), archivedAt: AT } },
    attendance: { [S("attendance")]: "absent" },
    attendanceHeld: { at: AT },
  };
}

test("the fixtures fill every declared field", () => {
  assert.deepEqual(Object.keys(everyStudentField()).sort(), Object.keys(STUDENT_FIELDS).sort());
  assert.deepEqual(Object.keys(everyLessonField()).sort(), Object.keys(LESSON_FIELDS).sort());
});

test("the family's copy of a learner: no tutor-only field, nothing private in a reduced one", () => {
  const student = everyStudentField();
  const view = forFamily(student);
  for (const [field, who] of Object.entries(STUDENT_FIELDS)) {
    if (who === "tutor") assert.equal(view[field], undefined, `${field} reached the family`);
    if (who === "family" && student[field] !== undefined) assert.deepEqual(view[field], student[field], `${field} changed`);
  }
  const text = JSON.stringify(view);
  assert.ok(!text.includes("PRIVATE-"), `leaks: ${text.match(/PRIVATE-[\w.-]+/g)}`);
  // What the pages need is still there.
  assert.equal(view.profile.age, 9);
  assert.equal(view.customStyle.name, "Rockets");
  assert.equal(view.skills[0].mistakes[0].type, "slip");
  assert.equal(view.skills[0].evidence[0].note, "mixed up went");
  assert.equal(view.schedule.time, "17:00");
});

test("the family's copy of a lesson: no tutor-only field, nothing private in a reduced one", () => {
  const lesson = everyLessonField();
  const view = forFamilyLesson(lesson);
  for (const [field, who] of Object.entries(LESSON_FIELDS)) {
    if (who === "tutor") assert.equal(view[field], undefined, `${field} reached the family`);
    if (who === "family") assert.deepEqual(view[field], lesson[field], `${field} changed`);
  }
  const text = JSON.stringify(view);
  assert.ok(!text.includes("PRIVATE-"), `leaks: ${text.match(/PRIVATE-[\w.-]+/g)}`);
  assert.deepEqual(view.review.skillIds, ["sk1"]);
  assert.equal(view.review.by, "tutor");
});

test("a field the table does not know never reaches the family", () => {
  const view = forFamily({ ...everyStudentField(), someNewField: S("new") });
  assert.equal(view.someNewField, undefined);
  const lesson = forFamilyLesson({ ...everyLessonField(), someNewField: S("new") });
  assert.equal(lesson.someNewField, undefined);
});
