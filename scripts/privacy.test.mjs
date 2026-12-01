/**
 * Student data privacy (F01-T12): who may reach a child's homework, what the
 * family pages are given, the tutor's private notes never reaching a model,
 * the child's name kept out of tutor-only model calls, the transcript
 * retention rule and what permanent deletion selects. Fictional learners
 * only. Run with `npm test`.
 */
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, readdirSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { homeworkViewer } from "../src/lib/accessRules.ts";
import { forFamily, forFamilyLesson } from "../src/lib/familyView.ts";
import { describeLearner, describeLearners, learnerFacts, plannerLearner } from "../src/lib/learnerContext.ts";
import { describePreferences, preferenceLines } from "../src/lib/profile.ts";
import { maskName, maskNameDeep, nameForms, unmaskName, unmaskNameDeep } from "../src/lib/redact.ts";
import { clearedTranscript, retentionDays, transcriptDue, transcriptKeptBecause } from "../src/lib/retention.ts";
import {
  groupLessonWithout,
  lessonDeletion,
  reportsTouching,
  studentDeletion,
  withoutLessons,
} from "../src/lib/deletion.ts";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const NOTE = "NOTE-ZEBRA-7741 gets anxious reading aloud";
const DAY = 24 * 60 * 60 * 1000;
const NOW = Date.parse("2026-12-01T12:00:00Z");
const ago = (days) => new Date(NOW - days * DAY).toISOString();

function fictionalStudent(over = {}) {
  return {
    id: "stu-mia",
    tutorId: "tutor-a",
    name: "Mia Chen",
    createdAt: ago(90),
    studentKey: "child-key-111",
    parentKey: "parent-key-222",
    login: { username: "miachen", passwordHash: "salt:hash", tokenVersion: 1 },
    recordingConsent: { grantedAt: ago(80), grantedBy: "A. Parent" },
    profile: {
      age: 9,
      level: "elementary",
      goal: "speaking",
      about: "Loves dragons",
      interests: "football, dragons",
      background: "Year 4",
      nativeLanguage: "Mandarin",
      parentWish: "more speaking",
      tutorNotes: NOTE,
      learning: { avoid: "spiders", objectives: "speak in full sentences" },
      look: "game",
    },
    skills: [
      {
        id: "sk1",
        topic: "past simple",
        status: "struggling",
        note: "Mia says went, saw",
        firstSeen: ago(30),
        lastSeen: ago(2),
        lessonIds: ["les-1", "les-2"],
        evidence: [
          { at: ago(30), source: "lesson", lessonId: "les-1", status: "struggling" },
          { at: ago(2), source: "homework", lessonId: "les-2", right: 2, total: 4 },
        ],
        mistakes: [{ at: ago(2), lessonId: "les-2", asked: "go ->", answered: "goed", correct: "went" }],
      },
    ],
    redo: [
      { fromLesson: "les-2", kind: "choose", topic: "past simple", asked: "go", answered: "goed", savedAt: ago(2) },
      { fromLesson: "les-1", kind: "choose", topic: "past simple", asked: "see", answered: "seed", savedAt: ago(20), usedIn: "les-2" },
    ],
    schedule: {
      enabled: true,
      reviewDays: [3],
      time: "17:30",
      timezone: "Asia/Shanghai",
      minutes: 10,
      maxPerWeek: 2,
      mode: "approval",
      updatedAt: ago(10),
      log: [{ slot: "2026-11-28", at: ago(3), outcome: "sent", lessonId: "les-2", reason: "Made and sent." }],
    },
    brief: { at: ago(1), headline: "Mia did well", covered: [], practiceDone: [], recurringMistakes: [], improving: [], needsPractice: [], unfinished: [], warmup: "Chat", objectives: [], model: "m" },
    pilot: { startedAt: ago(20), weeks: 3, notes: [{ week: "1", tutor: "private week note" }] },
    teaching: { instructions: "always start with a song" },
    ...over,
  };
}

function fictionalLesson(over = {}) {
  return {
    id: "les-1",
    title: "Animals",
    studentId: "stu-mia",
    mode: "online",
    language: "en-US",
    capture: "both",
    createdAt: ago(40),
    startedAt: ago(40),
    endedAt: ago(40),
    interruptions: [],
    transcript: [{ t: 1000, text: "Well done, Mia! What did you see?", speaker: "tutor" }],
    debrief: [{ promptId: "struggle", text: "Mia mixed up went and goed" }],
    debriefTranscript: [{ t: 0, text: "Mia mixed up went and goed" }],
    summary: { covered: ["animals"], struggles: [], improvements: [], teachingSignals: [], whatMatters: "Past tense", nextLesson: [], generatedAt: ago(40), model: "m" },
    skillsAppliedAt: ago(39),
    ...over,
  };
}

// ---------------------------------------------------------------------------
// Who may reach a child's homework
// ---------------------------------------------------------------------------

test("homework: the owning tutor and the admin get in; another tutor does not", () => {
  const student = fictionalStudent();
  const lesson = fictionalLesson({ homework: { focus: "", sentAt: ago(1), exercises: [] } });
  const base = { lesson, student, familyId: null, key: null };
  assert.equal(homeworkViewer({ ...base, staff: { role: "tutor", id: "tutor-a" } }), "tutor");
  assert.equal(homeworkViewer({ ...base, staff: { role: "admin", id: "superadmin" } }), "tutor");
  assert.equal(homeworkViewer({ ...base, staff: { role: "tutor", id: "tutor-b" } }), null);
});

test("homework: the child's link or sign-in only once sent; another child's key never", () => {
  const student = fictionalStudent();
  const draft = fictionalLesson({ homework: { focus: "", exercises: [] } });
  const sent = fictionalLesson({ homework: { focus: "", sentAt: ago(1), exercises: [] } });
  const asks = (lesson, extra) => homeworkViewer({ lesson, student, staff: null, familyId: null, key: null, ...extra });
  assert.equal(asks(draft, { key: "child-key-111" }), null);
  assert.equal(asks(sent, { key: "child-key-111" }), "child");
  assert.equal(asks(sent, { familyId: "stu-mia" }), "child");
  assert.equal(asks(sent, { familyId: "stu-other" }), null);
  assert.equal(asks(sent, { key: "someone-elses-key" }), null);
  assert.equal(asks(sent, { key: "" }), null);
});

test("homework: the parent's link sees finished homework as a parent - never as the child who answers", () => {
  const student = fictionalStudent();
  const exercises = [{ kind: "choose", topic: "t", rounds: [] }];
  const open = fictionalLesson({ homework: { focus: "", sentAt: ago(2), exercises } });
  const done = fictionalLesson({
    homework: { focus: "", sentAt: ago(2), exercises, results: [{ kind: "choose", topic: "t", right: 1, total: 1, finishedAt: ago(1) }] },
  });
  const asks = (lesson) => homeworkViewer({ lesson, student, staff: null, familyId: null, key: "parent-key-222" });
  assert.equal(asks(open), null);
  // The answer and result routes take only "child": a parent link can no longer replay a game.
  assert.equal(asks(done), "parent");
});

test("homework: an archived child's family is shut out; the tutor still sees it", () => {
  const student = fictionalStudent({ archivedAt: ago(1) });
  const lesson = fictionalLesson({ homework: { focus: "", sentAt: ago(2), exercises: [] } });
  assert.equal(homeworkViewer({ lesson, student, staff: null, familyId: "stu-mia", key: "child-key-111" }), null);
  assert.equal(homeworkViewer({ lesson, student, staff: { role: "tutor", id: "tutor-a" }, familyId: null, key: null }), "tutor");
});

test("homework: a group's shared recording is no child's homework", () => {
  const student = fictionalStudent();
  const lesson = fictionalLesson({ kind: "group", homework: { focus: "", sentAt: ago(1), exercises: [] } });
  assert.equal(homeworkViewer({ lesson, student, staff: null, familyId: "stu-mia", key: null }), null);
});

// ---------------------------------------------------------------------------
// What the family pages are given
// ---------------------------------------------------------------------------

test("family view: the tutor's private notes and other tutor-only fields are not there", () => {
  const view = forFamily(fictionalStudent());
  const text = JSON.stringify(view);
  for (const secret of [NOTE, "more speaking", "Loves dragons", "spiders", "salt:hash", "A. Parent", "private week note", "always start with a song", "Mia did well", "Made and sent."]) {
    assert.ok(!text.includes(secret), `family view leaks: ${secret}`);
  }
  // What the pages need stays.
  assert.equal(view.name, "Mia Chen");
  assert.equal(view.profile.age, 9);
  assert.equal(view.profile.look, "game");
  assert.equal(view.skills.length, 1);
  assert.equal(view.schedule.timezone, "Asia/Shanghai");
});

test("family view: a lesson without transcript, debrief, summary, unsent message or unpicked pictures", () => {
  const lesson = fictionalLesson({
    request: "extra work because she was upset",
    planCheck: { done: [], partial: [], missed: [], at: ago(1) },
    parentMessage: { en: "Draft for the parent", zh: "", generatedAt: ago(1), model: "m" },
    homework: { focus: "Say went", sentAt: ago(1), exercises: [], imageFile: "les-1-a.jpg", candidates: ["les-1-b.jpg"] },
  });
  const view = forFamilyLesson(lesson);
  assert.deepEqual(view.transcript, []);
  assert.deepEqual(view.debrief, []);
  assert.deepEqual(view.debriefTranscript, []);
  for (const key of ["summary", "planCheck", "request", "parentMessage"]) assert.equal(view[key], undefined, key);
  assert.equal(view.homework.candidates, undefined);
  assert.equal(view.homework.imageFile, "les-1-a.jpg");
  const sent = forFamilyLesson({ ...lesson, parentMessage: { ...lesson.parentMessage, copiedAt: ago(0) } });
  assert.equal(sent.parentMessage.en, "Draft for the parent");
});

// ---------------------------------------------------------------------------
// The tutor's private notes never reach a model
// ---------------------------------------------------------------------------

test("private notes: no learner description or programme text carries them", () => {
  const student = fictionalStudent();
  const facts = learnerFacts(student.profile, "likes drawing");
  const outputs = [
    JSON.stringify(facts),
    describeLearner(student.name, student.profile, "likes drawing"),
    describeLearners([plannerLearner(facts)]),
    describePreferences(student.profile),
    preferenceLines(student.profile).join("\n"),
  ];
  for (const out of outputs) assert.ok(!out.includes(NOTE.slice(0, 15)), out.slice(0, 80));
});

test("private notes: only the profile's own code and the tutor's form name the field", () => {
  // A new prompt builder that reads profile.tutorNotes fails here first.
  const allowed = new Set(["src/lib/types.ts", "src/lib/profile.ts", "src/components/ProfileFields.tsx"]);
  const found = [];
  const walk = (dir) => {
    for (const name of readdirSync(dir)) {
      const file = path.join(dir, name);
      if (statSync(file).isDirectory()) walk(file);
      else if (/\.tsx?$/.test(name) && readFileSync(file, "utf8").includes("tutorNotes")) {
        found.push(path.relative(ROOT, file).split(path.sep).join("/"));
      }
    }
  };
  walk(path.join(ROOT, "src"));
  assert.deepEqual(found.filter((f) => !allowed.has(f)), []);
});

/**
 * The model calls themselves, with DeepSeek replaced by a stub that records
 * what was sent. Run from an empty folder so the usage log writes nowhere real.
 */
async function capturingModel(reply) {
  const sent = [];
  process.chdir(mkdtempSync(path.join(tmpdir(), "aloudli-privacy-")));
  process.env.DEEPSEEK_API_KEY = "test-only";
  globalThis.fetch = async (_url, init) => {
    sent.push(String(init?.body ?? ""));
    return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(reply) } }], usage: {} }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  };
  return sent;
}

test("model calls: notes never sent; the name kept out of the tutor-only calls and put back in the answer", async () => {
  const sent = await capturingModel({
    covered: ["animals"],
    struggles: [{ what: "past tense", evidence: "LEARNER: I goed" }],
    improvements: [],
    teachingSignals: [],
    whatMatters: "Learner needs the past tense.",
    nextLesson: [],
    homeworkFocus: "Say went.",
  });
  const { summarizeLesson } = await import("../src/lib/summarize.ts");
  const { writeBrief } = await import("../src/lib/brief.ts");
  const { makeTheme } = await import("../src/lib/themeGen.ts");
  const { draftParentReport } = await import("../src/lib/parentReport.ts");

  const student = fictionalStudent();
  const lesson = fictionalLesson({ createdAt: new Date().toISOString() });

  const summary = await summarizeLesson(lesson, student);
  assert.equal(summary.whatMatters, "Mia Chen needs the past tense.");
  assert.equal(summary.struggles[0].evidence, "Mia Chen: I goed");
  const summaryCall = sent.at(-1);
  assert.ok(!summaryCall.includes("Mia"), "the summary call names the child");

  const before = sent.length;
  await writeBrief(student, [lesson]).catch(() => {});
  assert.ok(sent.length > before);
  assert.ok(sent.slice(before).every((body) => !body.includes("Mia")), "the brief call names the child");

  await makeTheme(student).catch(() => {});
  await draftParentReport(student, [lesson], "2026-11-23", "2026-11-29").catch(() => {});

  assert.ok(sent.length >= 4);
  for (const body of sent) assert.ok(!body.includes("NOTE-ZEBRA"), "a model call carried the private notes");
});

// ---------------------------------------------------------------------------
// The name stand-in
// ---------------------------------------------------------------------------

test("redact: whole name, parts, capitals and possessives; ordinary words left alone", () => {
  assert.deepEqual(nameForms("  Mia   Chen "), ["Mia Chen", "Chen", "Mia"]);
  assert.equal(maskName("Well done, Mia! MIA CHEN: I goed. Mia's turn.", "Mia Chen"), "Well done, Learner! Learner: I goed. Learner's turn.");
  assert.equal(maskName("Will said I will go", "Will"), "Learner said I will go");
  assert.equal(maskName("Miami is far", "Mia"), "Miami is far");
  assert.equal(maskName("今天小明读书", "小明"), "今天Learner读书");
  assert.equal(maskName("nothing to hide", ""), "nothing to hide");
  assert.equal(unmaskName("Learner did well; the learner smiled. LEARNER: yes", "Mia Chen"), "Mia Chen did well; the learner smiled. Mia Chen: yes");
});

test("redact: deep copies change strings only, never keys or numbers", () => {
  const masked = maskNameDeep({ Mia: "Mia", n: 3, list: ["Hi Mia"] }, "Mia");
  assert.deepEqual(masked, { Mia: "Learner", n: 3, list: ["Hi Learner"] });
  assert.deepEqual(unmaskNameDeep(masked, "Mia"), { Mia: "Mia", n: 3, list: ["Hi Mia"] });
});

// ---------------------------------------------------------------------------
// Transcript retention
// ---------------------------------------------------------------------------

test("retention: off unless a whole number of days is set", () => {
  for (const v of [undefined, "", " ", "0", "-3", "abc", "2.5"]) assert.equal(retentionDays(v), null, String(v));
  assert.equal(retentionDays("30"), 30);
});

test("retention: only finished, old lessons whose work is done", () => {
  const done = fictionalLesson();
  assert.equal(transcriptKeptBecause(done, NOW, null), "off");
  assert.equal(transcriptDue(done, NOW, 30), true);
  assert.equal(transcriptKeptBecause(done, NOW, 60), "too recent");
  assert.equal(transcriptKeptBecause({ ...done, summary: undefined }, NOW, 30), "no summary yet");
  assert.equal(transcriptKeptBecause({ ...done, skillsAppliedAt: undefined }, NOW, 30), "skills not reviewed");
  assert.equal(transcriptKeptBecause({ ...done, endedAt: undefined }, NOW, 30), "not finished");
  assert.equal(
    transcriptKeptBecause({ ...done, planCard: { planId: "p", cardId: "c" } }, NOW, 30),
    "plan check not done",
  );
  assert.equal(transcriptKeptBecause({ ...done, transcript: [], debriefTranscript: [] }, NOW, 30), "nothing to clear");
  const group = fictionalLesson({ kind: "group", summary: undefined, skillsAppliedAt: undefined });
  assert.equal(transcriptKeptBecause(group, NOW, 30), "not split yet");
  assert.equal(transcriptDue({ ...group, groupLessonIds: ["les-9"] }, NOW, 30), true);
});

test("retention: clearing keeps the summary and the debrief answers", () => {
  const lesson = { ...fictionalLesson(), ...clearedTranscript(ago(0)) };
  assert.deepEqual(lesson.transcript, []);
  assert.deepEqual(lesson.debriefTranscript, []);
  assert.equal(lesson.summary.whatMatters, "Past tense");
  assert.equal(lesson.debrief.length, 1);
  assert.equal(transcriptDue(lesson, NOW, 1), false);
});

// ---------------------------------------------------------------------------
// Permanent deletion
// ---------------------------------------------------------------------------

test("deletion: a learner takes their lessons, notes and own plan; a group keeps the others", () => {
  const mia = fictionalStudent();
  const lessons = [
    fictionalLesson({ id: "les-1" }),
    fictionalLesson({ id: "les-2" }),
    fictionalLesson({ id: "les-other", studentId: "stu-leo" }),
    fictionalLesson({ id: "les-mia-from-group", groupId: "grp-1" }),
  ];
  const groupLessons = [
    fictionalLesson({
      id: "grp-1",
      kind: "group",
      studentId: "stu-mia",
      groupStudentIds: ["stu-mia", "stu-leo"],
      groupLessonIds: ["les-mia-from-group", "les-leo-from-group"],
      transcript: [
        { t: 1, text: "I goed", who: "stu-mia" },
        { t: 2, text: "I went", who: "stu-leo" },
        { t: 3, text: "Good", who: "tutor" },
      ],
    }),
    fictionalLesson({ id: "grp-2", kind: "group", studentId: "stu-mia", groupStudentIds: ["stu-mia"] }),
    fictionalLesson({ id: "grp-3", kind: "group", studentId: "stu-leo", groupStudentIds: ["stu-leo", "stu-zoe"] }),
  ];
  const reports = [
    { id: "rep-1", studentId: "stu-mia", lessonIds: ["les-1"] },
    { id: "rep-2", studentId: "stu-leo", lessonIds: ["les-other"] },
  ];
  const plans = [
    { id: "plan-mia", tutorId: "tutor-a", studentId: "stu-mia", cards: [], durationMinutes: 45, createdAt: ago(9) },
    { id: "plan-grp", tutorId: "tutor-a", groupId: "g", cards: [{ id: "c1", lessonId: "les-1" }, { id: "c2", lessonId: "les-other" }], durationMinutes: 45, createdAt: ago(9) },
  ];
  const groups = [
    { id: "g", tutorId: "tutor-a", name: "Tigers", studentIds: ["stu-mia", "stu-leo"], createdAt: ago(9) },
    { id: "h", tutorId: "tutor-a", name: "Lions", studentIds: ["stu-leo", "stu-zoe"], createdAt: ago(9) },
  ];
  const d = studentDeletion(mia, { lessons, groupLessons, reports, plans, groups });
  assert.deepEqual(d.lessonIds, ["les-1", "les-2", "les-mia-from-group"]);
  assert.deepEqual(d.reportIds, ["rep-1"]);
  assert.deepEqual(d.planIds, ["plan-mia"]);
  assert.deepEqual(d.planCards, [{ planId: "plan-grp", cardIds: ["c1"] }]);
  assert.deepEqual(d.groupIds, ["g"]);
  const [shared, alone] = d.groupLessons;
  assert.equal(d.groupLessons.length, 2);
  assert.equal(shared.id, "grp-1");
  assert.equal(shared.patch.studentId, "stu-leo");
  assert.deepEqual(shared.patch.groupStudentIds, ["stu-leo"]);
  assert.deepEqual(shared.patch.groupLessonIds, ["les-leo-from-group"]);
  assert.deepEqual(shared.patch.transcript.map((s) => s.who), ["stu-leo", "tutor"]);
  assert.deepEqual(alone, { id: "grp-2", remove: true });
});

test("deletion: what is left of the learner record forgets the lessons", () => {
  const change = withoutLessons(fictionalStudent(), new Set(["les-2"]));
  const skill = change.skills[0];
  assert.deepEqual(skill.lessonIds, ["les-1"]);
  assert.deepEqual(skill.evidence.map((e) => e.lessonId), ["les-1"]);
  assert.deepEqual(skill.mistakes, []);
  assert.equal(skill.status, "struggling");
  assert.deepEqual(change.redo.map((r) => r.fromLesson), ["les-1"]);
  assert.equal(change.redo[0].usedIn, undefined);
  assert.equal(change.schedule.log[0].lessonId, undefined);
  assert.ok("brief" in change && change.brief === undefined);
  assert.equal(withoutLessons(fictionalStudent({ brief: undefined }), new Set(["les-unknown"])), null);
});

test("deletion: one lesson - drafts go, a note the parents saw keeps its text, the group forgets it", () => {
  const reports = [
    { id: "draft", lessonIds: ["les-1", "les-2"] },
    { id: "seen", lessonIds: ["les-1", "les-2"], approvedAt: ago(3) },
    { id: "other", lessonIds: ["les-3"] },
  ];
  assert.deepEqual(reportsTouching(reports, new Set(["les-1"])), { remove: ["draft"], unlink: [{ id: "seen", lessonIds: ["les-2"] }] });
  const lesson = fictionalLesson({ id: "les-mia-from-group", groupId: "grp-1" });
  const groupLesson = fictionalLesson({ id: "grp-1", kind: "group", groupLessonIds: ["les-mia-from-group", "les-leo"] });
  const d = lessonDeletion(lesson, { groupLesson, reports: [], plans: [] });
  assert.deepEqual(d.groupLesson, { id: "grp-1", groupLessonIds: ["les-leo"] });
  assert.equal(groupLessonWithout(fictionalLesson({ kind: "group", groupStudentIds: ["x"] , studentId: "x"}), "stu-mia", new Set()), null);
});

// ---------------------------------------------------------------------------
// The learning memory's own records (F01-T06/T07) are the tutor's too
// ---------------------------------------------------------------------------

const removedEntry = (lessonId) => ({
  at: ago(2),
  by: "tutor-a",
  reason: "her brother played this one",
  evidence: { at: ago(3), source: "homework", lessonId, right: 1, total: 4 },
});
const logEntry = (lessonId) => ({ at: ago(2), source: "correction", by: "tutor-a", studentId: "stu-mia", lessonId, reason: "wrong child in the room" });

test("family view: the memory's change log, removed evidence and undo reasons are not there", () => {
  const base = fictionalStudent();
  const student = {
    ...base,
    skills: base.skills.map((s) => ({ ...s, removed: [removedEntry("les-1")] })),
    memoryLog: [logEntry("les-1")],
  };
  const text = JSON.stringify(forFamily(student));
  assert.ok(!text.includes("her brother") && !text.includes("wrong child"));
  assert.equal(forFamily(student).skills.length, 1);
  const lesson = forFamilyLesson(fictionalLesson({ skillsUndone: { at: ago(1), by: "tutor-a", reason: "taught to the wrong child" } }));
  assert.equal(lesson.skillsUndone, undefined);
});

test("deleting a lesson also takes its removed evidence and change-log entries", () => {
  const base = fictionalStudent();
  const student = {
    ...base,
    skills: base.skills.map((s) => ({ ...s, removed: [removedEntry("les-1"), removedEntry("les-keep")] })),
    memoryLog: [logEntry("les-1"), logEntry("les-keep"), { ...logEntry(undefined), lessonId: undefined }],
  };
  const out = withoutLessons(student, new Set(["les-1"]));
  assert.deepEqual(out.skills[0].removed.map((r) => r.evidence.lessonId), ["les-keep"]);
  assert.deepEqual(out.memoryLog.map((e) => e.lessonId), ["les-keep", undefined]);
});
