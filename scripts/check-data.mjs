/**
 * Read-only check of a data folder against the app's current readers (F01-T11).
 *
 *   node --import ./scripts/ts-resolve.mjs scripts/check-data.mjs <data folder> [--json] [--all] [--now <ISO time>]
 *
 * Every record is loaded and put through the same functions the app uses to
 * read it - the profile check, the skill states, the evidence readers, the
 * family's copy, the analytics, the plan points, the group membership - so a
 * record the new code cannot read is found here, before a tutor finds it.
 *
 * It reports counts and record ids only: never a name, a wish, an answer or
 * any other text from the records, so the output can be pasted into a report.
 * A skill is named by its learner's id and its place in the list, because a
 * stored skill id is made from the skill's topic.
 *
 * It never writes. Nothing here opens a file for writing, and the tests check
 * that a folder is byte for byte the same after a run. There is no default
 * folder on purpose: it reads only what it is pointed at.
 *
 * Exit code: 0 when every record reads and the family copy holds nothing of
 * the tutor's; 2 when either fails; 1 when the checker itself could not run.
 */
import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";

import { RULES_VERSION, assessSkill, mistakeType } from "../src/lib/evidence.ts";
import { blueprintPlaces } from "../src/lib/lessonCheck.ts";
import { describeBlueprint, reviewLines } from "../src/lib/blueprint.ts";
import { cardPoints } from "../src/lib/coverage.ts";
import { LESSON_FIELDS, STUDENT_FIELDS, forFamily, forFamilyLesson } from "../src/lib/familyView.ts";
import { membershipOf } from "../src/lib/groupContext.ts";
import { homeworkDone, resultScore } from "../src/lib/homework.ts";
import { describeLearner, learnerFacts } from "../src/lib/learnerContext.ts";
import { memoryForTutor, skillMemory } from "../src/lib/learningMemory.ts";
import { analyseLearner, forWeeklyNote } from "../src/lib/learningOutputs.ts";
import * as Memory from "../src/lib/memory.ts";
import { childMemory } from "../src/lib/planMemory.ts";
import { LEARNING_MAX, PARENT_WISH_MAX, legacyPlanWishes, readProfile } from "../src/lib/profile.ts";
import { levelCandidate, suggestionsForTutor } from "../src/lib/suggestions.ts";
import { conceptOfSkill } from "../src/lib/taxonomy.ts";
import { describeTeaching, readTeaching, teachingFor } from "../src/lib/teaching.ts";
import { ALL_EXERCISE_KINDS, SKILL_AREAS } from "../src/lib/types.ts";
import { parentWeek, studentWeek } from "../src/lib/week.ts";

const { memoryState, withIds } = Memory;

/** The record folders under data/, as store.ts names them. */
export const FOLDERS = ["tutors", "students", "lessons", "plans", "groups", "reports"];

const sha = (text) => createHash("sha256").update(text).digest("hex");

// ---------------------------------------------------------------------------
// Loading
// ---------------------------------------------------------------------------

/**
 * Every record in the folder, by kind and id, with the text and hash it was
 * read from (the migration compares them before it writes). A folder that is
 * not there is empty: store.ts makes them only when first needed.
 */
export async function loadData(dir) {
  const data = { dir, records: {}, files: {}, failures: [], stray: 0, mismatched: [] };
  for (const kind of FOLDERS) {
    data.records[kind] = new Map();
    data.files[kind] = new Map();
    let names = [];
    try {
      names = await readdir(path.join(dir, kind));
    } catch {
      continue;
    }
    for (const name of names.sort()) {
      // A crash between write and rename leaves one of these (store.ts writeJson). Harmless, but worth knowing.
      if (name.endsWith(".tmp")) {
        data.stray++;
        continue;
      }
      if (!name.endsWith(".json")) continue;
      const id = name.slice(0, -".json".length);
      const file = path.join(dir, kind, name);
      const text = await readFile(file, "utf8");
      let value;
      try {
        value = JSON.parse(text);
      } catch {
        // The parser's message quotes the file: say only that it failed.
        data.failures.push({ kind, id, why: "not valid JSON" });
        continue;
      }
      if (!value || typeof value !== "object" || Array.isArray(value) || typeof value.id !== "string") {
        data.failures.push({ kind, id, why: "not a record (no id)" });
        continue;
      }
      // store.ts finds a record by its file name; a different id inside means two names for one record.
      if (value.id !== id) data.mismatched.push(`${kind}/${id}`);
      data.records[kind].set(id, value);
      data.files[kind].set(id, { file, text, sha: sha(text) });
    }
  }
  return data;
}

// ---------------------------------------------------------------------------
// What is reported
// ---------------------------------------------------------------------------

/** Plain words for every finding, so the output reads without this file open. */
export const LABELS = {
  // legacy: older records the new code reads by a rule of its own
  "skill-no-id": "Skills without a stored id (given the same id each time they are read)",
  "skill-area-comprehension": 'Skills with the older area "comprehension" (still read; new skills say reading or listening)',
  "evidence-no-kind": "Homework or review results without the game kind (read as the weakest level, recognition)",
  "skill-lesson-only": "Skills whose lessons left no evidence entry (the tutor's status is read once, as a lesson)",
  "plan-wish-in-effect": "Plans whose parents' wish is still read as an older note (no child on the plan has one on the profile)",
  "group-no-membership": "Saved groups without a membership history (members read as there from the group's start)",
  "plancheck-no-unclear": 'Plan checks from before "unclear" existed (unsure points were counted as missed)',
  "card-materials-no-blueprint": "Plan cards with materials but no lesson design (built the old way; still shown as they are)",
  // meaning: what reads differently under the new rules
  "state-differs": "Skills whose new learning state says something different from the memory state shown before",
  "programme-now-mandatory": "Learners whose parents' requirement, curriculum or content requirements are now MANDATORY lines (before: worked in where they fit)",
  "plan-wish-shadowed": "Plans whose parents' wish is no longer read, because a child on the plan has one on the profile",
  "plan-wish-shadowed-differs": "  ... of which the plan's wish and the profile's differ in words",
  "plan-wish-too-long": `Plan wishes longer than the profile allows (${PARENT_WISH_MAX} characters): cannot be copied without cutting`,
  "mistake-technical": 'Mistakes now read as technical ("(nothing)" arrived): taken out of the game\'s total, never wrong',
  "synonym-skills": "Learners with two skills that are one concept (e.g. past simple / simple past): worth a merge; a third name for it now matches the first",
  // links between records
  "orphan-student": "Learners whose tutor is not there",
  "orphan-lesson": "Lessons whose learner is not there",
  "orphan-plan": "Plans whose learner or group is not there",
  "orphan-report": "Weekly notes whose learner is not there",
  "group-missing-student": "Saved groups naming a learner who is not there",
  "cross-tutor": "Plans or groups naming another tutor's learner",
  "lesson-plan-missing": "Lessons taught from a plan card that is not there",
  "card-lesson-missing": "Plan cards pointing at a lesson that is not there",
  "duplicate-skill-id": "Learners with two skills that have the same id",
  "blueprint-bad-ref": "Lesson designs whose activities name an objective that is not there, or repeat an id",
  "id-mismatch": "Records whose id differs from the file name",
  // privacy
  "family-view-leak": "Learners or lessons whose family copy still holds something of the tutor's (must be 0)",
  // what a rollback to the version before wave 1 would lose
  "rollback-profile-fields": "Profiles with first language, interests, background or private notes: the older profile form drops them on its next save",
  "rollback-removed-evidence": "Skills with results the tutor took out: an older merge of skills drops that record",
  "rollback-group-membership": "Saved groups with a membership history: member changes made on the older version are not added to it",
};

/** Profile fields the version before wave 1 does not know, and so does not keep on a save. */
const NEWER_PROFILE = ["nativeLanguage", "interests", "background", "tutorNotes"];

/** The old memory states and the new learning states that say the same thing to a tutor. */
const AGREES = {
  not_assessed: ["insufficient_evidence", "introduced"],
  learning: ["needs_practice", "introduced"],
  improving: ["developing", "introduced"],
  // Solid, but due again or slipping: either the newer word or the older one fits.
  needs_review: ["developing", "needs_practice", "demonstrated_strength"],
  retained: ["demonstrated_strength"],
};

/** Profile fields the family pages are given (familyView.ts PROFILE_KEPT). */
const FAMILY_PROFILE = new Set(["age", "level", "look", "shortTasks"]);
/** Student and lesson fields that are the tutor's alone (familyView.ts). */
const TUTOR_ONLY = Object.keys(STUDENT_FIELDS).filter((k) => STUDENT_FIELDS[k] === "tutor");
const TUTOR_ONLY_LESSON = Object.keys(LESSON_FIELDS).filter((k) => LESSON_FIELDS[k] === "tutor");
const PROFILE_FIELDS = new Set([
  "age", "level", "goal", "about", "shortTasks", "look", "parentWish",
  "nativeLanguage", "interests", "background", "tutorNotes", "changed", "learning",
]);
const LEARNING_FIELDS = new Set([...Object.keys(LEARNING_MAX), "difficulty", "approval"]);
const STATUSES = new Set(["struggling", "improving", "solid"]);
const SOURCES = new Set(["lesson", "homework", "review", "tutor"]);
const LESSON_KINDS = new Set(["intro", "group", "practice"]);
const CARD_STATUSES = new Set(["planned", "done", "moved"]);
const KINDS = new Set(ALL_EXERCISE_KINDS);
const AREAS = new Set(SKILL_AREAS);

const isStr = (v) => typeof v === "string";
const isArr = Array.isArray;
const isObj = (v) => Boolean(v) && typeof v === "object" && !isArr(v);
const norm = (t) => t.trim().toLowerCase().replace(/\s+/g, " ");

function findings() {
  const sections = { shape: new Map(), legacy: new Map(), meaning: new Map(), integrity: new Map(), privacy: new Map(), rollback: new Map() };
  const add = (section, code, ref, n = 1) => {
    const entry = sections[section].get(code) ?? { count: 0, ids: [] };
    entry.count += n;
    if (ref && !entry.ids.includes(ref)) entry.ids.push(ref);
    sections[section].set(code, entry);
  };
  return { sections, add };
}

/** Run one reader; on a throw, note its name - never its message, which can quote a record. */
function attempt(failed, name, fn) {
  try {
    return fn();
  } catch {
    failed.push(name);
    return undefined;
  }
}

// ---------------------------------------------------------------------------
// The check
// ---------------------------------------------------------------------------

export async function checkData(dir, opts = {}) {
  const now = opts.now ?? new Date().toISOString();
  const nowMs = Date.parse(now);
  const data = await loadData(dir);
  const { sections, add } = findings();
  const failures = data.failures.map((f) => ({ ...f }));
  const failedReaders = (kind, id, names) => names.length && failures.push({ kind, id, why: `readers failed: ${[...new Set(names)].join(", ")}` });
  const stateTable = {};
  const { tutors, students, lessons, plans, groups, reports } = data.records;
  for (const ref of data.mismatched) add("integrity", "id-mismatch", ref);

  const shape = (kind, id, field, ok) => {
    if (!ok) add("shape", `${kind}.${field}`, id);
  };

  // --- tutors ---------------------------------------------------------------
  for (const [id, t] of tutors) {
    for (const f of ["email", "name", "passwordHash", "createdAt"]) shape("tutors", id, f, isStr(t[f]));
    shape("tutors", id, "tokenVersion", typeof t.tokenVersion === "number");
    shape("tutors", id, "active", typeof t.active === "boolean");
    if (t.teaching !== undefined) shape("tutors", id, "teaching", readTeaching(t.teaching) !== null);
  }

  // --- lessons, grouped by learner as listLessons does -----------------------
  const lessonsOf = new Map();
  for (const [id, l] of lessons) {
    for (const f of ["title", "studentId", "createdAt"]) shape("lessons", id, f, isStr(l[f]));
    for (const f of ["transcript", "debrief", "debriefTranscript", "interruptions"]) shape("lessons", id, f, isArr(l[f]));
    if (l.kind !== undefined) shape("lessons", id, "kind", LESSON_KINDS.has(l.kind));
    if (l.kind === "group") shape("lessons", id, "groupStudentIds", isArr(l.groupStudentIds));
    if (l.homework !== undefined) {
      shape("lessons", id, "homework", isObj(l.homework));
      const results = l.homework?.results;
      if (results !== undefined) {
        shape("lessons", id, "homework.results", isArr(results) && results.every((r) => isObj(r) && KINDS.has(r.kind) && typeof r.total === "number"));
      }
    }
    if (l.planCheck !== undefined) {
      const c = l.planCheck;
      shape("lessons", id, "planCheck", isObj(c) && isArr(c.done) && isArr(c.partial) && isArr(c.missed));
      if (isObj(c) && c.unclear === undefined) add("legacy", "plancheck-no-unclear", id);
    }
    if (isStr(l.studentId) && !students.has(l.studentId)) add("integrity", "orphan-lesson", id);
    if (l.planCard) {
      const plan = plans.get(l.planCard.planId);
      if (!plan || !(plan.cards ?? []).some((c) => c.id === l.planCard.cardId)) add("integrity", "lesson-plan-missing", id);
    }

    const failed = [];
    const family = attempt(failed, "forFamilyLesson", () => forFamilyLesson(l));
    if (family && (family.transcript?.length || family.debrief?.length || TUTOR_ONLY_LESSON.some((k) => family[k] !== undefined) || family.review?.reason)) {
      add("privacy", "family-view-leak", `lessons/${id}`);
    }
    attempt(failed, "homeworkDone", () => homeworkDone(l.homework));
    attempt(failed, "resultScore", () => (l.homework?.results ?? []).forEach((r) => resultScore(r, "first")));
    failedReaders("lessons", id, failed);

    if (l.kind !== "group" && isStr(l.studentId)) lessonsOf.set(l.studentId, [...(lessonsOf.get(l.studentId) ?? []), l]);
  }

  // --- students -----------------------------------------------------------------
  let skillCount = 0;
  for (const [id, s] of students) {
    for (const f of ["tutorId", "name", "createdAt", "studentKey", "parentKey"]) shape("students", id, f, isStr(s[f]));
    shape("students", id, "skills", isArr(s.skills));
    if (isStr(s.tutorId) && !tutors.has(s.tutorId)) add("integrity", "orphan-student", id);

    const p = s.profile;
    if (p !== undefined) {
      // readProfile is the profile form's own check: what it refuses, a save would refuse too.
      shape("students", id, "profile", isObj(p) && readProfile(p) !== null);
      if (isObj(p)) {
        shape("students", id, "profile.unknownField", Object.keys(p).every((k) => PROFILE_FIELDS.has(k)));
        if (p.parentWish !== undefined) shape("students", id, "profile.parentWish", isStr(p.parentWish) && p.parentWish.length <= PARENT_WISH_MAX);
        if (p.learning !== undefined) {
          const l = p.learning;
          shape("students", id, "profile.learning", isObj(l) && Object.entries(l).every(([k, v]) => LEARNING_FIELDS.has(k) && (k === "approval" ? typeof v === "boolean" : isStr(v))));
        }
        if (p.parentWish?.trim?.() || p.learning?.curriculum?.trim?.() || p.learning?.requirements?.trim?.()) add("meaning", "programme-now-mandatory", id);
        if (NEWER_PROFILE.some((k) => p[k] !== undefined)) add("rollback", "rollback-profile-fields", id);
      }
    }
    if (s.teaching !== undefined) shape("students", id, "teaching", readTeaching(s.teaching) !== null);
    for (const f of ["memoryLog", "suggestions", "redo"]) if (s[f] !== undefined) shape("students", id, f, isArr(s[f]));

    const failed = [];
    const lessonList = (lessonsOf.get(id) ?? []).sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
    const groupLessons = [...new Set(lessonList.map((l) => l.groupId).filter(Boolean))].map((g) => lessons.get(g)).filter(Boolean);

    if (isArr(s.skills)) {
      const ided = attempt(failed, "withIds", () => withIds(s.skills)) ?? [];
      const seenIds = new Set();
      const concepts = new Set();
      s.skills.forEach((skill, i) => {
        skillCount++;
        const ref = `${id}#${i}`;
        if (!isObj(skill)) {
          shape("skills", ref, "record", false);
          return;
        }
        shape("skills", ref, "topic", isStr(skill.topic) && skill.topic.trim() !== "");
        shape("skills", ref, "status", STATUSES.has(skill.status));
        shape("skills", ref, "lessonIds", isArr(skill.lessonIds));
        shape("skills", ref, "firstSeen", isStr(skill.firstSeen));
        shape("skills", ref, "lastSeen", isStr(skill.lastSeen));
        if (skill.area !== undefined) shape("skills", ref, "area", AREAS.has(skill.area));
        if (skill.evidence !== undefined) {
          shape("skills", ref, "evidence", isArr(skill.evidence) && skill.evidence.every((e) => isObj(e) && isStr(e.at) && SOURCES.has(e.source) && isStr(e.lessonId) && (e.kind === undefined || KINDS.has(e.kind))));
        }
        if (skill.mistakes !== undefined) shape("skills", ref, "mistakes", isArr(skill.mistakes) && skill.mistakes.every((m) => isObj(m) && isStr(m.answered)));

        if (!skill.id) add("legacy", "skill-no-id", ref);
        if (isArr(skill.removed) && skill.removed.length) add("rollback", "rollback-removed-evidence", ref);
        if (skill.area === "comprehension") add("legacy", "skill-area-comprehension", ref);
        const evidence = isArr(skill.evidence) ? skill.evidence : [];
        const noKind = evidence.filter((e) => (e?.source === "homework" || e?.source === "review") && !e.kind).length;
        if (noKind) add("legacy", "evidence-no-kind", ref, noKind);
        if (isArr(skill.lessonIds) && skill.lessonIds.length && !evidence.some((e) => e?.source === "lesson")) add("legacy", "skill-lesson-only", ref);

        const withId = ided[i] ?? skill;
        if (withId.id) {
          if (seenIds.has(withId.id)) add("integrity", "duplicate-skill-id", id);
          seenIds.add(withId.id);
        }
        const concept = attempt(failed, "conceptOfSkill", () => conceptOfSkill(withId));
        if (concept) {
          if (concepts.has(concept.id)) add("meaning", "synonym-skills", id);
          concepts.add(concept.id);
        }
        const technical = attempt(failed, "mistakeType", () => (skill.mistakes ?? []).filter((m) => mistakeType(skill, m) === "technical").length) ?? 0;
        if (technical) add("meaning", "mistake-technical", ref, technical);

        const before = attempt(failed, "memoryState", () => memoryState(withId, now));
        const after = attempt(failed, "assessSkill", () => assessSkill(withId, now).state);
        attempt(failed, "skillMemory", () => skillMemory(withId, isArr(s.memoryLog) ? s.memoryLog : [], now));
        if (before && after) {
          const key = `${before} -> ${after}`;
          stateTable[key] = (stateTable[key] ?? 0) + 1;
          if (!AGREES[before]?.includes(after)) add("meaning", "state-differs", ref);
        }
      });
    }

    // The readers that put a whole learner together, as the pages and generators call them.
    const tutor = tutors.get(s.tutorId);
    attempt(failed, "learnerFacts", () => describeLearner("Learner", s.profile, ""));
    attempt(failed, "learnerFacts", () => learnerFacts(s.profile));
    attempt(failed, "teachingFor", () => describeTeaching(teachingFor(tutor?.teaching, [s.teaching]), "homework"));
    attempt(failed, "memoryForTutor", () => memoryForTutor(s, now));
    attempt(failed, "childMemory", () => childMemory(withIds(s.skills), { now }, Memory));
    attempt(failed, "analyseLearner", () => analyseLearner(s, lessonList, { now, groupLessons }));
    attempt(failed, "forWeeklyNote", () => forWeeklyNote(s, lessonList, { now }));
    attempt(failed, "suggestionsForTutor", () => suggestionsForTutor(s));
    attempt(failed, "levelCandidate", () => levelCandidate(s, now));
    attempt(failed, "studentWeek", () => studentWeek(s, lessonList, nowMs));
    attempt(failed, "parentWeek", () => parentWeek(s, lessonList, nowMs));
    const family = attempt(failed, "forFamily", () => forFamily(s));
    if (family) {
      const leaked =
        TUTOR_ONLY.some((k) => family[k] !== undefined) ||
        Object.keys(family.profile ?? {}).some((k) => !FAMILY_PROFILE.has(k)) ||
        Boolean(family.customStyle?.madeFrom) ||
        (isArr(family.skills) &&
          family.skills.some(
            (k) =>
              k?.removed !== undefined ||
              (isArr(k?.mistakes) && k.mistakes.some((m) => m?.typedBy !== undefined)) ||
              (isArr(k?.evidence) && k.evidence.some((e) => e?.by !== undefined || (e?.source === "tutor" && e?.note !== undefined))),
          ));
      if (leaked) add("privacy", "family-view-leak", `students/${id}`);
    }
    failedReaders("students", id, failed);
  }

  // --- groups ---------------------------------------------------------------------
  for (const [id, g] of groups) {
    for (const f of ["tutorId", "name", "createdAt"]) shape("groups", id, f, isStr(g[f]));
    shape("groups", id, "studentIds", isArr(g.studentIds) && g.studentIds.every(isStr));
    if (g.membership === undefined) add("legacy", "group-no-membership", id);
    else {
      shape("groups", id, "membership", isArr(g.membership) && g.membership.every((m) => isObj(m) && isStr(m.studentId) && isStr(m.from)));
      add("rollback", "rollback-group-membership", id);
    }
    for (const sid of isArr(g.studentIds) ? g.studentIds : []) {
      const member = students.get(sid);
      if (!member) add("integrity", "group-missing-student", id);
      else if (member.tutorId !== g.tutorId) add("integrity", "cross-tutor", `groups/${id}`);
    }
    const failed = [];
    attempt(failed, "membershipOf", () => membershipOf(g));
    failedReaders("groups", id, failed);
  }

  // --- plans ----------------------------------------------------------------------
  for (const [id, plan] of plans) {
    shape("plans", id, "tutorId", isStr(plan.tutorId));
    shape("plans", id, "learner", Boolean(plan.studentId) !== Boolean(plan.groupId));
    shape("plans", id, "durationMinutes", [30, 45, 60].includes(plan.durationMinutes));
    shape("plans", id, "cards", isArr(plan.cards));
    if (plan.parentWishes !== undefined) shape("plans", id, "parentWishes", isStr(plan.parentWishes));

    // The children the plan is for, as plans.ts studentsOf finds them: archived ones left out.
    const group = plan.groupId ? groups.get(plan.groupId) : undefined;
    const memberIds = plan.studentId ? [plan.studentId] : (group?.studentIds ?? []);
    if ((plan.studentId && !students.has(plan.studentId)) || (plan.groupId && !group)) add("integrity", "orphan-plan", id);
    if (plan.studentId && students.get(plan.studentId) && students.get(plan.studentId).tutorId !== plan.tutorId) add("integrity", "cross-tutor", `plans/${id}`);
    if (group && group.tutorId !== plan.tutorId) add("integrity", "cross-tutor", `plans/${id}`);
    const living = memberIds.map((sid) => students.get(sid)).filter((s) => s && !s.archivedAt);

    const failed = [];
    const wish = isStr(plan.parentWishes) ? plan.parentWishes.trim() : "";
    if (wish && !plan.archivedAt) {
      const read = attempt(failed, "legacyPlanWishes", () => legacyPlanWishes(plan.parentWishes, living.map((s) => s.profile)));
      if (read) add("legacy", "plan-wish-in-effect", id);
      else if (living.length) {
        add("meaning", "plan-wish-shadowed", id);
        const own = living.map((s) => s.profile?.parentWish).filter((w) => isStr(w) && w.trim());
        if (own.some((w) => norm(w) !== norm(wish))) add("meaning", "plan-wish-shadowed-differs", id);
      }
      if (wish.length > PARENT_WISH_MAX) add("meaning", "plan-wish-too-long", id);
    }

    for (const card of isArr(plan.cards) ? plan.cards : []) {
      const ref = `${id}/${card?.id}`;
      if (!isObj(card)) {
        shape("cards", ref, "record", false);
        continue;
      }
      for (const f of ["id", "topic", "goal", "updatedAt"]) shape("cards", ref, f, isStr(card[f]));
      shape("cards", ref, "words", isArr(card.words));
      shape("cards", ref, "status", CARD_STATUSES.has(card.status));
      if (card.lessonId && !lessons.has(card.lessonId)) add("integrity", "card-lesson-missing", ref);
      attempt(failed, "cardPoints", () => cardPoints(card));
      if (card.materials && !card.blueprint) add("legacy", "card-materials-no-blueprint", ref);
      if (card.blueprint) {
        const bp = card.blueprint;
        const ok = isObj(bp) && isArr(bp.objectives) && isArr(bp.activities) && isArr(bp.prerequisites);
        shape("cards", ref, "blueprint", ok);
        if (ok) {
          attempt(failed, "describeBlueprint", () => describeBlueprint(bp));
          attempt(failed, "reviewLines", () => reviewLines(bp));
          attempt(failed, "blueprintPlaces", () => blueprintPlaces(bp));
          // The plan check and later lessons refer to these ids (F03 BP): each must be there once.
          const objectiveIds = bp.objectives.map((o) => o?.id);
          const ids = [...objectiveIds, ...bp.activities.map((a) => a?.id)];
          const known = new Set(objectiveIds);
          const badRef = bp.activities.some((a) => !isArr(a?.objectives) || a.objectives.some((o) => !known.has(o)));
          if (badRef || new Set(ids).size !== ids.length) add("integrity", "blueprint-bad-ref", ref);
        }
      }
      if (card.blueprintHistory !== undefined) shape("cards", ref, "blueprintHistory", isArr(card.blueprintHistory));
    }
    failedReaders("plans", id, failed);
  }

  // --- weekly notes ---------------------------------------------------------------
  for (const [id, r] of reports) {
    shape("reports", id, "studentId", isStr(r.studentId));
    shape("reports", id, "body", isObj(r.body));
    shape("reports", id, "lessonIds", isArr(r.lessonIds));
    if (isStr(r.studentId) && !students.has(r.studentId)) add("integrity", "orphan-report", id);
  }

  const counts = {
    tutors: tutors.size,
    students: students.size,
    archivedStudents: [...students.values()].filter((s) => s.archivedAt).length,
    skills: skillCount,
    lessons: lessons.size,
    groupLessons: [...lessons.values()].filter((l) => l.kind === "group").length,
    plans: plans.size,
    archivedPlans: [...plans.values()].filter((p) => p.archivedAt).length,
    groups: groups.size,
    reports: reports.size,
  };
  // In the order LABELS lists them, so related lines sit together; shapes by name.
  const order = Object.keys(LABELS);
  const rank = (code) => (order.includes(code) ? order.indexOf(code) : order.length);
  const plain = (map) => Object.fromEntries([...map].sort(([a], [b]) => rank(a) - rank(b) || a.localeCompare(b)));
  return {
    dir,
    now,
    rulesVersion: RULES_VERSION,
    counts,
    strayTempFiles: data.stray,
    failures,
    shape: plain(sections.shape),
    legacy: plain(sections.legacy),
    meaning: plain(sections.meaning),
    integrity: plain(sections.integrity),
    privacy: plain(sections.privacy),
    rollback: plain(sections.rollback),
    stateTable: Object.fromEntries(Object.entries(stateTable).sort(([a], [b]) => a.localeCompare(b))),
  };
}

// ---------------------------------------------------------------------------
// Output
// ---------------------------------------------------------------------------

const IDS_SHOWN = 20;

function idList(ids, all) {
  const shown = all ? ids : ids.slice(0, IDS_SHOWN);
  const more = ids.length - shown.length;
  return shown.join(", ") + (more > 0 ? ` (+${more} more; --all lists them)` : "");
}

function section(title, entries, all, label = (code) => LABELS[code] ?? code) {
  const codes = Object.keys(entries);
  const lines = [`\n${title}: ${codes.length ? "" : "none"}`];
  for (const code of codes) {
    const { count, ids } = entries[code];
    lines.push(`  ${String(count).padStart(5)}  ${label(code)}`);
    if (ids.length) lines.push(`         ${idList(ids, all)}`);
  }
  return lines.join("\n");
}

/** The report in plain words. Ids and counts only. */
export function formatReport(r, { all = false } = {}) {
  const c = r.counts;
  const out = [
    `Data check (read-only): ${r.dir}`,
    `Read at ${r.now} with learning-state rules version ${r.rulesVersion}.`,
    `Records: ${c.tutors} tutors, ${c.students} learners (${c.archivedStudents} archived) with ${c.skills} skills, ` +
      `${c.lessons} lessons (${c.groupLessons} group), ${c.plans} plans (${c.archivedPlans} archived), ${c.groups} groups, ${c.reports} weekly notes.`,
    `Stray temp files (a write interrupted before its rename): ${r.strayTempFiles}`,
    `\n1. Records that fail to read: ${r.failures.length || "none"}`,
    ...r.failures.map((f) => `         ${f.kind}/${f.id}: ${f.why}`),
    section("2. Fields with an unexpected shape or value", r.shape, all, (code) => `${code.replace(".", ": ")}`),
    section("3. Legacy overlaps (read by a rule for older records)", r.legacy, all),
    section("4. What reads differently under the new rules", r.meaning, all),
    "\n   Old memory state -> new learning state, skills:",
    ...Object.entries(r.stateTable).map(([k, n]) => `  ${String(n).padStart(5)}  ${k}`),
    section("5. Links between records", r.integrity, all),
    section("6. Privacy: the family's copy", r.privacy, all),
    section("7. If the app were rolled back to before wave 1 (PR #2)", r.rollback, all),
  ];
  return out.join("\n");
}

/** Whether the run should fail a script: a record that cannot be read, or a family copy that leaks. */
export function failed(report) {
  return report.failures.length > 0 || Object.keys(report.privacy).length > 0;
}

export function parseArgs(argv) {
  const opts = { dir: undefined, json: false, all: false, now: undefined, rest: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--json") opts.json = true;
    else if (a === "--all") opts.all = true;
    else if (a === "--now") opts.now = argv[++i];
    else if (a.startsWith("--")) opts.rest.push(a);
    else if (!opts.dir) opts.dir = a;
    else opts.rest.push(a);
  }
  return opts;
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (!opts.dir || opts.rest.length) {
    console.error("Usage: node --import ./scripts/ts-resolve.mjs scripts/check-data.mjs <data folder> [--json] [--all] [--now <ISO time>]");
    process.exit(1);
  }
  if (opts.now && Number.isNaN(Date.parse(opts.now))) {
    console.error("--now needs an ISO time, e.g. 2026-12-01T12:00:00Z");
    process.exit(1);
  }
  const report = await checkData(path.resolve(opts.dir), { now: opts.now && new Date(opts.now).toISOString() });
  console.log(opts.json ? JSON.stringify(report, null, 2) : formatReport(report, { all: opts.all }));
  process.exit(failed(report) ? 2 : 0);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  main().catch((e) => {
    console.error("The check could not run:", e instanceof Error ? e.message : "unknown error");
    process.exit(1);
  });
}
