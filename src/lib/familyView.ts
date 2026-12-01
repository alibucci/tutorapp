import type { Lesson, Student, StudentProfile } from "./types";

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

/** Profile fields the family pages use: how the homework looks, whether a voice check is offered. */
const PROFILE_KEPT = ["age", "level", "look", "shortTasks"] as const satisfies readonly (keyof StudentProfile)[];

export function forFamily(student: Student): Student {
  const {
    login, // the password hash
    recordingConsent, // who signed, by name
    brief, // written for the tutor
    pilot, // the tutor's and parent's notes week by week
    teaching, // the tutor's own instructions
    redo, // the tutor's picks from the answers
    memoryLog, // who changed the learner's memory and why
    suggestions, // the tutor's queue: unconfirmed, with quotes from lessons
    profile,
    schedule,
    skills,
    ...rest
  } = student;
  void [login, recordingConsent, brief, pilot, teaching, redo, memoryLog, suggestions];

  const kept: StudentProfile = {};
  for (const key of PROFILE_KEPT) {
    if (profile?.[key] !== undefined) Object.assign(kept, { [key]: profile[key] });
  }
  return {
    ...rest,
    // Evidence the tutor took out, with the tutor's reason, is not the family's.
    skills: (skills ?? []).map(({ removed, ...s }) => (void removed, s)),
    ...(profile && { profile: kept }),
    // The week view reads the schedule's days and time; its log is the tutor's.
    ...(schedule && { schedule: { ...schedule, log: undefined } }),
  };
}

export function forFamilyLesson(lesson: Lesson): Lesson {
  const {
    transcript,
    debrief,
    debriefTranscript,
    summary, // the tutor's diagnosis, quotes included
    planCheck,
    autoFailed,
    request, // the tutor's own words asking for extra homework
    parentMessage,
    homework,
    skillsUndone, // the tutor's reason for undoing the lesson's skill changes
    ...rest
  } = lesson;
  void [transcript, debrief, debriefTranscript, summary, planCheck, autoFailed, request, skillsUndone];

  return {
    ...rest,
    transcript: [],
    debrief: [],
    debriefTranscript: [],
    // A note to the parent counts once the tutor has sent it, not before.
    ...(parentMessage?.copiedAt && { parentMessage }),
    // The pictures the tutor did not pick are not the child's homework.
    ...(homework && { homework: { ...homework, candidates: undefined } }),
  };
}
