import { promises as fs } from "fs";
import path from "path";
import { randomBytes, randomUUID } from "crypto";
import type {
  Agency,
  CopilotConversation,
  CopilotMessage,
  LearningPolicy,
  Lesson,
  LessonPlan,
  ParentReport,
  Student,
  StudentGroup,
  Tutor,
} from "./types";
import type { Resource, ResourceText } from "./types";
import type { CardRevisions } from "./slideRevisions";
import type { LiveSession } from "./liveSession";
import type { SupportMessage } from "./support";
import type { BillingRecord } from "./billing";

/**
 * File-backed store. One JSON file per record, plus homework pictures.
 * Recordings are never stored.
 * Deliberately boring: swap this module for a real DB without touching callers.
 */
const DATA_DIR = path.join(process.cwd(), "data");
const LESSON_DIR = path.join(DATA_DIR, "lessons");
const STUDENT_DIR = path.join(DATA_DIR, "students");
const TUTOR_DIR = path.join(DATA_DIR, "tutors");
const REPORT_DIR = path.join(DATA_DIR, "reports");
const IMAGE_DIR = path.join(DATA_DIR, "images");
const GROUP_DIR = path.join(DATA_DIR, "groups");
const PLAN_DIR = path.join(DATA_DIR, "plans");
const PLAN_IMAGE_DIR = path.join(DATA_DIR, "plan-images");
const COPILOT_DIR = path.join(DATA_DIR, "copilot");
const AGENCY_DIR = path.join(DATA_DIR, "agencies");
const AUDIT_DIR = path.join(DATA_DIR, "audit");
const LIVE_SESSION_DIR = path.join(DATA_DIR, "live-sessions");
const SUPPORT_DIR = path.join(DATA_DIR, "support");
/** The CheerPlay pilot's commercial records (billing.ts): one per enrolled learner. */
const BILLING_DIR = path.join(DATA_DIR, "billing");
/** Profile photos (FF-003, FF-014): private, served only through their route. */
const AVATAR_DIR = path.join(DATA_DIR, "avatars");

async function ensureDirs() {
  await Promise.all(
    [LESSON_DIR, STUDENT_DIR, TUTOR_DIR, REPORT_DIR, IMAGE_DIR, GROUP_DIR, PLAN_DIR, PLAN_IMAGE_DIR, COPILOT_DIR, AGENCY_DIR, LIVE_SESSION_DIR, SUPPORT_DIR, AVATAR_DIR].map((d) =>
      fs.mkdir(d, { recursive: true }),
    ),
  );
}

/**
 * Ids become file names, so they must never carry a path. Route params arrive
 * decoded - `..%2F..%2Fdata` is `../../data` by the time it gets here.
 */
const SAFE_ID = /^[A-Za-z0-9_-]{1,80}$/;

function recordPath(dir: string, id: string): string | null {
  return SAFE_ID.test(id) ? path.join(dir, `${id}.json`) : null;
}

async function readJson<T>(file: string | null): Promise<T | null> {
  if (!file) return null;
  let text: string;
  try {
    text = await fs.readFile(file, "utf8");
  } catch {
    return null; // not there
  }
  try {
    return JSON.parse(text) as T;
  } catch {
    // There but unreadable is not the same as missing: say so in the log,
    // or a tutor whose record broke is simply locked out with no trace.
    console.error(`[store] unreadable record: ${file}`);
    return null;
  }
}

/**
 * Write a whole record so that a reader sees either the old file or the new
 * one, never half of each: write beside it, then rename over it. A crash
 * mid-write leaves a stray temp file, not a corrupted record.
 */
async function writeJson(file: string, value: unknown): Promise<void> {
  const tmp = `${file}.${randomBytes(6).toString("hex")}.tmp`;
  await fs.writeFile(tmp, JSON.stringify(value, null, 2));
  await fs.rename(tmp, file);
}

/**
 * One change at a time per record. Without this, two requests that each read
 * a lesson, change their part and write it back would silently drop one
 * another's change - a homework upload erasing the answers handed in during
 * it. In-process, which is right for one server.
 */
const locks = new Map<string, Promise<unknown>>();

function withLock<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const previous = locks.get(key) ?? Promise.resolve();
  const run = previous.then(fn, fn);
  const tail = run.catch(() => {});
  locks.set(key, tail);
  void tail.then(() => {
    if (locks.get(key) === tail) locks.delete(key);
  });
  return run;
}

/**
 * Change a record under its lock. `change` sees the current record, read
 * inside the lock, and returns the fields to change - or null to leave it
 * alone, for when it turns out the change no longer applies.
 */
async function updateRecord<T extends { id: string }>(
  dir: string,
  id: string,
  change: Partial<T> | ((current: T) => Partial<T> | null),
): Promise<T | null> {
  const file = recordPath(dir, id);
  if (!file) return null;
  return withLock(file, async () => {
    const current = await readJson<T>(file);
    if (!current) return null;
    const patch = typeof change === "function" ? change(current) : change;
    if (!patch) return current;
    const next = { ...current, ...patch, id: current.id };
    await writeJson(file, next);
    return next;
  });
}

/** Fields to change, or a function from the current record to them. */
export type Change<T> = Partial<T> | ((current: T) => Partial<T> | null);

/**
 * Remove a record for good, under its lock: a change already queued finishes
 * first, and one queued after finds nothing and writes nothing (updateRecord
 * never creates a record). Only permanent deletion calls this (deleteRun.ts).
 */
async function removeRecord(dir: string, id: string): Promise<boolean> {
  const file = recordPath(dir, id);
  if (!file) return false;
  return withLock(file, async () => {
    try {
      await fs.rm(file);
      return true;
    } catch {
      return false; // already gone
    }
  });
}

/** Every file in a folder whose name starts with this record's id: its pictures. */
async function removeByPrefix(dir: string, id: string): Promise<number> {
  if (!SAFE_ID.test(id)) return 0;
  await ensureDirs();
  const names = (await fs.readdir(dir)).filter((n) => n.startsWith(`${id}-`));
  await Promise.all(names.map((n) => fs.rm(path.join(dir, n), { force: true })));
  return names.length;
}

export const removeStudentRecord = (id: string) => removeRecord(STUDENT_DIR, id);
export const removeLessonRecord = (id: string) => removeRecord(LESSON_DIR, id);
export const removePlanRecord = (id: string) => removeRecord(PLAN_DIR, id);
/** A lesson's homework pictures, the chosen one and the ones not picked. */
export const removeLessonImages = (lessonId: string) => removeByPrefix(IMAGE_DIR, lessonId);
/** Every profile photo of one tutor or learner: on deletion, nothing is left behind. */
export const removeAvatarPhotos = (ownerId: string) => removeByPrefix(AVATAR_DIR, ownerId);

const AVATAR_NAME = /^[\w-]+\.jpg$/;

/** A photo already checked and cleaned (jpegClean.ts); a fresh name per upload. */
export async function saveAvatarPhoto(ownerId: string, bytes: Uint8Array): Promise<string> {
  if (!SAFE_ID.test(ownerId)) throw new Error("Bad id.");
  await ensureDirs();
  const name = `${ownerId}-${randomBytes(6).toString("hex")}.jpg`;
  await fs.writeFile(path.join(AVATAR_DIR, name), bytes);
  return name;
}

export async function readAvatarPhoto(name: string): Promise<Buffer | null> {
  if (!AVATAR_NAME.test(name)) return null;
  try {
    return await fs.readFile(path.join(AVATAR_DIR, name));
  } catch {
    return null;
  }
}

export async function deleteAvatarPhoto(name: string | undefined): Promise<void> {
  if (!name || !AVATAR_NAME.test(name)) return;
  await fs.rm(path.join(AVATAR_DIR, name), { force: true });
}
/** A plan's slide pictures. */
export const removePlanImages = (planId: string) => removeByPrefix(PLAN_IMAGE_DIR, planId);

/** Every lesson plan of every tutor, for permanent deletion's references. */
export async function listAllPlans(): Promise<LessonPlan[]> {
  return readAll<LessonPlan>(PLAN_DIR);
}

/** Every saved group of every tutor. */
export async function listAllGroups(): Promise<StudentGroup[]> {
  return readAll<StudentGroup>(GROUP_DIR);
}

/** An append-only line per permanent deletion: what kind, which id, by which account, how many records. */
export async function logDeletion(entry: {
  what: "student" | "lesson";
  id: string;
  by: string;
  counts: Record<string, number>;
}): Promise<void> {
  await fs.mkdir(AUDIT_DIR, { recursive: true });
  await fs.appendFile(path.join(AUDIT_DIR, "deletions.jsonl"), `${JSON.stringify({ at: new Date().toISOString(), ...entry })}\n`);
}

/**
 * An append-only line per student moved between two tutors of one agency
 * (F17-T02). Ids only: no name, no lesson content, nothing about the child
 * beyond where the record went. Old lines are never rewritten.
 */
export async function logAgencyMove(entry: {
  agencyId: string;
  studentId: string;
  fromTutorId: string;
  toTutorId: string;
  by: string;
}): Promise<void> {
  await fs.mkdir(AUDIT_DIR, { recursive: true });
  await fs.appendFile(path.join(AUDIT_DIR, "agency-moves.jsonl"), `${JSON.stringify({ at: new Date().toISOString(), ...entry })}\n`);
}

/**
 * An append-only line per copilot plan/lesson decision (F07-T05): who
 * decided, which action, on which plan, card and student, from which
 * proposal, and what was decided. Ids and decisions only - never a child's
 * name, a lesson's words or anything the model wrote. Old lines are never
 * rewritten, and there is no rotation yet (retention is still an open product
 * question; see F07-T05's report).
 */
export async function logCopilotDecision(entry: {
  by: string;
  agencyId?: string;
  action: string;
  planId: string;
  cardId?: string;
  studentId?: string;
  proposalId: string;
  decision: "applied" | "discarded" | "rejected" | "stale" | "superseded" | "refused";
  note?: string;
}): Promise<void> {
  await fs.mkdir(AUDIT_DIR, { recursive: true });
  await fs.appendFile(path.join(AUDIT_DIR, "copilot.jsonl"), `${JSON.stringify({ at: new Date().toISOString(), ...entry })}\n`);
}

/**
 * An append-only line per consequential agency change (F17-T05, F17-T04):
 * archive, attach, detach, role, and sharing a resource with the agency. Ids
 * and the actor only - no tutor name, no child, no resource title or content.
 * Old lines are never rewritten; the file is separate
 * from agency-moves.jsonl so a move's line keeps its exact shape.
 */
export type AgencyEventName =
  | "agency.archived"
  | "tutor.attached"
  | "tutor.detached"
  | "tutor.role"
  | "resource.shared"
  | "resource.unshared";

export async function logAgencyEvent(entry: {
  agencyId: string;
  actor: string;
  event: AgencyEventName;
  tutorId?: string;
  /** The resource a share/revoke line is about (F17-T04): an id, never its title or contents. */
  resourceId?: string;
}): Promise<void> {
  await fs.mkdir(AUDIT_DIR, { recursive: true });
  await fs.appendFile(path.join(AUDIT_DIR, "agency-events.jsonl"), `${JSON.stringify({ at: new Date().toISOString(), ...entry })}\n`);
}

/**
 * An append-only line per weekly-note publication, view and revocation
 * (F16-T04). Publication here is visibility on the family's own page, not a
 * send: there is no delivery line, no channel, no recipient address and no
 * retry, because nothing leaves the app (D42). A line keeps ids and timestamps
 * only - the report, the child, the tutor who published it, how the family
 * reached it - plus a one-way fingerprint of the link, never the key itself,
 * never a name and never a word of the note.
 *
 * Publishing and revoking are states, not events: the same report published
 * again by the same tutor, or the same child's access revoked for the same
 * reason and the same old link, is already on the record and is not appended
 * twice. A view is appended every time, because each one is another moment.
 * Old lines are never rewritten. The file is separate from the other audit
 * logs so each keeps its exact shape.
 */
export type ReportAccessEvent =
  | { event: "report.published"; reportId: string; studentId: string; tutorId: string; keyId?: string }
  | { event: "report.viewed"; reportId: string; studentId: string; via: "link" | "family"; keyId?: string }
  | {
      event: "report.revoked";
      studentId: string;
      reason: "link-regenerated" | "child-archived" | "tutor-changed";
      by: string;
      keyId?: string;
    };

export async function logReportAccess(entry: ReportAccessEvent): Promise<void> {
  const file = path.join(AUDIT_DIR, "parent-reports.jsonl");
  const line = { at: new Date().toISOString(), ...entry };
  try {
    await fs.mkdir(AUDIT_DIR, { recursive: true });
    if (entry.event !== "report.viewed") {
      const rows = (await fs.readFile(file, "utf8").catch(() => ""))
        .split("\n")
        .filter(Boolean)
        .map((text) => {
          try {
            return JSON.parse(text) as ReportAccessEvent;
          } catch {
            return null; // an unreadable line must not stop a new one
          }
        })
        .filter((row): row is ReportAccessEvent => row !== null);
      const duplicate = rows.some((row) =>
        entry.event === "report.published"
          ? row.event === "report.published" && row.reportId === entry.reportId && row.tutorId === entry.tutorId
          : row.event === "report.revoked" &&
            row.studentId === entry.studentId &&
            row.reason === entry.reason &&
            row.keyId === entry.keyId,
      );
      if (duplicate) return;
    }
    await fs.appendFile(file, `${JSON.stringify(line)}\n`);
  } catch (e) {
    // A full disk loses an audit line, not the family's page or the tutor's
    // save: the note itself is still the record of what was published.
    console.error(`[store] could not write the report access line: ${e instanceof Error ? e.message : e}`);
  }
}

/**
 * The tutor relationship ended (F16-T04): every note of this child stops being
 * shown on the family page, while the notes and their publication lines stay -
 * the audit still says they existed. A tutor who now teaches the child
 * publishes a note again by approving it. Only the move path calls this; a
 * regenerated link and an archived child are refused at the link itself.
 */
export async function revokeStudentReports(studentId: string, reason: "tutor-changed"): Promise<number> {
  const reports = await listReports(studentId);
  const at = new Date().toISOString();
  let revoked = 0;
  for (const report of reports) {
    if (report.revokedAt && report.revokedReason === reason) continue;
    await updateRecord<ParentReport>(REPORT_DIR, report.id, () => ({ revokedAt: at, revokedReason: reason }));
    revoked += 1;
  }
  return revoked;
}

async function readAll<T>(dir: string): Promise<T[]> {
  await ensureDirs();
  const files = await fs.readdir(dir);
  const rows: T[] = [];
  for (const file of files) {
    if (!file.endsWith(".json")) continue;
    const row = await readJson<T>(path.join(dir, file));
    if (row) rows.push(row);
  }
  return rows;
}

// --- tutors ----------------------------------------------------------------

export async function createTutor(
  input: Pick<Tutor, "email" | "name" | "passwordHash">,
): Promise<Tutor> {
  await ensureDirs();
  const tutor: Tutor = {
    id: randomUUID(),
    email: input.email.trim().toLowerCase(),
    name: input.name,
    passwordHash: input.passwordHash,
    mustChangePassword: true,
    tokenVersion: 1,
    active: true,
    createdAt: new Date().toISOString(),
  };
  await writeJson(path.join(TUTOR_DIR, `${tutor.id}.json`), tutor);
  return tutor;
}

export async function getTutor(id: string): Promise<Tutor | null> {
  return readJson<Tutor>(recordPath(TUTOR_DIR, id));
}

export async function getTutorByEmail(email: string): Promise<Tutor | null> {
  const tutors = await readAll<Tutor>(TUTOR_DIR);
  const wanted = email.trim().toLowerCase();
  return tutors.find((t) => t.email === wanted) ?? null;
}

export async function updateTutor(
  id: string,
  change: Change<Tutor>,
): Promise<Tutor | null> {
  return updateRecord<Tutor>(TUTOR_DIR, id, change);
}

export async function listTutors(): Promise<Tutor[]> {
  const tutors = await readAll<Tutor>(TUTOR_DIR);
  return tutors.sort((a, b) => a.name.localeCompare(b.name));
}

// --- agencies (F17) ---------------------------------------------------------

export async function createAgency(name: string): Promise<Agency> {
  await ensureDirs();
  const agency: Agency = {
    id: randomUUID(),
    name,
    createdAt: new Date().toISOString(),
  };
  await writeJson(path.join(AGENCY_DIR, `${agency.id}.json`), agency);
  return agency;
}

export async function getAgency(id: string): Promise<Agency | null> {
  return readJson<Agency>(recordPath(AGENCY_DIR, id));
}

export async function updateAgency(id: string, change: Change<Agency>): Promise<Agency | null> {
  return updateRecord<Agency>(AGENCY_DIR, id, change);
}

/** Every agency, archived ones included, by name: the caller filters. */
export async function listAgencies(): Promise<Agency[]> {
  const agencies = await readAll<Agency>(AGENCY_DIR);
  return agencies.sort((a, b) => a.name.localeCompare(b.name));
}

// --- pilot billing (E1-E5) ----------------------------------------------------

/**
 * Enrol a learner: written only if they have no record yet, under the
 * record's lock, so two operators enrolling at once make one record.
 */
export async function createBilling(record: BillingRecord): Promise<BillingRecord | null> {
  const file = recordPath(BILLING_DIR, record.id);
  if (!file) return null;
  await fs.mkdir(BILLING_DIR, { recursive: true });
  return withLock(file, async () => {
    if (await readJson<BillingRecord>(file)) return null;
    await writeJson(file, record);
    return record;
  });
}

export async function getBilling(studentId: string): Promise<BillingRecord | null> {
  return readJson<BillingRecord>(recordPath(BILLING_DIR, studentId));
}

export async function updateBilling(studentId: string, change: Change<BillingRecord>): Promise<BillingRecord | null> {
  return updateRecord<BillingRecord>(BILLING_DIR, studentId, change);
}

export async function listBilling(): Promise<BillingRecord[]> {
  try {
    await fs.access(BILLING_DIR);
  } catch {
    return [];
  }
  return readAll<BillingRecord>(BILLING_DIR);
}

/**
 * An append-only line per commercial event: enrolment, trial start, payment,
 * refund, pause, restore, referral change, notice. Ids, amounts, references
 * and the actor only - never a child's or parent's name. Old lines are never
 * rewritten; a correction is a new line.
 */
export async function logBillingEvent(entry: {
  event: string;
  studentId: string;
  by: string;
  [field: string]: string | number | boolean | undefined;
}): Promise<void> {
  await fs.mkdir(AUDIT_DIR, { recursive: true });
  await fs.appendFile(path.join(AUDIT_DIR, "billing.jsonl"), `${JSON.stringify({ at: new Date().toISOString(), ...entry })}\n`);
}

/** The billing log, newest first, for one learner or all. */
export async function readBillingEvents(studentId?: string): Promise<Record<string, unknown>[]> {
  const text = await fs.readFile(path.join(AUDIT_DIR, "billing.jsonl"), "utf8").catch(() => "");
  const rows = text
    .split("\n")
    .filter(Boolean)
    .map((line) => {
      try {
        return JSON.parse(line) as Record<string, unknown>;
      } catch {
        return null;
      }
    })
    .filter((r): r is Record<string, unknown> => Boolean(r) && (!studentId || r!.studentId === studentId));
  return rows.reverse();
}

// --- students --------------------------------------------------------------

/** URL-safe and long enough that a link is not guessable. */
export function accessKey() {
  return randomBytes(16).toString("base64url");
}

export async function createStudent(
  name: string,
  tutorId: string,
): Promise<Student> {
  await ensureDirs();
  const student: Student = {
    id: randomUUID(),
    tutorId,
    name,
    createdAt: new Date().toISOString(),
    studentKey: accessKey(),
    parentKey: accessKey(),
    skills: [],
  };
  await writeJson(path.join(STUDENT_DIR, `${student.id}.json`), student);
  return student;
}

export async function getStudent(id: string): Promise<Student | null> {
  return readJson<Student>(recordPath(STUDENT_DIR, id));
}

export async function updateStudent(
  id: string,
  change: Change<Student>,
): Promise<Student | null> {
  return updateRecord<Student>(STUDENT_DIR, id, change);
}

/**
 * Omit `tutorId` only where the caller is the superadmin. Archived students
 * are left out unless asked for: everywhere a tutor picks or sees children,
 * an archived one should not be there.
 */
export async function listStudents(
  tutorId?: string,
  which: "active" | "archived" = "active",
): Promise<Student[]> {
  const students = await readAll<Student>(STUDENT_DIR);
  return students
    .filter((s) => !tutorId || s.tutorId === tutorId)
    .filter((s) => (which === "archived") === Boolean(s.archivedAt))
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** Find the family a username belongs to. */
export async function getStudentByUsername(
  username: string,
): Promise<Student | null> {
  const wanted = username.trim().toLowerCase();
  if (!wanted) return null;
  const students = await readAll<Student>(STUDENT_DIR);
  return students.find((s) => s.login?.username === wanted) ?? null;
}

/**
 * The one child a shareable link belongs to. Plain list lookup, so the rule
 * can be tested without the store; a link is an exact match on its own kind,
 * and an archived child's links stop working.
 */
export function findStudentByKey<T extends Pick<Student, "studentKey" | "parentKey" | "archivedAt">>(
  students: T[],
  kind: "studentKey" | "parentKey",
  key: string,
): T | null {
  if (!key) return null;
  return students.find((s) => s[kind] === key && !s.archivedAt) ?? null;
}

/** Resolve one of the shareable links back to its student. */
export async function getStudentByKey(
  kind: "studentKey" | "parentKey",
  key: string,
): Promise<Student | null> {
  const students = await readAll<Student>(STUDENT_DIR);
  return findStudentByKey(students, kind, key);
}

// --- lessons ---------------------------------------------------------------

export async function createLesson(
  input: Pick<Lesson, "title" | "mode" | "studentId" | "capture" | "language"> &
    Partial<
      Pick<
        Lesson,
        | "kind"
        | "request"
        | "review"
        | "module"
        | "groupStudentIds"
        | "groupId"
        | "studentGroupId"
        | "planCard"
        | "startedAt"
        | "endedAt"
        | "recordedMs"
        | "transcript"
        | "debrief"
        | "attendanceHeld"
      >
    >,
): Promise<Lesson> {
  await ensureDirs();
  const lesson: Lesson = {
    id: randomUUID(),
    title: input.title,
    studentId: input.studentId,
    mode: input.mode,
    capture: input.capture,
    language: input.language,
    ...(input.kind && { kind: input.kind }),
    ...(input.request && { request: input.request }),
    ...(input.review && { review: input.review }),
    ...(input.module && { module: input.module }),
    ...(input.groupStudentIds && { groupStudentIds: input.groupStudentIds }),
    ...(input.groupId && { groupId: input.groupId }),
    ...(input.studentGroupId && { studentGroupId: input.studentGroupId }),
    ...(input.planCard && { planCard: input.planCard }),
    ...(input.startedAt && { startedAt: input.startedAt }),
    ...(input.endedAt && { endedAt: input.endedAt }),
    ...(input.recordedMs !== undefined && { recordedMs: input.recordedMs }),
    ...(input.attendanceHeld && { attendanceHeld: input.attendanceHeld }),
    createdAt: new Date().toISOString(),
    interruptions: [],
    transcript: input.transcript ?? [],
    debrief: input.debrief ?? [],
    debriefTranscript: [],
  };
  await writeJson(path.join(LESSON_DIR, `${lesson.id}.json`), lesson);
  return lesson;
}

export async function getLesson(id: string): Promise<Lesson | null> {
  return readJson<Lesson>(recordPath(LESSON_DIR, id));
}

export async function updateLesson(
  id: string,
  change: Change<Lesson>,
): Promise<Lesson | null> {
  return updateRecord<Lesson>(LESSON_DIR, id, change);
}

/**
 * One child's lessons, or everyone's. A group lesson is not among them: it is
 * filed under its first child only so that access checks have an owner, and
 * belongs on nobody's page. What reaches a child is the lesson split from it.
 */
export async function listLessons(studentId?: string): Promise<Lesson[]> {
  const lessons = await readAll<Lesson>(LESSON_DIR);
  return lessons
    .filter((l) => l.kind !== "group" && (!studentId || l.studentId === studentId))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

/** Group lessons, for the tutor's own to-do list. */
export async function listGroupLessons(): Promise<Lesson[]> {
  const lessons = await readAll<Lesson>(LESSON_DIR);
  return lessons
    .filter((l) => l.kind === "group")
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

// --- "Write to us" messages (support.ts) -----------------------------------

export async function saveSupportMessage(message: SupportMessage): Promise<SupportMessage> {
  await ensureDirs();
  await writeJson(path.join(SUPPORT_DIR, `${message.id}.json`), message);
  return message;
}

/** Newest first; one tutor's only when a tutor is named. */
export async function listSupportMessages(tutorId?: string): Promise<SupportMessage[]> {
  const rows = await readAll<SupportMessage>(SUPPORT_DIR);
  return rows.filter((m) => !tutorId || m.tutorId === tutorId).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

// --- parent reports --------------------------------------------------------

export async function saveReport(report: ParentReport): Promise<ParentReport> {
  await ensureDirs();
  await writeJson(path.join(REPORT_DIR, `${report.id}.json`), report);
  return report;
}

/** Change one report under its lock (see updateRecord). */
export async function updateReport(id: string, change: Change<ParentReport>): Promise<ParentReport | null> {
  return updateRecord<ParentReport>(REPORT_DIR, id, change);
}

export async function getReport(id: string): Promise<ParentReport | null> {
  return readJson<ParentReport>(recordPath(REPORT_DIR, id));
}

export async function deleteReport(id: string): Promise<void> {
  const file = recordPath(REPORT_DIR, id);
  if (file) await fs.rm(file, { force: true });
}

export async function listReports(studentId?: string): Promise<ParentReport[]> {
  const reports = await readAll<ParentReport>(REPORT_DIR);
  return reports
    .filter((r) => !studentId || r.studentId === studentId)
    .sort((a, b) => b.weekStart.localeCompare(a.weekStart));
}

// --- saved groups ----------------------------------------------------------

export async function createGroup(
  input: Pick<StudentGroup, "tutorId" | "name" | "studentIds" | "objectives" | "membership" | "lessonTimes">,
): Promise<StudentGroup> {
  await ensureDirs();
  const group: StudentGroup = { id: randomUUID(), ...input, createdAt: new Date().toISOString() };
  await writeJson(path.join(GROUP_DIR, `${group.id}.json`), group);
  return group;
}

export async function getGroup(id: string): Promise<StudentGroup | null> {
  return readJson<StudentGroup>(recordPath(GROUP_DIR, id));
}

export async function updateGroup(
  id: string,
  change: Change<StudentGroup>,
): Promise<StudentGroup | null> {
  return updateRecord<StudentGroup>(GROUP_DIR, id, change);
}

/** One tutor's groups, archived ones included, by name. */
export async function listGroups(tutorId: string): Promise<StudentGroup[]> {
  const groups = await readAll<StudentGroup>(GROUP_DIR);
  return groups
    .filter((g) => g.tutorId === tutorId)
    .sort((a, b) => a.name.localeCompare(b.name));
}

// --- copilot conversations (F07-T02) ---------------------------------------

/**
 * The chat is a short window, not a record: an old turn is dropped rather
 * than letting a conversation grow into a second history of the child.
 */
export const COPILOT_MAX_MESSAGES = 40;
/** A first question long enough for a title, short enough for a list row. */
const COPILOT_TITLE_CHARS = 80;

export async function createCopilotConversation(input: {
  tutorId: string;
  studentId: string;
  title: string;
  messages?: CopilotMessage[];
}): Promise<CopilotConversation> {
  await ensureDirs();
  const at = new Date().toISOString();
  const conversation: CopilotConversation = {
    id: randomUUID(),
    tutorId: input.tutorId,
    studentId: input.studentId,
    title: input.title.trim().slice(0, COPILOT_TITLE_CHARS) || "New conversation",
    createdAt: at,
    updatedAt: at,
    messages: (input.messages ?? []).slice(-COPILOT_MAX_MESSAGES),
  };
  await writeJson(path.join(COPILOT_DIR, `${conversation.id}.json`), conversation);
  return conversation;
}

export async function getCopilotConversation(id: string): Promise<CopilotConversation | null> {
  return readJson<CopilotConversation>(recordPath(COPILOT_DIR, id));
}

/** One tutor's conversations, newest activity first. */
export async function listCopilotConversations(tutorId: string): Promise<CopilotConversation[]> {
  const rows = await readAll<CopilotConversation>(COPILOT_DIR);
  return rows
    .filter((c) => c.tutorId === tutorId)
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

/** Add turns under the conversation's lock; the oldest fall off at the cap. */
export async function appendCopilotMessages(
  id: string,
  messages: CopilotMessage[],
): Promise<CopilotConversation | null> {
  return updateRecord<CopilotConversation>(COPILOT_DIR, id, (current) => ({
    messages: [...current.messages, ...messages].slice(-COPILOT_MAX_MESSAGES),
    updatedAt: new Date().toISOString(),
  }));
}

/** Rename a chat or put it away, under its lock. */
export async function updateCopilotConversation(
  id: string,
  change: Change<CopilotConversation>,
): Promise<CopilotConversation | null> {
  return updateRecord<CopilotConversation>(COPILOT_DIR, id, change);
}

/** Delete one chat for good (the tutor asked). */
export const removeCopilotConversation = (id: string) => removeRecord(COPILOT_DIR, id);

/** Every chat about one learner, when the learner is deleted for good. */
export async function removeCopilotConversationsOf(studentId: string): Promise<number> {
  const rows = (await readAll<CopilotConversation>(COPILOT_DIR)).filter((c) => c.studentId === studentId);
  let removed = 0;
  for (const row of rows) if (await removeRecord(COPILOT_DIR, row.id)) removed += 1;
  return removed;
}

// --- lesson plans ------------------------------------------------------------

export async function createPlan(
  input: Omit<LessonPlan, "id" | "createdAt" | "cards">,
): Promise<LessonPlan> {
  await ensureDirs();
  const plan: LessonPlan = { id: randomUUID(), ...input, cards: [], createdAt: new Date().toISOString() };
  await writeJson(path.join(PLAN_DIR, `${plan.id}.json`), plan);
  return plan;
}

export async function getPlan(id: string): Promise<LessonPlan | null> {
  return readJson<LessonPlan>(recordPath(PLAN_DIR, id));
}

export async function updatePlan(id: string, change: Change<LessonPlan>): Promise<LessonPlan | null> {
  return updateRecord<LessonPlan>(PLAN_DIR, id, change);
}

/**
 * Create a plan for this student/group only if no open one already exists
 * for them (F08-T02: fixes the check-then-create race in
 * POST /api/plans - two quick requests used to be able to each pass the
 * check and both create a plan). `isOpen` is the caller's open-plan
 * definition (plans.ts's isOpenPlan), passed in rather than imported here
 * to avoid store.ts depending on plans.ts. Locked per tutor+student/group,
 * so a concurrent restore (below) on the same slot waits for this to finish.
 */
export async function createPlanIfSlotFree(
  input: Omit<LessonPlan, "id" | "createdAt" | "cards">,
  isOpen: (p: LessonPlan) => boolean,
): Promise<{ plan: LessonPlan; created: boolean }> {
  const who = input.studentId ?? input.groupId ?? "";
  return withLock(`plan-slot:${input.tutorId}:${who}`, async () => {
    const existing = (await listPlans(input.tutorId))
      .filter((p) => isOpen(p) && ((input.studentId && p.studentId === input.studentId) || (input.groupId && p.groupId === input.groupId)))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    if (existing.length) return { plan: existing[0], created: false };
    return { plan: await createPlan(input), created: true };
  });
}

/**
 * Restore an archived plan only if doing so wouldn't give its student/group
 * a second open plan (F08-T02: PATCH archived:false used to restore
 * unconditionally, so archive A / create B / restore A could leave two
 * open). Same lock key as createPlanIfSlotFree, so the two can't race each
 * other either. Returns the other open plan's id when blocked.
 */
export async function restorePlanIfSlotFree(
  id: string,
  isOpen: (p: LessonPlan) => boolean,
): Promise<{ plan: LessonPlan | null; blockedBy?: string; closed?: boolean }> {
  const first = await getPlan(id);
  if (!first) return { plan: null };
  // Who a plan is for never changes, so the slot's lock key can come from
  // this first read; everything else is read again inside the lock (H113).
  const who = first.studentId ?? first.groupId ?? "";
  return withLock(`plan-slot:${first.tutorId}:${who}`, async () => {
    const current = await getPlan(id);
    if (!current) return { plan: null };
    // Completed or superseded is permanent: clearing archivedAt alone would
    // "succeed" without ever making isOpen(plan) true again.
    if (isClosedForGood(current)) return { plan: null, closed: true };
    const other = (await listPlans(current.tutorId)).find(
      (p) =>
        p.id !== id &&
        isOpen(p) &&
        ((current.studentId && p.studentId === current.studentId) || (current.groupId && p.groupId === current.groupId)),
    );
    if (other) return { plan: null, blockedBy: other.id };
    // The lifecycle is written under the plan's own lock, not the slot's:
    // checked once more in the same write that restores.
    const seen = { closed: false };
    const restored = await updatePlan(id, (p) => {
      if (isClosedForGood(p)) {
        seen.closed = true;
        return null;
      }
      return { archivedAt: undefined };
    });
    return seen.closed ? { plan: null, closed: true } : { plan: restored };
  });
}

const isClosedForGood = (p: Pick<LessonPlan, "lifecycle">) => p.lifecycle === "completed" || p.lifecycle === "superseded";

export async function listPlans(tutorId: string): Promise<LessonPlan[]> {
  const plans = await readAll<LessonPlan>(PLAN_DIR);
  return plans.filter((p) => p.tutorId === tutorId);
}

/** A plan's pictures: one file each, named after the plan so they go with it. */
const PLAN_IMAGE_NAME = /^[\w-]+\.(jpg|png|webp)$/;

export async function savePlanImage(
  planId: string,
  data: ArrayBuffer,
  ext: "jpg" | "png" | "webp",
): Promise<string> {
  if (!SAFE_ID.test(planId)) throw new Error("Bad plan id.");
  await ensureDirs();
  const name = `${planId}-${randomBytes(6).toString("hex")}.${ext}`;
  await fs.writeFile(path.join(PLAN_IMAGE_DIR, name), Buffer.from(data));
  return name;
}

export async function readPlanImage(name: string): Promise<Buffer | null> {
  if (!PLAN_IMAGE_NAME.test(name)) return null;
  try {
    return await fs.readFile(path.join(PLAN_IMAGE_DIR, name));
  } catch {
    return null;
  }
}

export async function deletePlanImage(name: string | undefined): Promise<void> {
  if (!name || !PLAN_IMAGE_NAME.test(name)) return;
  await fs.rm(path.join(PLAN_IMAGE_DIR, name), { force: true });
}

// --- homework pictures -----------------------------------------------------

/** A fresh name per upload, so a replaced picture is never served from cache. */
/** Our own picture names only: never a path, never another extension. */
const IMAGE_NAME = /^[\w-]+\.(jpg|png|webp)$/;

export async function saveImage(
  lessonId: string,
  data: ArrayBuffer,
  ext: "jpg" | "png" | "webp" = "jpg",
): Promise<string> {
  if (!SAFE_ID.test(lessonId)) throw new Error("Bad lesson id.");
  await ensureDirs();
  const name = `${lessonId}-${randomBytes(6).toString("hex")}.${ext}`;
  await fs.writeFile(path.join(IMAGE_DIR, name), Buffer.from(data));
  return name;
}

export async function readImage(name: string): Promise<Buffer | null> {
  // Names are generated here; anything else is not ours to read.
  if (!IMAGE_NAME.test(name)) return null;
  try {
    return await fs.readFile(path.join(IMAGE_DIR, name));
  } catch {
    return null;
  }
}

export async function deleteImage(name: string | undefined): Promise<void> {
  if (!name || !IMAGE_NAME.test(name)) return;
  await fs.rm(path.join(IMAGE_DIR, name), { force: true });
}

// --- the agency's learning policy -------------------------------------------

const SETTINGS_DIR = path.join(DATA_DIR, "settings");
const POLICY_FILE = path.join(SETTINGS_DIR, "learning.json");

/** The admin's learning policy, or null when none has been set. */
export async function getLearningPolicy(): Promise<LearningPolicy | null> {
  return readJson<LearningPolicy>(POLICY_FILE);
}

export async function saveLearningPolicy(policy: LearningPolicy): Promise<LearningPolicy> {
  await fs.mkdir(SETTINGS_DIR, { recursive: true });
  return withLock(POLICY_FILE, async () => {
    await writeJson(POLICY_FILE, policy);
    return policy;
  });
}

// --- teaching resources (F09) ----------------------------------------------

/**
 * A tutor's uploaded books and worksheets: the record in resources/, the file
 * itself in resources/files/, and the text read from it in resources/text/,
 * each its own file. The record is written last, so a resource either has
 * all three or does not exist yet. The rules - who may see one, duplicates,
 * revisions - are in resources.ts.
 */
const RESOURCE_DIR = path.join(DATA_DIR, "resources");
const RESOURCE_FILE_DIR = path.join(RESOURCE_DIR, "files");
const RESOURCE_TEXT_DIR = path.join(RESOURCE_DIR, "text");
/** Our own file names only: the record's id and an extension we chose. */
const RESOURCE_FILE_NAME = /^[A-Za-z0-9_-]{1,80}\.(pdf|docx|txt|jpg|png|webp|gif)$/;

async function ensureResourceDirs() {
  await fs.mkdir(RESOURCE_FILE_DIR, { recursive: true });
  await fs.mkdir(RESOURCE_TEXT_DIR, { recursive: true });
}

/**
 * One upload at a time per tutor: two copies of the same file sent together
 * must end up as one resource, not two, so the duplicate check and the write
 * happen under one lock.
 */
export function withResourceLock<T>(tutorId: string, fn: () => Promise<T>): Promise<T> {
  return withLock(`resources:${tutorId}`, fn);
}

export async function saveResource(resource: Resource, file: Uint8Array, text: ResourceText): Promise<Resource> {
  if (!SAFE_ID.test(resource.id) || !RESOURCE_FILE_NAME.test(resource.fileName)) throw new Error("Bad resource id.");
  await ensureResourceDirs();
  await fs.writeFile(path.join(RESOURCE_FILE_DIR, resource.fileName), file);
  await writeJson(path.join(RESOURCE_TEXT_DIR, `${resource.id}.json`), text);
  await writeJson(path.join(RESOURCE_DIR, `${resource.id}.json`), resource);
  return resource;
}

export async function getResource(id: string): Promise<Resource | null> {
  return readJson<Resource>(recordPath(RESOURCE_DIR, id));
}

export async function updateResource(id: string, change: Change<Resource>): Promise<Resource | null> {
  return updateRecord<Resource>(RESOURCE_DIR, id, change);
}

/** One tutor's resources, archived and deleted markers included: the caller filters. */
export async function listResources(tutorId: string): Promise<Resource[]> {
  await ensureResourceDirs();
  const rows = await readAll<Resource>(RESOURCE_DIR);
  return rows.filter((r) => r.tutorId === tutorId).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

/** Every tutor's, for permanent deletion of a child or a group. */
export async function listAllResources(): Promise<Resource[]> {
  await ensureResourceDirs();
  return readAll<Resource>(RESOURCE_DIR);
}

export async function readResourceText(id: string): Promise<ResourceText | null> {
  return readJson<ResourceText>(recordPath(RESOURCE_TEXT_DIR, id));
}

export async function readResourceFile(name: string): Promise<Buffer | null> {
  if (!RESOURCE_FILE_NAME.test(name)) return null;
  try {
    return await fs.readFile(path.join(RESOURCE_FILE_DIR, name));
  } catch {
    return null;
  }
}

/** The file and its text, gone for good. The record is the caller's to mark. */
export async function removeResourceContent(id: string, fileName: string): Promise<void> {
  if (RESOURCE_FILE_NAME.test(fileName)) await fs.rm(path.join(RESOURCE_FILE_DIR, fileName), { force: true });
  const text = recordPath(RESOURCE_TEXT_DIR, id);
  if (text) await fs.rm(text, { force: true });
}

// --- live lesson sessions (F05-T03) ----------------------------------------

/**
 * One file per session, in data/live-sessions. The write path is the same
 * locked read-change-write as every other record, so a join and an admission
 * arriving together cannot drop one another. No answers live here: they stay
 * on the lesson card (`PlanCard.live`), where marking already keeps them.
 */
export async function createLiveSessionRecord(session: LiveSession): Promise<LiveSession> {
  await ensureDirs();
  const file = recordPath(LIVE_SESSION_DIR, session.id);
  if (file) await writeJson(file, session);
  return session;
}

export async function getLiveSessionRecord(id: string): Promise<LiveSession | null> {
  return readJson<LiveSession>(recordPath(LIVE_SESSION_DIR, id));
}

export async function updateLiveSessionRecord(
  id: string,
  change: Change<LiveSession>,
): Promise<LiveSession | null> {
  return updateRecord<LiveSession>(LIVE_SESSION_DIR, id, change);
}

/** A tutor's sessions, newest first. */
export async function listLiveSessionRecords(tutorId: string): Promise<LiveSession[]> {
  const all = await readAll<LiveSession>(LIVE_SESSION_DIR);
  return all.filter((s) => s.tutorId === tutorId).sort((a, b) => b.openedAt.localeCompare(a.openedAt));
}

// --- kept versions of a lesson's slides (F06-T04) ---------------------------

/**
 * One file per lesson card, in a folder per plan: plan-revisions/<plan>/<card>.json.
 * Kept apart from the plan, which is read on every request and would grow by
 * ten copies of every lesson. No child's answers or results are in them.
 */
const REVISION_DIR = path.join(DATA_DIR, "plan-revisions");

function revisionPath(planId: string, cardId: string): string | null {
  return SAFE_ID.test(planId) && SAFE_ID.test(cardId) ? path.join(REVISION_DIR, planId, `${cardId}.json`) : null;
}

export async function getCardRevisions(planId: string, cardId: string): Promise<CardRevisions | null> {
  return readJson<CardRevisions>(revisionPath(planId, cardId));
}

/**
 * Change a lesson's kept versions under the file's lock, starting from an
 * empty list when there is none yet. `change` returns null to leave it alone.
 */
export async function updateCardRevisions(
  planId: string,
  cardId: string,
  change: (current: CardRevisions) => CardRevisions | null,
): Promise<CardRevisions | null> {
  const file = revisionPath(planId, cardId);
  if (!file) return null;
  return withLock(file, async () => {
    const current = (await readJson<CardRevisions>(file)) ?? { id: cardId, planId, revisions: [] };
    const next = change(current);
    if (!next) return current;
    await fs.mkdir(path.dirname(file), { recursive: true });
    await writeJson(file, { ...next, id: cardId, planId });
    return next;
  });
}

/** Every lesson's kept versions in a plan. */
export async function listPlanRevisions(planId: string): Promise<CardRevisions[]> {
  if (!SAFE_ID.test(planId)) return [];
  const dir = path.join(REVISION_DIR, planId);
  let names: string[];
  try {
    names = await fs.readdir(dir);
  } catch {
    return []; // none kept yet
  }
  const rows: CardRevisions[] = [];
  for (const name of names) {
    if (!name.endsWith(".json")) continue;
    const row = await readJson<CardRevisions>(path.join(dir, name));
    if (row) rows.push(row);
  }
  return rows;
}

/** A deleted lesson card's kept versions. */
export async function removeCardRevisions(planId: string, cardId: string): Promise<boolean> {
  const file = revisionPath(planId, cardId);
  if (!file) return false;
  return withLock(file, async () => {
    try {
      await fs.rm(file);
      return true;
    } catch {
      return false; // none kept
    }
  });
}

/** A plan deleted for good: every lesson's kept versions go with it. Returns how many lessons had some. */
export async function removePlanRevisions(planId: string): Promise<number> {
  if (!SAFE_ID.test(planId)) return 0;
  const dir = path.join(REVISION_DIR, planId);
  let names: string[];
  try {
    names = (await fs.readdir(dir)).filter((n) => n.endsWith(".json"));
  } catch {
    return 0;
  }
  for (const name of names) await removeCardRevisions(planId, name.slice(0, -".json".length));
  await fs.rm(dir, { recursive: true, force: true });
  return names.length;
}
