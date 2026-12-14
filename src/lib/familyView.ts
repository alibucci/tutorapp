import type { Exercise, ExerciseResult, Homework, Lesson, Student, StudentProfile } from "./types";

/**
 * What the family's pages are given to work with: the child's record and
 * lessons with everything that is the tutor's own taken out first.
 *
 * The family pages are rendered on the server and print only the fields
 * they mean to, so today nothing private reaches a browser. These two copies
 * make that hold by construction: a component added later that hands a
 * whole student or lesson to the browser cannot hand over the tutor's
 * private notes, the parents' requirement, the transcript or the summary,
 * because they are not there to hand.
 *
 * Pure, so the tests run it as it is.
 */

/**
 * Who each field of a record is for (F01-T13):
 * - "family": kept as it is in the family's copy;
 * - "reduced": kept, with the tutor's parts taken out (see below);
 * - "tutor": never in the family's copy.
 *
 * Every field of Student and Lesson must be named here: a field added to the
 * type without a place fails the type check (the `satisfies` below) and
 * scripts/familyFields.test.mjs, so nobody adds one without deciding.
 */
export type Visibility = "family" | "reduced" | "tutor";

export const STUDENT_FIELDS = {
  id: "family",
  tutorId: "family",
  name: "family",
  createdAt: "family",
  recordingConsent: "tutor", // who signed, by name
  voiceConsent: "family", // the learner's own yes
  studentKey: "family",
  parentKey: "family",
  login: "tutor", // the password hash
  gameStyle: "family",
  skills: "reduced", // removed evidence, the tutor's reasons and account ids out
  archivedAt: "family",
  profile: "reduced", // only PROFILE_KEPT
  customStyle: "reduced", // the description it was made from out
  modules: "family",
  redo: "tutor", // the tutor's picks from the answers
  schedule: "reduced", // its log out
  brief: "tutor", // written for the tutor
  pilot: "tutor", // the tutor's and parent's notes week by week
  teaching: "tutor", // the tutor's own instructions
  memoryLog: "tutor", // who changed the learner's memory and why
  suggestions: "tutor", // the tutor's queue: unconfirmed, with quotes from lessons
  lessonTimes: "tutor", // the tutor's own timetable
  avatar: "reduced", // the face or photo; who confirmed the guardian's permission out
} as const satisfies Record<keyof Student, Visibility>;

export const LESSON_FIELDS = {
  id: "family",
  title: "family",
  studentId: "family",
  mode: "family",
  language: "family",
  capture: "family",
  kind: "family",
  module: "family",
  request: "tutor", // the tutor's own words asking for extra homework
  copiedFrom: "tutor", // which other child's homework this was made from
  review: "reduced", // the tutor's reason and comment out
  groupStudentIds: "tutor", // the other children of a group
  groupLessonIds: "tutor",
  groupId: "family",
  studentGroupId: "tutor",
  planCard: "family",
  planCheck: "tutor",
  taughtFrom: "tutor", // the plan's points and slide versions (F10-T02)
  shown: "tutor", // slide ids shown during the lesson (F10-T02)
  createdAt: "family",
  startedAt: "family",
  endedAt: "family",
  recordedMs: "family",
  interruptions: "family",
  transcript: "reduced", // always empty
  debrief: "reduced", // always empty
  debriefTranscript: "reduced", // always empty
  privateNote: "tutor", // the tutor's private note on the lesson (F10-T03)
  debriefSkipped: "tutor", // the tutor went on without a debrief (F10-T03)
  debriefAt: "tutor",
  conflicts: "tutor", // where the debrief and the recording disagree (F10-T03)
  transcriptClearedAt: "family",
  summary: "tutor", // the tutor's diagnosis, quotes included
  parentMessage: "reduced", // only once sent
  homework: "reduced", // the pictures not picked out
  autoFailed: "tutor",
  skillsAppliedAt: "family",
  skillsUndone: "tutor", // the tutor's reason for undoing the lesson's skill changes
  // The tutor's own names and archiving in Materials (UI/UX V2): never the family's.
  materialMeta: "tutor",
  attendance: "tutor", // who was in the room, by child id (UI/UX V2)
  attendanceHeld: "tutor", // homework held for an absent child - the tutor's to assign, not the family's to see
} as const satisfies Record<keyof Lesson, Visibility>;

/** Profile fields the family pages use: how the homework looks, whether a voice check is offered. */
const PROFILE_KEPT = ["age", "level", "look", "shortTasks"] as const satisfies readonly (keyof StudentProfile)[];

function tutorOnly<T extends object>(record: T, fields: Record<string, Visibility>): Partial<T> {
  return Object.fromEntries(Object.entries(record).filter(([k]) => fields[k] !== "tutor")) as Partial<T>;
}

export function forFamily(student: Student): Student {
  // A field the table does not know is the tutor's until someone decides.
  const rest = Object.fromEntries(
    Object.entries(tutorOnly(student, STUDENT_FIELDS)).filter(([k]) => k in STUDENT_FIELDS),
  ) as Student;
  const { profile, schedule, skills, customStyle, avatar } = student;

  const kept: StudentProfile = {};
  for (const key of PROFILE_KEPT) {
    if (profile?.[key] !== undefined) Object.assign(kept, { [key]: profile[key] });
  }
  const copy: Student = {
    ...rest,
    // Evidence the tutor took out, with the tutor's reason, is not the family's;
    // nor is the tutor's "why" on a correction, who set a mistake's type, or
    // which account did it.
    skills: (skills ?? []).map(({ removed, ...s }) => {
      void removed;
      return {
        ...s,
        ...(s.evidence && {
          evidence: s.evidence.map(({ by, note, ...e }) => {
            void by;
            return e.source === "tutor" || note === undefined ? e : { ...e, note };
          }),
        }),
        ...(s.mistakes && { mistakes: s.mistakes.map(({ typedBy, ...m }) => (void typedBy, m)) }),
      };
    }),
    ...(profile && { profile: kept }),
    // The week view reads the schedule's days and time; its log is the tutor's.
    ...(schedule && { schedule: { ...schedule, log: undefined } }),
  };
  if (avatar?.kind === "photo") {
    // The photo is the family's to see; the record of who confirmed consent is the tutor's.
    copy.avatar = { kind: "photo", file: avatar.file, at: avatar.at };
  }
  if (customStyle) {
    // The description it was made from is the tutor's "About them".
    const { madeFrom, ...style } = customStyle;
    void madeFrom;
    copy.customStyle = { ...style, madeFrom: "" };
  }
  return copy;
}

export function forFamilyLesson(lesson: Lesson): Lesson {
  const rest = Object.fromEntries(
    Object.entries(tutorOnly(lesson, LESSON_FIELDS)).filter(([k]) => k in LESSON_FIELDS),
  ) as Lesson;
  const { parentMessage, homework, review } = lesson;

  const copy: Lesson = {
    ...rest,
    transcript: [],
    debrief: [],
    debriefTranscript: [],
  };
  delete copy.parentMessage;
  delete copy.homework;
  delete copy.review;
  return {
    ...copy,
    // A note to the parent counts once the tutor has sent it, not before.
    ...(parentMessage?.copiedAt && { parentMessage }),
    // The pictures the tutor did not pick are not the child's homework, and
    // the fairness notes on a build are for the tutor (F11-T03).
    ...(homework && { homework: { ...homework, candidates: undefined, qualityNotes: undefined } }),
    // Which skills and when stay; why, in the tutor's words, does not.
    ...(review && { review: { ...review, reason: "", comment: undefined, stateReason: undefined } }),
  };
}

/**
 * What the homework game in the child's browser is given (F15-T04).
 *
 * The game page is the one family page that hands records to the browser:
 * the games and their earlier scores go into the page as they are, so it can
 * play them and show how it went. Only what playing needs goes:
 * - each game without the learner's skill ids it practises (the tutor's
 *   memory) or when the tutor last edited it;
 * - each earlier result without "kindest" - the tutor's view of which
 *   "What would you do?" answer was the kindest. It is never a score and is
 *   not the child's to read back (no grading of choices, D28-D36).
 * Nothing else of the homework reaches the browser from here; the server
 * still marks every answer against its own copy.
 */
export type ChildGame = {
  exercises?: Exercise[];
  results?: ExerciseResult[];
};

export function forChildGame(homework: Pick<Homework, "exercises" | "results">): ChildGame {
  return {
    ...(homework.exercises && {
      exercises: homework.exercises.map(({ skillIds, edited, ...game }) => {
        void skillIds;
        void edited;
        return game as Exercise;
      }),
    }),
    ...(homework.results && {
      results: homework.results.map((r) => ({
        ...r,
        ...(r.rounds && {
          rounds: r.rounds.map(({ kindest, ...round }) => {
            void kindest;
            return round;
          }),
        }),
      })),
    }),
  };
}
