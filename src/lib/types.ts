import type { AvatarLook } from "./avatarLook";
import type { PlanHorizon } from "./planHorizon";
export type LessonMode = "online" | "classroom";

/**
 * BCP-47 tag handed to the browser's recogniser. Everything downstream is built
 * on the transcript, so getting this wrong quietly ruins the whole lesson.
 */
export const LESSON_LANGUAGES = [
  { tag: "en-US", label: "English" },
  { tag: "zh-CN", label: "Chinese (Mandarin)" },
] as const;

export const DEFAULT_LANGUAGE = "en-US";

/** Name of the language, for telling a model which language to write in. */
export function languageName(tag: string): string {
  return LESSON_LANGUAGES.find((l) => l.tag === tag)?.label ?? "English";
}

export type Speaker = "tutor" | "student" | "unknown";

/** One utterance captured live. */
export type TranscriptSegment = {
  /** ms since lesson start */
  t: number;
  text: string;
  /** confidence reported by the recognizer, 0..1, when available */
  confidence?: number;
  /** Filled in after the lesson, only when both voices were recorded. */
  speaker?: Speaker;
  /**
   * Group lessons only: who said this line - "tutor", a student's id, or
   * "unknown". Suggested from the names the tutor calls, checked by the tutor.
   */
  who?: string;
  /**
   * Which debrief prompt was on screen when this utterance began. Set by the
   * caller rather than derived from `t`, because `t` is when the recogniser
   * handed the text over, which can be most of a minute after it was said.
   */
  tag?: string;
};

/**
 * Who the microphone is allowed to capture.
 * `tutor` is the fallback when there is no consent on file.
 */
export type Capture = "tutor" | "both";

/** Something that could have stopped or corrupted the capture mid-lesson. */
export type CaptureInterruption = {
  at: string;
  kind: "page-hidden" | "track-muted" | "track-ended" | "audio-suspended";
};

export const INTERRUPTION_LABEL: Record<CaptureInterruption["kind"], string> = {
  "page-hidden": "app went to the background",
  "track-muted": "microphone was taken away",
  "track-ended": "microphone stream ended",
  "audio-suspended": "audio was suspended by the system",
};

/**
 * Where an answer's words came from (F10-T03): said aloud and transcribed,
 * typed, both, or said and then changed by the tutor on the check screen.
 * Absent on answers saved before this was recorded.
 */
export type DebriefSource = "said" | "typed" | "both" | "corrected";

/** One point on which the debrief and the recording disagree, each side in its own words. */
export type DebriefConflict = { what: string; debrief: string; lesson: string };

export type DebriefAnswer = {
  promptId: string;
  text: string;
  source?: DebriefSource;
};

/** What the model pulls out of transcript + debrief. */
export type LessonSummary = {
  covered: string[];
  struggles: { what: string; evidence: string }[];
  improvements: { what: string; evidence: string }[];
  teachingSignals: { correction: string; concept: string }[];
  whatMatters: string;
  nextLesson: string[];
  /** Suggested focus line for the homework, addressed to the child. */
  homeworkFocus?: string;
  generatedAt: string;
  model: string;
};

/**
 * The tutor edits the English; the Chinese is always a translation of it, so
 * the two can never say different things.
 */
export type ParentMessage = {
  en: string;
  zh: string;
  generatedAt: string;
  editedAt?: string;
  /** When the tutor last copied it - the closest we get to "sent". */
  copiedAt?: string;
  model: string;
  /**
   * The child's own words, word for word from the transcript, when the
   * message carries a line quoting them (see parentLines.ts). Cleared when the
   * tutor deletes that line from the English.
   */
  quote?: string;
};

/**
 * The tutor's own name for one material in a learner's Materials list, and
 * whether it is archived there (UI/UX V2, Student Materials, decided by Alibi
 * on 13 Dec 2026). Only that list reads it: the record itself - what the
 * learner did, what the family saw - is never renamed or removed by it.
 */
export type MaterialMeta = {
  /** Shown in Materials in place of the record's own title. */
  title?: string;
  /** Kept out of the list until restored. */
  archivedAt?: string;
};

/** The materials one lesson record shows in a learner's list. */
export type LessonMaterial = "lesson" | "homework" | "review" | "summary";

/** Who was in a group lesson, as the tutor marked it (UI/UX V2). */
export const ATTENDANCE = ["present", "late", "left-early", "absent", "unknown"] as const;
export type Attendance = (typeof ATTENDANCE)[number];

export type Lesson = {
  id: string;
  title: string;
  /** One student per lesson: attribution from tutor-only audio is only
   *  trustworthy one-to-one. Several children are a "group" lesson, split into
   *  one of these for each of them after the tutor checks who said what. */
  studentId: string;
  mode: LessonMode;
  /** Language spoken in the lesson, for the recogniser. */
  language: string;
  /** Fixed when the lesson is created, from the student's consent. */
  capture: Capture;
  /**
   * "intro" is a spoken note about a child nobody has taught yet: no
   *  recording, different questions, and the summary knows it is not a lesson.
   *
   * "group" is a lesson with several children. It holds the shared recording
   * and debrief, only the tutor ever sees it, and it is split into one ordinary
   * lesson per child - so a child's page, homework and parents' notes work as
   * they always have, and nobody sees another child's answers.
   *
   * "practice" is extra homework the tutor asked for - see `request`.
   */
  kind?: "intro" | "group" | "practice";
  /**
   * On "practice": homework from a programme (see src/content), not from
   * the tutor's words. Which story it is was picked by the system.
   */
  module?: LessonModule;
  /**
   * On "practice": extra homework with no lesson behind it, built from what
   * the tutor asked for in their own words.
   */
  request?: string;
  /**
   * On "practice": the lesson whose homework this one was made from, when the
   * tutor sent it on to another child (F11-T04, D37). Built afresh for this
   * child; nothing of the other child's comes with it. Tutor only.
   */
  copiedFrom?: string;
  /**
   * On "practice": a Smart Review - practice built from the learner's memory
   * (memory.ts), not from one lesson. Absent on every other homework.
   */
  review?: SmartReview;
  /** The children in a group lesson. `studentId` is the first of them. */
  groupStudentIds?: string[];
  /** On a group lesson, once split: the lesson made for each child. */
  groupLessonIds?: string[];
  /** On a child's lesson: the group lesson it was split from. */
  groupId?: string;
  /**
   * On a group lesson: the saved group (StudentGroup) it was taught to, when
   * it was started from one. The group's own history is read through this.
   * Who actually took part is `groupStudentIds`, never the group's members
   * today: a child who joined later was not there.
   */
  studentGroupId?: string;
  /**
   * On a group lesson: who was there, as the tutor marked it (UI/UX V2,
   * group lesson), by child id. Unmarked is unknown. It is the tutor's
   * record of the room only: it is not participation or achievement. It
   * used to not decide homework either; founder decision (14 Dec 2026)
   * narrows that to one case - see `attendanceHeld` below.
   */
  attendance?: Partial<Record<string, Attendance>>;
  /**
   * On a child's own lesson split from a group one (founder decision, 14 Dec
   * 2026): this child was marked `absent` on the group lesson, so homework
   * is not built or sent by itself - nothing is fabricated from a lesson the
   * child was not at. The tutor assigns it by hand from the review page
   * (HomeworkPanel), which runs the same pipeline on demand. The hold stays
   * on the record once the tutor lifts it (`releasedAt`), as evidence that
   * the child was marked absent; a later attendance correction to anything
   * but absent removes it, and marking absent after the split adds it, while
   * the homework is still unsent. Irrelevant after `homework.sentAt`.
   */
  attendanceHeld?: { at: string; releasedAt?: string };
  /** The tutor's names and archiving for this lesson's materials, by material (UI/UX V2). */
  materialMeta?: Partial<Record<LessonMaterial, MaterialMeta>>;
  /** Taught from this card of a lesson plan; `storyId` for a Bible story, `characterId` for a Character Development card. */
  planCard?: { planId: string; cardId: string; storyId?: string; characterId?: string };
  /** What of the plan the lesson reached, read from the recording and debrief. */
  planCheck?: PlanCheck;
  /**
   * What a lesson taught from a plan card was taught from (F10-T02): the
   * plan's points and the slides' version when it started, and the slides'
   * version when it ended if they were changed during it. The after-lesson
   * check compares the lesson with these, not with the card as edited since.
   * Absent on lessons from before it, and on lessons taught from no card.
   */
  taughtFrom?: TaughtFrom;
  /**
   * The slides shown while the lesson ran (F10-T02), as the slide window
   * opened in the app reported them: each slide once, when it first stayed
   * on screen. Shown is not taught. Absent: nothing is known - the slides
   * were taught from a saved file, not opened in the app, or the lesson is
   * from before this was recorded.
   */
  shown?: ShownSlide[];
  createdAt: string;
  startedAt?: string;
  endedAt?: string;
  /** ms of audio actually written (gate-open time in classroom mode) */
  recordedMs?: number;
  /** Empty means the recording ran start to finish uninterrupted. */
  interruptions: CaptureInterruption[];
  transcript: TranscriptSegment[];
  debrief: DebriefAnswer[];
  debriefTranscript: TranscriptSegment[];
  /**
   * The tutor's private note on this lesson, written with the debrief
   * (F10-T03): for the tutor alone. Never sent to a model, never in anything
   * the family sees, and not copied to the children's own lessons when a
   * group lesson is split.
   */
  privateNote?: string;
  /**
   * The tutor went on without a debrief (F10-T03). The summary and homework
   * are then written from the recording alone, and the summary says so.
   * Cleared when a debrief is saved after all.
   */
  debriefSkipped?: { at: string };
  /** When the debrief's answers were last saved: later than the summary means it is out of date. */
  debriefAt?: string;
  /**
   * Where the tutor's debrief and the lesson recording say different things
   * about the same point, as the summary found them (F10-T03, LI-04). Shown
   * to the tutor to check; never decided either way, and never sent on.
   */
  conflicts?: DebriefConflict[];
  /**
   * When the retention rule (retention.ts) emptied `transcript` and
   * `debriefTranscript` because everything made from them was done. The
   * summary, the debrief answers and the homework stay.
   */
  transcriptClearedAt?: string;
  summary?: LessonSummary;
  /** Short note for the parent, sent by the tutor over WeChat. */
  parentMessage?: ParentMessage;
  homework?: Homework;
  /**
   * The automatic summary - games - send did not get through. Cleared when it
   * does; the tutor's home screen shows it as something to retry.
   */
  autoFailed?: { at: string; error: string };
  /** Set once the tutor has accepted this lesson's changes to the student
   *  model. Nothing reaches the student before that. */
  skillsAppliedAt?: string;
  /**
   * The tutor took this lesson's skill changes back (memoryPolicy.ts): wrong
   * child, wrong lesson. `skillsAppliedAt` is cleared at the same time; the
   * change log on the student keeps what was undone.
   */
  skillsUndone?: { at: string; by: string; reason: string };
};

/** Why and how a Smart Review was made, and what became of it. */
export type SmartReview = {
  /** Why, for the tutor: which skills, and what in the evidence chose them. */
  reason: string;
  /** The skills it practises. */
  skillIds: string[];
  /** How long it is meant to take. */
  minutes: number;
  /** The tutor pressed "Generate", or the learning schedule made it. */
  by: "tutor" | "schedule";
  /** The schedule's slot it belongs to ("2026-11-26"), so a slot is never filled twice. */
  slot?: string;
  /** What the tutor asked for when making it. */
  comment?: string;
  /** The newest evidence it was built on: newer results mean the draft may be out of date. */
  builtOn?: string;
  /** Set by the tutor or the queue; otherwise its state follows the homework. */
  state?: "deferred" | "skipped" | "archived";
  stateAt?: string;
  stateReason?: string;
};

// ---------------------------------------------------------------------------
// The student model: what accumulates across lessons.
// ---------------------------------------------------------------------------

export type SkillStatus = "struggling" | "improving" | "solid";

export const SKILL_STATUS_LABEL: Record<SkillStatus, string> = {
  struggling: "Needs work",
  improving: "Coming along",
  solid: "Solid",
};

/**
 * What kind of thing a skill is. A lesson's topic ("Animals at the zoo") is
 * not a skill; "naming animals" is vocabulary, "it can + verb" is grammar.
 */
export const SKILL_AREAS = [
  "grammar",
  "vocabulary",
  "speaking",
  "listening",
  "reading",
  "writing",
  "pronunciation",
  "comprehension",
  "curriculum",
  "other",
] as const;
export type SkillArea = (typeof SKILL_AREAS)[number];

/**
 * The seven core English domains (taxonomy.ts). Fixed: the model files a new
 * skill under one of these, never under a domain of its own.
 */
export const DOMAINS = ["grammar", "vocabulary", "speaking", "listening", "reading", "writing", "pronunciation"] as const;
export type Domain = (typeof DOMAINS)[number];

/**
 * The areas the model may give a new skill: a domain, the programme track or
 * "other". "comprehension" stays readable on older records only - it stood
 * for reading or listening, and a new skill says which.
 */
export const PROPOSABLE_AREAS = [...DOMAINS, "curriculum", "other"] as const;

export const SKILL_AREA_LABEL: Record<SkillArea, string> = {
  grammar: "Grammar",
  vocabulary: "Vocabulary",
  speaking: "Speaking",
  listening: "Listening",
  reading: "Reading",
  writing: "Writing",
  pronunciation: "Pronunciation",
  comprehension: "Understanding",
  curriculum: "Programme",
  other: "Other",
};

/**
 * What an activity asks of the learner (evidence.ts): picking from options,
 * producing it without options, or using it in an open task. A lesson is the
 * tutor's observation instead.
 */
export type AssessmentType = "recognition" | "recall" | "application" | "observation";

/** Whether the learner had help. Unknown is never taken as independent. */
export type Assistance = "independent" | "assisted" | "unknown";

/**
 * Separate kinds of evidence, not steps in order (F02 LE-02). A slide shown
 * is not proof it was taught, and taught is not proof it was learnt.
 */
export type Progression = "planned" | "presented" | "taught" | "demonstrated" | "retained";

/**
 * How far a piece of evidence can be trusted (F02 LE-05, F02-T04). Absent
 * means reliable, so every older record reads as it always did. Anything
 * else is kept and shown, and never moves a learning state (evidence.ts):
 * - uncertain: may be right, nobody can say (a line nobody could attribute);
 * - missing: the result itself is not there;
 * - conflicting: two records of the same thing disagree.
 */
export type EvidenceReliability = "reliable" | "uncertain" | "missing" | "conflicting";

/**
 * One piece of evidence about a skill: a lesson, or a homework game. These
 * fields are what happened; what it means is worked out when read
 * (evidence.ts), so new rules never rewrite the record. The fields after
 * `note` are newer and absent on older records.
 */
export type SkillEvidence = {
  at: string;
  /**
   * "tutor": the tutor corrected the status outside a lesson (memoryPolicy.ts).
   * "live": a check played in a live lesson, answered by a child the tutor
   * named (F05-T05); `lessonId` is "" and `live` says where it came from.
   */
  source: "lesson" | "homework" | "review" | "tutor" | "live";
  lessonId: string;
  /** Homework: first-attempt rounds right out of rounds marked. */
  right?: number;
  total?: number;
  /** Lesson: the status the tutor accepted, with its reason. */
  status?: SkillStatus;
  note?: string;
  /** Homework: the game played. With lessonId, it names one activity. */
  kind?: ExerciseKind;
  /** Homework: rounds left unmarked (skipped, nothing heard). Never wrong. */
  skipped?: number;
  /** Set by code from the kind (evidence.ts); "observation" for a lesson. */
  assessment?: AssessmentType;
  assistance?: Assistance;
  /** Only where it is known: a lesson that dealt with the skill is "taught". */
  progression?: Progression;
  /**
   * The other skills the same activity was recorded on. It counts once on
   * each skill, and this says they were one attempt, not several.
   */
  sharedWith?: string[];
  /** On a "tutor" entry: the account that made the correction. */
  by?: string;
  /** Absent: reliable. Set by a source that cannot vouch for it (F02-T04); then it never moves a state. */
  reliability?: EvidenceReliability;
  /**
   * A live lesson's check (source "live", F05-T05): which plan card, which
   * check and which version of it, so the result can be traced back to the
   * answers kept on the card (PlanCard.live). `attempts` is every answer
   * counted, first goes and retries; right/total are first goes only.
   */
  live?: {
    planId: string;
    cardId: string;
    checkId: string;
    version: number;
    attempts: number;
    /** The lesson taught from the card, when one was linked at the time. */
    lessonId?: string;
    objectiveIds?: string[];
  };
};

/**
 * Why a mistake was made, as far as anyone can tell. Code says "technical"
 * or "knowledge_gap" only where it can (evidence.ts); "slip" is for the
 * tutor to say. Everything else is "unclear".
 */
export type MistakeType = "knowledge_gap" | "slip" | "technical" | "unclear";

/** A concrete thing the child got wrong, kept so practice can return to it. */
export type SkillMistake = {
  at: string;
  lessonId: string;
  asked: string;
  answered: string;
  correct?: string;
  /** The game it was made in. Absent on older records. */
  kind?: ExerciseKind;
  /** Set only by a person; otherwise worked out when read (evidence.ts). */
  type?: MistakeType;
  /** Who set `type`, when, and why. The answer itself is never changed. */
  typedBy?: { at: string; by: string; reason?: string };
};

/**
 * Evidence the tutor took out: a wrong result, a lesson applied to the wrong
 * child. Kept word for word with the reason, so the history stays true while
 * the states are worked out without it.
 */
export type RemovedEvidence = {
  at: string;
  by: string;
  reason: string;
  evidence?: SkillEvidence;
  /** The mistakes that came from the same activity, removed with it. */
  mistakes?: SkillMistake[];
};

/**
 * Where a skill stands for practice, worked out from its status and its
 * evidence - never typed in, and never a made-up percentage.
 */
export type MemoryState = "not_assessed" | "learning" | "needs_review" | "improving" | "retained";

export const MEMORY_STATE_LABEL: Record<MemoryState, string> = {
  not_assessed: "Not assessed",
  learning: "Learning",
  needs_review: "Needs review",
  improving: "Improving",
  retained: "Retained",
};

/**
 * The five approved descriptive states (F01 SI-07, F02 LE-05), worked out by
 * versioned rules in evidence.ts. Shown beside MemoryState, which still
 * decides Smart Review timing.
 */
export type LearningState = "insufficient_evidence" | "introduced" | "needs_practice" | "developing" | "demonstrated_strength";

export const LEARNING_STATE_LABEL: Record<LearningState, string> = {
  insufficient_evidence: "Insufficient evidence",
  introduced: "Introduced",
  needs_practice: "Needs practice",
  developing: "Developing",
  demonstrated_strength: "Demonstrated strength",
};

export type Skill = {
  /**
   * Stable id: the skill keeps it when the tutor renames or merges it. Older
   * records have none and are given one when next read (see memory.ts).
   */
  id?: string;
  /** Short topic name, stable enough to match across lessons. */
  topic: string;
  status: SkillStatus;
  /** One line a child can act on, phrased as a goal rather than a verdict. */
  note: string;
  /** Concrete thing to practise. */
  practice?: string;
  firstSeen: string;
  lastSeen: string;
  lessonIds: string[];
  area?: SkillArea;
  /** The broader skill this is part of: "Past Simple" for "irregular verbs". */
  parent?: string;
  /** Names it was known by before a merge, so history and matching keep working. */
  aliases?: string[];
  /** Newest last, capped (memory.ts). */
  evidence?: SkillEvidence[];
  /** Newest last, capped. */
  mistakes?: SkillMistake[];
  /** Last time homework or a review practised it. */
  lastPracticed?: string;
  /** When it is due to come back in practice (spaced repetition). */
  reviewAt?: string;
  /** Spaced-repetition step: how far apart the reviews have grown. */
  step?: number;
  /** Evidence the tutor removed, with the reason, newest last (memoryPolicy.ts). */
  removed?: RemovedEvidence[];
};

/**
 * Where a change to the learner's memory or profile came from (F01 SI-08):
 * - automatic: an attributed result recorded by the app (a homework game);
 * - tutor_edit: the tutor changed it directly (profile, programme, schedule);
 * - accepted_suggestion: the model proposed it and the tutor accepted it;
 * - correction: the tutor corrected an interpretation (status, mistake type,
 *   wrong evidence, a merge), the original results kept;
 * - undo: the tutor took back a lesson's accepted changes.
 */
export type MemoryChangeSource = "automatic" | "tutor_edit" | "accepted_suggestion" | "correction" | "undo";

/** One entry in a student's change log. See memoryPolicy.ts for who may write what. */
export type MemoryChange = {
  id: string;
  at: string;
  studentId: string;
  source: MemoryChangeSource;
  /** Which kind of write (memoryPolicy.ts WRITE_POLICY). */
  write: string;
  /** "tutor:<id>", "admin:<id>" or "system:<what>". Never a model. */
  by: string;
  /** One plain line for the tutor. */
  summary: string;
  lessonId?: string;
  skillIds?: string[];
  /** The same automatic result arriving twice has the same key: the second is ignored. */
  key?: string;
  reason?: string;
  /** Only the values that changed. Free text is named, not copied. */
  before?: Record<string, unknown>;
  after?: Record<string, unknown>;
  /** On an accepted lesson's changes: when the tutor undid them. */
  undoneAt?: string;
};

/** A status change the model proposes after a lesson, pending tutor approval. */
export type SkillChange = {
  /** The existing skill this is, when the model matched one (memory.ts ids). */
  skillId?: string;
  topic: string;
  area?: SkillArea;
  /** The broader skill it belongs to, when there is one. */
  parent?: string;
  /** Absent when the topic is new. */
  from?: SkillStatus;
  to: SkillStatus;
  note: string;
  practice?: string;
  reason: string;
};

/** Written parental consent to record the child. Without it, capture stays
 *  tutor-only however the lesson is set up. */
export type RecordingConsent = {
  grantedAt: string;
  /** Who gave it, as the tutor recorded it. */
  grantedBy: string;
};

/**
 * A tenant (F17): the smallest unit that owns tutors. A tutor belongs to one
 * agency at most, and a student, group, lesson and plan belong to a tutor, so
 * they inherit the tenant through it - no second `agencyId` that can drift.
 * Absent on every tutor today: no agency is the single implicit tenant, so
 * nothing changes until the flag opens and the backfill runs (ARCH-F17).
 */
export type Agency = {
  id: string;
  name: string;
  createdAt: string;
  /** Archived agencies keep every record and are inert: no attach, no move. */
  archivedAt?: string;
};

/** The only two roles inside an agency (ARCH-F17). */
export type AgencyRole = "admin" | "member";

/** Longest agency name the form and the API accept. */
export const AGENCY_NAME_MAX = 120;

export type Tutor = {
  id: string;
  /**
   * Login: a short name ("anna.k") or an address. Created by the superadmin -
   * nobody signs themselves up. Not where mail goes. It never
   * changes: the release lists in the environment name tutors by it. The
   * tutor's own confirmed address (`noticeEmail`) signs them in as well.
   */
  email: string;
  name: string;
  /** How they appear in their own workspace (FF-014): a drawn face or their own photo. Absent: initials. */
  avatar?: AvatarLook;
  /**
   * A new account, or one the administrator reset, holds a hash of a random
   * password nobody knows until the tutor opens `passwordLink`.
   */
  passwordHash: string;
  /**
   * Set until the tutor picks their own password. Accounts made before the
   * links existed were handed a temporary password; it still signs them in,
   * but only as far as the page that asks for a new one.
   */
  mustChangePassword: boolean;
  /**
   * The one live link that sets a password: the invitation from the
   * administrator, their reset, or the tutor's own "forgot password". Only
   * a hash is kept, so the data folder alone cannot open the account.
   */
  passwordLink?: { tokenHash: string; expiresAt: string; kind: "invite" | "reset" };
  /**
   * Bumped whenever every existing session should stop working: a suspension,
   * an admin password reset, or the tutor changing their own password. Sessions
   * carry the value they were issued with, so an old cookie stops matching.
   */
  tokenVersion: number;
  active: boolean;
  createdAt: string;
  /**
   * The agency this tutor belongs to (F17). Absent: the single implicit
   * tenant. Only meaningful while AGENCY_TENANTS is open.
   */
  agencyId?: string;
  /**
   * Inside the agency. "admin" is the one role that may manage the agency's
   * other tutors and move its students (ARCH-F17); everyone else is a member.
   * Absent on a tutor with no agency.
   */
  agencyRole?: AgencyRole;
  /** Where to send notices, once this tutor has connected Telegram. */
  telegram?: { chatId: string; name: string; linkedAt: string };
  /** A connection in progress: the code the tutor is about to send the bot. */
  telegramLink?: { code: string; expiresAt: string };
  /**
   * The tutor's own email: where a forgotten password is reset and homework
   * notices go, and a second name to sign in with. Not the login, which is
   * often made up and no mailbox. It counts only once the tutor has opened the
   * link sent to it, and a tutor cannot use the app until one has been (when
   * the server can send mail). The field keeps its first name, from when it
   * was for notices only, so no record needs rewriting.
   */
  noticeEmail?: {
    address: string;
    confirmedAt?: string;
    /** The confirmation link's secret, until it is used. */
    token?: string;
    sentAt?: string;
  };
  /**
   * A new address waiting for its link, while the confirmed one above keeps
   * working. Without it, a typo while changing would cost the tutor their
   * only way back in.
   */
  emailChange?: { address: string; token: string; sentAt: string };
  /** False: no homework notices by email. The address itself stays. */
  emailNotices?: boolean;
  /** Pictures drawn for lesson plans this month: a paid service, so capped. */
  planImages?: { month: string; count: number };
  /**
   * How this tutor usually teaches, set once in their account so they do not
   * type it at every build. Absent on older records and when cleared: the
   * prompts are then exactly what they were. See teaching.ts.
   */
  teaching?: TeachingPrefs;
  /**
   * The tutor's own choice of interface language (multilingual epic,
   * foundation PR - proposed here, Alibi's decision in review). Interface
   * text only: never the lesson's teaching language, a student's own
   * language, or `explanationLanguage` above. A code from
   * `src/i18n/locales.ts`'s LOCALES; absent means the site's default.
   */
  uiLocale?: string;
};

/** How much homework the tutor usually gives. Absent means the usual amount. */
export type HomeworkWorkload = "light" | "usual" | "more";

/**
 * A tutor's usual way of teaching, every field optional. The same shape
 * overrides it for one learner (`Student.teaching`). A one-off wish at a
 * build is neither: it is never stored here.
 */
export type TeachingPrefs = {
  /** "Communicative; correct gently by saying it back the right way". */
  approach?: string;
  /** "Start with a song, end with a quick quiz". */
  structure?: string;
  /** "Role-play and movement games; few worksheets". */
  activities?: string;
  /** "Simple, bright pictures; real photos for older learners". */
  visuals?: string;
  /** The language of the tutor's own notes, e.g. "Russian". Never the content's. */
  explanationLanguage?: string;
  workload?: HomeworkWorkload;
  /** Anything else, in the tutor's words. */
  instructions?: string;
};

export type Student = {
  id: string;
  /** The tutor who owns this student. */
  tutorId: string;
  name: string;
  createdAt: string;
  recordingConsent?: RecordingConsent;
  /**
   * The learner's own yes to having their pronunciation scored. Only an adult
   * can give it, only from their own homework screen - never the tutor.
   */
  voiceConsent?: VoiceConsent;
  /** Opaque URL keys - a link is one way in, an account the other. */
  studentKey: string;
  parentKey: string;
  /** One sign-in the child and the parent share, made by the tutor. */
  login?: FamilyLogin;
  /** Id from GAME_STYLES - what the child's homework looks like. */
  gameStyle?: string;
  skills: Skill[];
  /**
   * Set when the tutor archives the child. Off the tutor's list, and every
   * way in for the family stops working - links, sign-in, open sessions - but
   * the lessons and homework are kept, and restoring brings it all back.
   */
  archivedAt?: string;
  /** Who this learner is, so the homework can fit them. See profile.ts. */
  profile?: StudentProfile;
  /**
   * How the learner appears to their tutor and their family (FF-003,
   * F01-T14): a drawn face, or a photo only where photos are open and the
   * guardian's permission was confirmed. Absent: initials.
   */
  avatar?: AvatarLook;
  /**
   * A theme made for this learner from what the tutor wrote about them. Used
   * when `gameStyle` is "custom". Same shape as a ready-made theme.
   */
  customStyle?: CustomStyle;
  /**
   * Programmes outside English, switched on one by one. Absent means off, so
   * a record from before this field needs nothing done to it.
   */
  modules?: { christianity?: ModuleState };
  /**
   * Homework mistakes the tutor asked to see again ("Practise these next
   * time"). The next homework built for this learner works them in; see
   * redo.ts.
   */
  redo?: RedoItem[];
  /** When Smart Reviews come by themselves (schedule.ts). Absent: never. */
  schedule?: LearningSchedule;
  /** The tutor's last "before the next lesson" brief (brief.ts). */
  brief?: LearningBrief;
  /** A pilot of practice between lessons being measured (pilot.ts). */
  pilot?: PilotRecord;
  /**
   * The tutor's teaching defaults changed for this learner only, field by
   * field (teaching.ts). Absent: the tutor's defaults apply as they are.
   */
  teaching?: TeachingPrefs;
  /**
   * Who changed this learner's memory and profile, when and from where,
   * newest last (memoryPolicy.ts). Absent on older records.
   */
  memoryLog?: MemoryChange[];
  /**
   * Possible changes to the profile the app noticed, waiting for the tutor
   * (suggestions.ts). A pending one is not a fact: nothing that writes for
   * the learner reads this field. Absent on older records.
   */
  suggestions?: MemorySuggestion[];
  /**
   * When this learner usually has their lesson: days, start times and length,
   * on the tutor's clock (lessonTimes.ts). Absent: none set.
   */
  lessonTimes?: LessonTimes;
};

/** One usual lesson: 0 Sunday to 6 Saturday, and "HH:MM" on the tutor's clock. */
/** `minutes`: this slot's own length, when it differs from the usual one (FF-005). */
export type LessonSlot = { day: number; time: string; minutes?: number };

/** One usual lesson that does not happen on this date ("YYYY-MM-DD", the tutor's clock). */
export type ScheduleCancel = { date: string; time: string };

/**
 * A lesson on this date only, outside the weekly pattern - or the new place
 * of a usual one moved (`movedFrom`, which is also in `cancelled`).
 */
export type ScheduleExtra = { date: string; time: string; minutes: number; movedFrom?: ScheduleCancel };

/** A learner's or a group's usual lessons (lessonTimes.ts). */
export type LessonTimes = {
  /**
   * Sorted Monday first, then by time; one day may hold more than one. May
   * be empty for a flexible schedule with dated lessons only (FF-005).
   */
  slots: LessonSlot[];
  /** How long a lesson usually lasts, in minutes; a slot may say otherwise. */
  minutes: number;
  /**
   * Lessons a week the tutor plans, when the week has no fixed pattern:
   * a plan, never a booking - nothing shows on a day from it (FF-005).
   */
  perWeek?: number;
  /** Usual lessons that do not happen on one date (FF-005). */
  cancelled?: ScheduleCancel[];
  /** Lessons on one date only (FF-005). */
  extra?: ScheduleExtra[];
  /** A new weekly pattern from a date on; before it, `slots` still hold (FF-005). */
  next?: { from: string; slots: LessonSlot[]; minutes: number };
  updatedAt: string;
};

/** What a suggestion would change on the profile. */
export type SuggestionKind = "interest" | "level" | "focus" | "preference";

/**
 * What a suggestion rests on: one lesson (its summary), or a tracked skill
 * whose state the evidence rules worked out.
 */
export type SuggestionEvidence = {
  at: string;
  lessonId?: string;
  skillId?: string;
  /** A short quote or paraphrase, for the tutor. Never sent to a model. */
  quote?: string;
};

/**
 * One possible change to the learner's profile, for the tutor to accept,
 * edit and accept, or dismiss (F01 SI-09, F01-T08). Accepting goes through
 * memoryPolicy.ts as an "accepted_suggestion"; until then it changes nothing.
 */
export type MemorySuggestion = {
  id: string;
  kind: SuggestionKind;
  /** Kind and normalised value: the same suggestion twice has the same key. */
  key: string;
  /** What it would set or add: "football", "intermediate", "more speaking". */
  proposed: string;
  /** For the tutor: why. */
  reason: string;
  /** Who said it: the tutor in the debrief, the learner in the lesson, or the evidence rules. */
  basis: "tutor" | "learner" | "rules";
  source: "lesson_summary" | "evidence_rules";
  evidence: SuggestionEvidence[];
  /** A level suggestion: the level on the profile when it was raised. A different one since makes it stale. */
  levelWas?: EnglishLevel;
  state: "pending" | "accepted" | "dismissed";
  createdAt: string;
  updatedAt: string;
  /** The tutor's last decision on it, by account. `value` is what was accepted, edited or not; `note` why it was dismissed. */
  resolved?: { at: string; by: string; value?: string; note?: string };
  /** Dismissed before and raised again on newer evidence: when. */
  reraisedAt?: string;
};

/** When a pilot began, and what the tutor heard that the data cannot show. */
export type PilotRecord = {
  startedAt: string;
  weeks: number;
  /** Week by week, newest last: the parent's words, the tutor's own observations. */
  notes: { week: string; parent?: string; tutor?: string }[];
};

/**
 * The agency's rules for practice between lessons, set by the admin: the
 * schedule every new learner starts from, and the limits a tutor works within.
 */
export type LearningPolicy = {
  /** What a learner's schedule starts as, before the tutor changes it. */
  template: Pick<LearningSchedule, "reviewDays" | "time" | "timezone" | "minutes" | "maxPerWeek" | "mode">;
  /** Nothing the schedule makes reaches a child before a tutor approves it. */
  requireApproval: boolean;
  /** No learner's schedule may go above this many a week. */
  maxPerWeekCap: number;
  updatedAt: string;
};

/** A short learning summary for the tutor before the next lesson. */
export type LearningBrief = {
  at: string;
  /** The newest piece of evidence it was written from: newer means it is out of date. */
  upTo?: string;
  headline: string;
  covered: string[];
  practiceDone: string[];
  recurringMistakes: string[];
  improving: string[];
  needsPractice: string[];
  unfinished: string[];
  warmup: string;
  objectives: string[];
  model: string;
};

/**
 * How a scheduled Smart Review reaches the child: sent by itself, made ahead
 * for the tutor to approve, or not made at all until the tutor asks.
 */
export type DeliveryMode = "auto" | "approval" | "manual";

/** What happened at one of the schedule's slots, for the tutor to read. */
export type ScheduleEvent = {
  slot: string;
  at: string;
  outcome: "sent" | "awaiting_approval" | "deferred" | "skipped" | "failed";
  lessonId?: string;
  reason: string;
  /** Which try at this slot: 1, or 2 for the one retry. Older entries carry none. */
  attempt?: number;
  /**
   * Written when the slot is claimed, replaced by the outcome when the run
   * ends. A pending entry still there is a run that stopped before finishing.
   */
  pending?: boolean;
  /** The review this entry named was deleted: the slot is never made again. */
  deleted?: boolean;
};

/** A learner's own practice schedule between lessons. */
export type LearningSchedule = {
  enabled: boolean;
  /** Days a Smart Review comes: 0 Sunday to 6 Saturday, in the learner's time zone. */
  reviewDays: number[];
  /** Their usual lesson days, shown to the tutor; the queue does not need them. */
  lessonDays?: number[];
  /** "17:30", in the learner's time zone. */
  time: string;
  /** IANA name: "Asia/Shanghai". */
  timezone: string;
  minutes: number;
  /** Never more scheduled reviews than this in seven days. */
  maxPerWeek: number;
  mode: DeliveryMode;
  pausedAt?: string;
  updatedAt: string;
  /** The last slot dealt with - made, deferred or skipped - so none is dealt with twice. */
  lastSlot?: string;
  /** Newest last, capped. */
  log?: ScheduleEvent[];
};

/** One round the learner got wrong, kept for the next homework. */
export type RedoItem = {
  /** The lesson whose homework it came from. */
  fromLesson: string;
  kind: ExerciseKind;
  topic: string;
  /** What was asked, as the tutor read it in the answers. */
  asked: string;
  /** What the learner answered. */
  answered: string;
  /** The right answer, where the game has one. */
  correct?: string;
  savedAt: string;
  /**
   * The homework it went into. Kept while that homework can still be built
   * again, and dropped once a later one is built.
   */
  usedIn?: string;
};

/**
 * Where a learner is in a programme. Kept when the module is switched off,
 * so switching it on again carries on from the same story.
 */
export type ModuleState = {
  enabled: boolean;
  /** When the tutor ticked "the parent asked for this". Required to switch on. */
  parentAskedAt: string;
  /** Index of the next story in the programme. */
  position: number;
  /** Story ids the learner has passed. */
  passed: string[];
  /** A story not passed: the next homework starts with a short recap of it. */
  review?: string;
  /**
   * The next story could not be built and sent by itself. Cleared when one
   * goes out; the tutor's home screen shows it as something to retry.
   */
  failed?: { at: string; error: string };
};

/** What a programme homework is, fixed when it is built. */
export type LessonModule = {
  id: "christianity";
  storyId: string;
  /** The story recapped at the start, when the last one was not passed. */
  reviewOf?: string;
};

export type EnglishLevel = "beginner" | "elementary" | "intermediate" | "upper" | "advanced";
export type LearningGoal = "school" | "speaking" | "accent" | "other";

/**
 * What the tutor says about a learner. Nothing about health: a child who needs
 * short bursts gets `shortTasks`, never a diagnosis written down.
 */
export type StudentProfile = {
  age?: number;
  level?: EnglishLevel;
  goal?: LearningGoal;
  /** In the tutor's words: "a couple, 25, own a restaurant in Shanghai". */
  about?: string;
  /** Fewer, shorter tasks, and a change of activity more often. */
  shortTasks?: boolean;
  /** Overrides the look the age would pick. */
  look?: "game" | "plain";
  /**
   * What the parents require, in the tutor's words: "wants more speaking".
   * Typed by the tutor, so it is confirmed, and mandatory in the programme
   * (preferenceLines in profile.ts). The one place it is kept: a lesson
   * plan's own `parentWishes` is only read for plans made before this.
   * Read by the message to the parent too. Neither the parent nor the child
   * is shown it.
   */
  parentWish?: string;
  /** Their first language: "Mandarin". */
  nativeLanguage?: string;
  /** What they are into, in the tutor's words: "football, drawing dragons". */
  interests?: string;
  /** School, earlier English, exams: "Year 4, international school". */
  background?: string;
  /**
   * The tutor's private notes: for the tutor alone. Never sent to a model and
   * never shown to the family (founders' decision, 1 Dec 2026).
   */
  tutorNotes?: string;
  /** When the profile or programme was last saved, and by which account. */
  changed?: { at: string; by: string };
  /**
   * What the learning programme is for and about, set once so the tutor never
   * repeats the parents' wishes at each generation. Absent on older records,
   * which need nothing done to them. Kept apart from the game theme
   * (`Student.gameStyle`, `look`): that is how homework looks, this is what
   * it teaches.
   */
  learning?: LearningPrefs;
};

/** How far from the learner's level the content may move: one step at most. */
export type LearningDifficulty = "easier" | "level" | "stretch";

/**
 * Every field optional: an empty programme is simply not mentioned to the
 * model. Curriculum, requirements and avoid are mandatory, like the
 * profile's parentWish; the rest are ordinary preferences (PROGRAMME in
 * profile.ts says which is which).
 */
export type LearningPrefs = {
  /** "Conversational English, vocabulary, grammar and sentence building". */
  objectives?: string;
  /** Mandatory: what the content is about, e.g. "Bible stories" - whatever the game theme. */
  curriculum?: string;
  /** Topics to work in. */
  include?: string;
  /** Mandatory: topics never to use, a hard limit. */
  avoid?: string;
  /** Mandatory: "Homework uses only material covered in lessons". */
  requirements?: string;
  /** How they like to learn: "pictures help; likes to speak more than write". */
  preferences?: string;
  /** The tutor's standing instructions for this learner: "always start with a warm-up chat". */
  instructions?: string;
  /** What was agreed about the amount of work: "10 minutes of homework, no more". */
  workload?: string;
  /** Absent means "level". */
  difficulty?: LearningDifficulty;
  /**
   * Practice the app makes by itself waits for the tutor's OK before it is
   * sent. Only stored here; the schedule that sends such practice reads it.
   */
  approval?: boolean;
};

export type CustomStyle = {
  name: string;
  imageStyle: string;
  words: {
    start: string;
    step: string;
    done: string;
    reward: string;
    submit: string;
    cheer: string;
    heading?: string;
  };
  palette: {
    ground: string;
    panel: string;
    ink: string;
    accent: string;
    accentInk: string;
  };
  /** The description it was made from, so an unchanged one is not paid for twice. */
  madeFrom: string;
  madeAt: string;
};

/**
 * A username and password the tutor creates and hands to the family. One per
 * student, shared by the child and the parent - a family uses one phone and
 * one WeChat, and two passwords would just mean one forgotten. Children have
 * no email, so it is a username; the tutor resets it when it is forgotten.
 */
export type FamilyLogin = {
  username: string;
  passwordHash: string;
  /** Bumped on reset or removal, which signs out every device. */
  tokenVersion: number;
  createdAt: string;
};

// ---------------------------------------------------------------------------
// Homework: a picture the tutor picks, and the same tasks every time.
// ---------------------------------------------------------------------------

export const HOMEWORK_TASKS = [
  {
    id: "describe",
    prompt: "Describe the picture. What do you see here?",
    hint: "Say or write at least three sentences.",
  },
  {
    id: "next",
    prompt: "What do you think will happen next?",
    hint: "Tell the story forward.",
  },
] as const;

export const ADJECTIVES_TASK =
  "Give me 3 adjectives that describe this situation the best.";

export type HomeworkAnswers = {
  describe: string;
  next: string;
  adjectives: [string, string, string];
  submittedAt: string;
};

// ---------------------------------------------------------------------------
// Practice games: the drill half of homework, built from this lesson's
// mistakes. Three mechanics, each a different way to handle the same words.
// ---------------------------------------------------------------------------

/** Pick the word that belongs in the gap. */
export type ChooseRound = {
  /** The sentence, with "___" where the answer goes. */
  sentence: string;
  options: string[];
  /** Index into `options`. */
  answer: number;
  /** One short line shown after the tap, in words a child knows. */
  why: string;
};

/** Put the words in order to make the sentence. */
export type BuildRound = {
  /** The words in the right order; the game shuffles them. */
  answer: string[];
  /** What the sentence means, or when to use it. */
  why: string;
};

/** Let the right words through and turn the wrong ones away. */
export type CatchRound = {
  word: string;
  /** Whether this word follows the rule the game states. */
  keep: boolean;
};

/** Hear a sentence, then say it back. */
export type RepeatRound = {
  sentence: string;
  /** One short line on how to say it, shown after the answer. */
  tip: string;
};

/** One exchange: the other person speaks, then the learner says their line. */
export type DialogueRound = {
  them: string;
  you: string;
};

/** A question to answer out loud, in the learner's own words. */
export type SpeakRound = {
  question: string;
  /** What a good answer could sound like, shown after the answer. */
  example: string;
};

/** Which word fits a meaning: the vocabulary of the learner's topic. */
export type WordsRound = {
  meaning: string;
  options: string[];
  answer: number;
  why: string;
};

/** A question about a story the learner has just read. */
export type QuestionRound = {
  question: string;
  options: string[];
  answer: number;
  why: string;
};

/** Things from a story to put back in the order they happened. */
export type OrderRound = {
  /** In the right order; the game shuffles them. */
  events: string[];
  why: string;
};

/**
 * "What would you do?" Every option is a kind one; one is the kindest. There
 * is nothing to lose here, only something to notice.
 */
export type KindRound = {
  situation: string;
  options: string[];
  best: number;
  why: string;
};

type ExerciseBody =
  | { kind: "choose"; title: string; topic: string; rounds: ChooseRound[] }
  | { kind: "questions"; title: string; topic: string; rounds: QuestionRound[] }
  | { kind: "recall"; title: string; topic: string; rounds: QuestionRound[] }
  | { kind: "order"; title: string; topic: string; rounds: OrderRound[] }
  | { kind: "kindness"; title: string; topic: string; rounds: KindRound[] }
  | { kind: "repeat"; title: string; topic: string; rounds: RepeatRound[] }
  | {
      kind: "dialogue";
      title: string;
      topic: string;
      /** Where this happens and who the other person is. */
      setting: string;
      rounds: DialogueRound[];
    }
  | { kind: "speak"; title: string; topic: string; rounds: SpeakRound[] }
  | { kind: "words"; title: string; topic: string; rounds: WordsRound[] }
  | { kind: "build"; title: string; topic: string; rounds: BuildRound[] }
  | {
      kind: "catch";
      title: string;
      topic: string;
      /** What the child is collecting, e.g. "past tense words". */
      rule: string;
      rounds: CatchRound[];
    };

/**
 * One game. `skillIds` are the learner's skills it practises (memory.ts), so
 * its result is counted toward them; absent on games made before that.
 */
export type Exercise = ExerciseBody & {
  skillIds?: string[];
  /** When the tutor last changed its words or answers by hand (F11-T04). */
  edited?: string;
};

export type ExerciseKind = Exercise["kind"];

export const EXERCISE_LABEL: Record<ExerciseKind, string> = {
  choose: "Pick the right word",
  build: "Build the sentence",
  catch: "Keep the right words",
  repeat: "Listen and repeat",
  dialogue: "Role-play",
  speak: "Answer out loud",
  words: "Topic words",
  questions: "About the story",
  recall: "Remember the last story",
  order: "What came first?",
  kindness: "What would you do?",
};

/**
 * The kinds an English homework is built from. Closed on purpose: the planner
 * for extra homework picks from these, and the story kinds below only make
 * sense after a text to read.
 */
export const EXERCISE_KINDS = ["choose", "build", "catch", "repeat", "dialogue", "speak", "words"] as const;
export type EnglishKind = (typeof EXERCISE_KINDS)[number];

/** Tasks about a text read first ("Read and answer"). */
export const STORY_KINDS = ["questions", "recall", "order", "kindness"] as const;

/** Every kind the server will mark. */
export const ALL_EXERCISE_KINDS = [...EXERCISE_KINDS, ...STORY_KINDS] as ExerciseKind[];

/**
 * What the child sent back for one round: the option they picked, the words
 * they put in order, or whether they kept the word. The server turns this
 * into a verdict - it holds the exercise, the browser only holds a copy.
 */
export type RoundReply = number | string[] | boolean | string;

/** One round, as the tutor reads it back. */
export type RoundAnswer = {
  /** What was asked, short enough to scan in a list. */
  asked: string;
  /** What the child answered. */
  answered: string;
  right: boolean;
  /**
   * Not marked at all: nothing was said, or nothing could be heard (a
   * microphone or recogniser failure). Never counted as wrong - a skipped
   * question is not proof the child does not know it.
   */
  skipped?: boolean;
  /**
   * "What would you do?" only: whether the child picked the kindest of the
   * kind options. Shown to the tutor, never scored (`right` is always true).
   */
  kindest?: boolean;
};

/** How one game went. Written when the child finishes it. */
export type ExerciseResult = {
  kind: ExerciseKind;
  /**
   * Which game this is: its place in `homework.exercises` (F15-T02). A
   * homework can hold two games of one kind (sums.ts builds two "choose"), so
   * the kind alone cannot say which was played. Absent on results saved
   * before it existed: those always belonged to the first game of their kind
   * (resultForGame, homework.ts). Games cannot change once any result exists.
   */
  index?: number;
  topic: string;
  right: number;
  total: number;
  finishedAt: string;
  /** Every round, so the tutor sees where it went wrong, not just how often. */
  rounds?: RoundAnswer[];
  /** How many times it has been played. 1, or absent, means once. */
  attempts?: number;
  /**
   * The score the first time, which never changes.
   *
   * A replay overwrites `right`, and without this a child who played again
   * from memory would quietly erase the only honest measure of what they knew
   * - which is exactly what the parent's progress is built from.
   */
  firstRight?: number;
  /** How many rounds were marked that first time (see `skipped`). */
  firstTotal?: number;
};

export type Homework = {
  /** Stored picture, uploaded by the tutor. */
  imageFile?: string;
  /** One line for the child on what to practise while answering. */
  focus: string;
  /**
   * When the tutor themselves last changed `focus` through the homework
   * panel (F11-T02 Option B follow-up, 14 Dec 2026). `focus` also starts
   * out pre-filled from the summary's own `homeworkFocus` guess, which is
   * not a tutor edit - absent here means "still the pre-fill", however it
   * compares to the summary's current guess.
   */
  focusEditedAt?: string;
  /** Pictures drawn for this lesson, waiting for the tutor to pick one. */
  candidates?: string[];
  /** The scene they were drawn from, kept so a redraw can vary it. */
  scene?: string;
  /** Games built from this lesson's mistakes, for the tutor to check. */
  exercises?: Exercise[];
  /**
   * Plain words for the tutor about rounds left out of these games when they
   * were built because they could not be marked fairly (exerciseQuality.ts,
   * F11-T03). Absent when nothing was left out; never shown to the child.
   */
  qualityNotes?: string[];
  /** When it went to the child - by itself, once built, or by the tutor. */
  sentAt?: string;
  /**
   * The tutor took it back. From then on it is theirs to send: the server
   * never sends it again by itself.
   */
  takenBackAt?: string;
  answers?: HomeworkAnswers;
  /** One entry per game the child finished. */
  results?: ExerciseResult[];
  /**
   * Pronunciation scores, by "kind.round", from the first try at each line.
   * Scores only: the recording itself is never kept.
   */
  voice?: Record<string, Pronounced>;
  /**
   * The look it was sent in. Changing the learner's profile later changes the
   * next homework, not one already given out.
   */
  style?: SentStyle;
  /**
   * "Read and answer": a text with pictures, read (and listened to) before the
   * games, which then ask about it. Not tied to any one subject.
   */
  read?: ReadAndAnswer;
  /** How many earlier mistakes these games were asked to bring back. */
  redo?: number;
  /** When the tutor asked for this homework's mistakes to come back (redo.ts). */
  carriedAt?: string;
  /**
   * Earlier goes at this homework, oldest first: what the child had done
   * when the tutor handed it back for another go (F11-T04). Kept so a
   * reopen never wipes work that was already handed in. Absent on homework
   * that was never reopened, which is every homework before this field.
   */
  earlier?: EarlierAttempt[];
  /**
   * Something to read or watch away from the screen: a section of a book or a
   * part of a video the tutor chose (D34, F09-T06). An instruction only -
   * never the book's or the video's contents. Done is confirmed on its own,
   * apart from the games.
   */
  reading?: HomeworkReading;
  /**
   * When these games were last built from the lesson's summary (buildGames,
   * autoHomework.ts). Compared against `summary.generatedAt` to tell the
   * tutor their homework now predates a summary they rewrote (debrief.ts's
   * `homeworkBehindSummary`) - the pipeline never rebuilds sent homework by
   * itself (F11-T04: "corrections do not silently rewrite completed work"),
   * so without this the tutor has no way to notice. Absent on homework built
   * before this field existed, and on anything not built by buildGames
   * (a Bible story, a Smart Review, a drawn picture alone).
   */
  builtAt?: string;
};

/**
 * A reading or watching task in a homework (D34). Copied from the plan's step
 * or the resource when the tutor set it, so it reads the same if the
 * resource is later renamed; the resource id keeps where it came from.
 */
export type HomeworkReading = {
  /** The plan step it came from (LessonPlan.sourceSteps), when it did. */
  stepId?: string;
  resourceId: string;
  revision: number;
  title: string;
  kind: "book" | "video" | "file";
  /** details: a book or video held as details only. excerpt: a file the tutor uploaded, with its text. */
  basis: SourceBasis;
  /** "Chapter 2, pages 14-20" or "02:10-05:30": the tutor's words. */
  part: string;
  /** The tutor's own words for the child or parent. */
  note?: string;
  /** A video's link, as the tutor saved it (http or https only). */
  url?: string;
  setAt: string;
  /** When it was confirmed done, and by whom: the child on their page, or the tutor. */
  doneAt?: string;
  doneBy?: "child" | "tutor";
};

/**
 * What the app holds of a source (D32/D33): "details" - a book or video kept
 * as details and the tutor's notes, never its contents; "excerpt" - a file
 * the tutor uploaded with the right to use it, whose text the app can quote.
 */
export type SourceBasis = "details" | "excerpt";

/** One go at a homework, set aside when the tutor reopened it. */
export type EarlierAttempt = {
  /** When the tutor handed it back. */
  reopenedAt: string;
  answers?: HomeworkAnswers;
  results?: ExerciseResult[];
};

export type ReadAndAnswer = {
  pages: ReadPage[];
  /** One line on the last screen: "Today: we say thank you." */
  closing?: string;
  /** Words the learner meets for the first time, for the tutor. */
  newWords?: string[];
  /** What was checked by code before the tutor saw it, for the tutor. */
  checks?: string[];
};

export type ReadPage = {
  heading?: string;
  paragraphs: string[];
  /** Ready-made pictures, served as static files. */
  pictures: { src: string; alt: string }[];
};

/** A theme as it was when a homework went out: enough to draw it again. */
export type SentStyle = Omit<CustomStyle, "madeFrom" | "madeAt"> & {
  id: string;
  plain?: boolean;
  skin?: "minecraft";
};

// ---------------------------------------------------------------------------
// Weekly parent report.
// ---------------------------------------------------------------------------

/**
 * A saved group: a name and the children in it, picked in one tap when a
 * lesson or a plan starts. The group has shared objectives and a history of
 * the lessons taught to it (read from its group lessons, groupContext.ts).
 * Each child's profile, evidence and memory stay on the child and are never
 * kept here (F01 SI-10).
 */
export type StudentGroup = {
  id: string;
  tutorId: string;
  /** "Tuesday, little ones". */
  name: string;
  /** 2 to 6 of this tutor's children, the same limit as a group lesson. */
  studentIds: string[];
  /** What the group works towards together, in the tutor's words. Absent on older groups. */
  objectives?: string;
  /**
   * Who was in the group when, oldest first, so a change of members never
   * rewrites the past. Absent on older groups: their members are read as
   * there from the group's start.
   */
  membership?: { studentId: string; from: string; to?: string }[];
  /** When the group usually meets (lessonTimes.ts). Absent: none set. */
  lessonTimes?: LessonTimes;
  createdAt: string;
  archivedAt?: string;
};

// ---------------------------------------------------------------------------
// The teaching copilot (F07-T02)
// ---------------------------------------------------------------------------

/**
 * One message in a copilot conversation. `tutor` is what the tutor typed,
 * `copilot` what the model answered. Text only: a conversation is a short
 * chat window, never a system of record.
 */
export type CopilotMessage = {
  role: "tutor" | "copilot";
  text: string;
  at: string;
};

/**
 * One copilot conversation: the tutor, exactly one of their own students, and
 * a bounded list of messages. Kept so a tutor can resume a chat - not as a
 * record of what was taught or decided. Both ids are carried so a resumed
 * conversation can never be opened by another tutor or against another child.
 */
export type CopilotConversation = {
  id: string;
  tutorId: string;
  studentId: string;
  /** The first question, shortened, for the list; or the tutor's own name for it. */
  title: string;
  createdAt: string;
  updatedAt: string;
  messages: CopilotMessage[];
  /**
   * Put away by the tutor (UI/UX V2, Copilot): listed apart, and can be
   * brought back. Deleting a chat removes the record instead.
   */
  archivedAt?: string;
  /** Schedule changes the copilot prepared in this chat, and what the tutor decided (FF-001). */
  scheduleProposals?: CopilotScheduleProposal[];
};

/**
 * A change to one student's or group's lessons that the copilot prepared
 * and the tutor must confirm (FF-001). Nothing is saved until they do. `ops`
 * are scheduleOps.ts ScheduleOps, checked again when applied; `base` is the
 * schedule's updatedAt they were prepared against (null: none set), so a
 * schedule changed since is never overwritten by an old preview.
 */
export type CopilotScheduleProposal = {
  id: string;
  target: { kind: "student" | "group"; id: string };
  name: string;
  ops: unknown[];
  /** What will change, line by line, as the tutor read it. */
  lines: string[];
  /** Clashes with the tutor's other lessons, already worded. */
  conflicts: string[];
  base: string | null;
  /** The day the change was prepared on, on the tutor's clock. */
  today: string;
  state: "pending" | "applied" | "discarded";
  createdAt: string;
  decidedAt?: string;
};

// ---------------------------------------------------------------------------
// What the copilot proposes (F07-T03)
// ---------------------------------------------------------------------------

/** One thing the tutor should look at before keeping a proposal. */
export type CopilotProposalNote = {
  severity: "problem" | "check" | "note";
  text: string;
};

/** One slide of a drafted lesson, as the proposal's preview lists it. */
export type CopilotProposalSlide = {
  /** The slide's place in the lesson, 1-based. */
  number: number;
  part: string;
  layout?: string;
  title: string;
  /** The first thing the slide shows: a point, a word, a question. */
  line?: string;
};

/** One slide a proposal changes, with the slide it replaces. */
export type CopilotProposalItem = {
  slideId: string;
  /** Its place in the lesson, 1-based. */
  number: number;
  status: "changed" | "new" | "removed";
  /** "same": nothing changes; "look": only how it looks; "teaching": what it teaches. */
  kind: "same" | "look" | "teaching";
  /** What changes, in the editor's words ("Title", "Quiz"). */
  changed: string[];
  before?: { title: string; line?: string };
  after?: { title: string; line?: string };
  notes: CopilotProposalNote[];
};

/** One field of a lesson card a proposal changes. */
export type CopilotProposalChange = {
  field: "topic" | "goal" | "words";
  from: string;
  to: string;
};

/**
 * What happened to a stored copilot proposal (F07-T05). Only a "pending" one
 * may be applied or discarded; the rest are history and are never deleted.
 * "stale": the plan or the card changed since the preview, so nothing was
 * written. "rejected": kept for a future consequential approval; this slice
 * records "discarded" for a proposal the tutor puts away.
 */
export type CopilotApprovalStatus = "pending" | "applied" | "discarded" | "stale" | "rejected";

/** What applying a stored proposal writes, read from the preview the tutor saw. */
export type CopilotApprovalPayload =
  /** create_lesson: the card the builder wrote, off the board until applied. */
  | { via: "draft"; card: PlanCard }
  /** edit_slides: the editor's own operations, checked again on apply. */
  | { via: "slide-ops"; cardId: string; ops: unknown[] }
  /** edit_card: only the card fields the tutor named. */
  | { via: "card-fields"; cardId: string; fields: { topic?: string; goal?: string; words?: string[] } };

/**
 * What the tutor saw before deciding: the same preview the chat card shows,
 * stored so a decision is bound to what was actually read. It is content for
 * display, not a second copy of the lesson: the payload holds what applying
 * writes, and nothing here is on the plan before that.
 */
export type CopilotApprovalPreview = {
  title: string;
  /** One line: what applying it will do. */
  summary: string;
  fields?: {
    topic: string;
    level?: string;
    minutes: number;
    objectives: string[];
    wishes?: string;
  };
  /** create_lesson: the materials as written. */
  slides?: CopilotProposalSlide[];
  /** edit_slides: the slides it changes, with what changes on each. */
  items?: CopilotProposalItem[];
  /** edit_card: the card's fields, before and after. */
  changes?: CopilotProposalChange[];
  notes: CopilotProposalNote[];
};

/**
 * One stored copilot proposal (F07-T05): what the copilot prepared, for whom,
 * from which version of the plan, and what the tutor decided. This replaces
 * F07-T03's off-board draft: it is the one record of a waiting change, and
 * every apply re-checks the tutor, the plan and the base revision before
 * writing anything. One waiting proposal at a time per plan; a newer one
 * supersedes the waiting one, which is kept as history.
 */
export type CopilotApproval = {
  id: string;
  kind: "create_lesson" | "edit_slides" | "edit_card";
  planId: string;
  /** The child the plan is for, when it is a single child's plan. */
  studentId?: string;
  /** edit_slides / edit_card: the lesson the change is for. */
  cardId?: string;
  /** The signed-in tutor who asked for it. Never the only authorization: the plan is re-checked on apply. */
  requester: string;
  /** The tutor's request in their own words, so a stale preview can be asked for again. */
  request: string;
  preview: CopilotApprovalPreview;
  /**
   * The plan and target card as the preview was read from (approvalRevision
   * in approval.ts). A later plan or card makes this approval stale.
   */
  baseRevision: string;
  status: CopilotApprovalStatus;
  /** One per proposal: a repeated apply carrying this key is a replay, never a second write. */
  idempotencyKey: string;
  createdAt: string;
  decidedAt?: string;
  /** The card an applied proposal wrote, so a replay returns the same result. */
  appliedCardId?: string;
  /** What applying writes. Off the board until the approval is applied. */
  payload: CopilotApprovalPayload;
};

/**
 * What the copilot proposes, as the tutor's card in the chat shows it. It is a
 * view of a stored CopilotApproval: applying it re-checks ownership, the
 * action and the base revision, then goes through an existing save, never a
 * new write path.
 */
export type CopilotProposal = {
  id: string;
  kind: "create_lesson" | "edit_slides" | "edit_card";
  planId: string;
  cardId?: string;
  title: string;
  /** One line: what keeping it will do. */
  summary: string;
  fields?: {
    topic: string;
    level?: string;
    minutes: number;
    objectives: string[];
    wishes?: string;
  };
  /** create_lesson: the materials as written. */
  slides?: CopilotProposalSlide[];
  /** edit_slides: the slides it changes, with what changes on each. */
  items?: CopilotProposalItem[];
  /** edit_card: the card's fields, before and after. */
  changes?: CopilotProposalChange[];
  notes: CopilotProposalNote[];
  /** Where the stored proposal stands. Only "pending" can be applied. */
  state: CopilotApprovalStatus;
  /** The request that made it, for a re-preview after a stale refusal. */
  request?: string;
  /** Sent back on apply so a retry is recognised, never a second write. */
  idempotencyKey?: string;
  /** How applying it goes through an existing save (shown for the tests and the audit). */
  apply:
    | { via: "draft"; draftId: string }
    | { via: "slide-ops"; cardId: string; ops: unknown[] }
    | { via: "card-fields"; cardId: string; fields: { topic?: string; goal?: string; words?: string[] } };
};

// ---------------------------------------------------------------------------
// Lesson plans and their materials
// ---------------------------------------------------------------------------

/**
 * What a slide does, as a label on screen. A lesson built from a blueprint
 * uses them in whatever order its activities need; older lessons had all
 * five, in this order.
 */
export const SLIDE_PARTS = ["warmup", "words", "activity", "speaking", "wrapup"] as const;
export type SlidePart = (typeof SLIDE_PARTS)[number];

export type Slide = {
  id: string;
  part: SlidePart;
  /** Big, on screen. */
  title: string;
  /** A short line or a word, on screen. */
  text?: string;
  /** A word or phrase the Listen button reads aloud. */
  say?: string;
  /** Shown when there is no picture: the lesson never waits for one. */
  emoji?: string;
  /** What a picture would show, for the image model. No brands or characters. */
  picture?: string;
  /** The drawn or downloaded picture, a file in data/plan-images. */
  image?: string;
  /** Set only when `image` is a Pixabay photo (teens/adults, F04-T04 stage 1): who to credit and where it's from. */
  imageCredit?: { name: string; sourceUrl: string };
  /** A ready-made picture from public/ (the Bible stories: never drawn by a model). */
  art?: string;
  /** For the tutor only: never on the child's screen. */
  notes?: string;
  /**
   * A group of mixed levels: the same slide one step up, for the stronger
   * children. The slide itself stays where the whole group can work (the
   * group's typical level since F03-T04; the weakest child's before); the
   * tutor reveals this on top of it.
   */
  harder?: SlideStep;
  /** The blueprint activity this slide is for (BlueprintActivity.id). Absent on older lessons. */
  activityId?: string;
  /** Changed by the tutor by hand: a rebuild keeps it as it is. */
  editedAt?: string;

  // --- F04 components. All optional: a slide without `layout` is the one
  // shape every slide had before (title, line, picture or emoji, Listen), and
  // renders exactly as it always did.
  /** Which educational component the slide is (F04 PG-01/PG-02). Absent: "focus". */
  layout?: SlideLayout;
  /** concept: rules or examples, one per line. recap: what was learnt. discussion: prompts. */
  points?: string[];
  /** vocab: the words on the slide, each with an optional meaning and emoji. */
  terms?: SlideTerm[];
  /** reading: the passage the class reads together. */
  passage?: string;
  /** dialogue: the lines of a short exchange, in order. */
  lines?: { who: string; line: string }[];
  /** compare: a small table (two or three columns, a few rows). */
  table?: { head: string[]; rows: string[][] };
  /** check: an interactive activity played live (F05). */
  check?: LiveCheck;
  /**
   * For the tutor only, like `notes` (F04 PG-05): expected answers and model
   * responses. Never drawn on the child's screen, never in a student export.
   */
  answers?: string[];
  /**
   * Which composition of its layout the slide is drawn in (F04 v1.1, stage
   * 0): one of SLIDE_VARIANTS[layout]. Set only when the tutor chose one;
   * otherwise the deck picks it (deckCompose.ts), so older lessons get the
   * new compositions too and no model is asked.
   */
  variant?: string;
  /** A drawn icon from the bundled set (icons.ts ICON_NAMES), shown instead of the emoji for teens and adults. */
  icon?: string;
};

/**
 * The compositions each layout can be drawn in (F04 v1.1 stage 0). The first
 * is the one the layout always had. Deterministic: the deck chooses by how
 * much the slide holds and so that neighbours differ (deckCompose.ts).
 */
export const SLIDE_VARIANTS: Record<SlideLayout, readonly string[]> = {
  focus: ["hero", "split", "statement"],
  concept: ["list", "steps", "cards", "rule"],
  vocab: ["grid", "rows", "spotlight"],
  reading: ["cols", "page"],
  dialogue: ["chat", "script"],
  compare: ["table", "versus"],
  discussion: ["list", "cards", "lead"],
  check: ["live"],
  recap: ["list", "checklist", "cards"],
};

/**
 * One lesson's art direction (F04 v1.1 stage 0): decided once for the whole
 * deck, so the slides read as one designed piece rather than nine separate
 * ones. Worked out by code from the look and the lesson (deckCompose.ts
 * artFor); never asked of a model, never anything about a learner.
 */
export type DeckArt = {
  /** A named palette of the look (deckTheme.ts). */
  palette: string;
  /** Corners and shapes. */
  shape: "soft" | "round" | "sharp";
  /** The decoration the deck repeats: a band, a bar, dots, a corner shape, or none. */
  accent: "band" | "bar" | "dots" | "corner" | "none";
  /** Heading and body font stacks (system fonts only: nothing is fetched). */
  type: "sans" | "rounded" | "serif-head" | "condensed-head";
};

export type SlideStep = { title?: string; text?: string; say?: string };

/**
 * The educational components a slide can be (F04 PG-02). Closed on purpose:
 * the renderer draws each one, and the model may only pick from these.
 * - focus: one big idea - title, line, picture, Listen (every older slide);
 * - concept: an explanation with rules or examples (`points`);
 * - vocab: several words at once, each with meaning/emoji (`terms`);
 * - reading: a short passage (`passage`), questions in `points`;
 * - dialogue: a short exchange to read or act out (`lines`);
 * - compare: a small table (`table`);
 * - discussion: prompts to talk about (`points`), for teens and adults;
 * - check: an interactive activity played live (`check`);
 * - recap: what the lesson covered (`points`).
 */
export const SLIDE_LAYOUTS = [
  "focus",
  "concept",
  "vocab",
  "reading",
  "dialogue",
  "compare",
  "discussion",
  "check",
  "recap",
] as const;
export type SlideLayout = (typeof SLIDE_LAYOUTS)[number];

export type SlideTerm = { word: string; meaning?: string; emoji?: string; say?: string };

/**
 * The look a deck is drawn in, by who it is for (F04 PG-03). Directions, not
 * fixed templates: young - big pictures, little text; primary - stories and
 * challenges; teen - editorial, never childish; adult - mature and plain.
 */
export const DECK_THEMES = ["young", "primary", "teen", "adult"] as const;
export type DeckTheme = (typeof DECK_THEMES)[number];

/** The exercise kinds a slide can play live. The rest need a microphone or a story first. */
export const LIVE_KINDS = ["choose", "words", "build", "catch", "questions", "order"] as const;
export type LiveKind = (typeof LIVE_KINDS)[number];

/**
 * One interactive activity on a slide (F04 safeguard A, F05 LI-01). The
 * exercise is the same definition homework and Smart Review play, marked by
 * the same code (marking.ts), so there is one meaning of a right answer.
 * Only the delivery differs.
 */
export type LiveCheck = {
  /** Stable across edits and rebuilds: results refer to it. */
  id: string;
  /** One up whenever the exercise changes, so a result names the version answered (F06 PE-08). */
  version: number;
  /** One of LIVE_KINDS. */
  exercise: Exercise;
  /**
   * practice: hints, retries and showing the answer are expected.
   * check: an independent answer first, feedback when the tutor says (F05 safeguard A).
   */
  mode: "practice" | "check";
  /** The blueprint objectives it checks (BlueprintObjective.id). */
  objectiveIds?: string[];
};

/**
 * One answer given in a live lesson (F05 LI-06, LI-09). What happened, kept
 * as it was; what it means is worked out when read, like SkillEvidence.
 */
export type LiveResult = {
  /** Unique, made by the browser: the same answer sent twice is kept once. */
  id: string;
  at: string;
  checkId: string;
  checkVersion: number;
  round: number;
  reply: RoundReply;
  /** Marked on the server (marking.ts), never trusted from the page. */
  right: boolean;
  skipped?: boolean;
  /** The child who answered. Absent: the class, or nobody said - never pinned on anyone. */
  studentId?: string;
  /** A hint was given or the answer shown before this answer. */
  assistance: Assistance;
  /** 1 for the first answer to this round by this learner (or the class), then 2, 3... */
  attempt: number;
  /** Struck out by the tutor (wrong child, a slip of the finger): kept, never counted. */
  voidedAt?: string;
  // --- Added by F05-T02/T04 (additive).
  /** Who struck it out ("tutor:<id>") and why, in the tutor's words or the app's. */
  voidedBy?: string;
  voidReason?: string;
  /**
   * The tutor said what was seen instead of an answer (F05 LI-06, safeguard D):
   * nobody answered, or the answer could not be judged. Never wrong: such a
   * result is `skipped`, `right` false, `attempt` 0, and is never counted.
   */
  unmarked?: LiveUnmarked;
  /**
   * Which run of the check this was: 1 the first time it was played, 2 after
   * the tutor's Reset, and so on (safeguard B: a replay is not a first go).
   * Absent: 1.
   */
  play?: number;
  /**
   * A tutor's correction (live.ts reattribute): this copy replaces the result
   * with this id, which is kept, struck out, beside it. `at` stays the time
   * the answer was given; `correctedAt` is when it was corrected.
   */
  correctionOf?: string;
  correctedAt?: string;
};

/** What the tutor saw instead of a markable answer. */
export const LIVE_UNMARKED = ["not_observed", "unable_to_assess"] as const;
export type LiveUnmarked = (typeof LIVE_UNMARKED)[number];

export const SHEET_KINDS = ["wordcards", "worksheet", "coloring", "match", "wordsearch", "order", "reading"] as const;
export type SheetKind = (typeof SHEET_KINDS)[number];
/** What a card prints when the tutor has not chosen: the three it always had. */
export const DEFAULT_SHEETS: SheetKind[] = ["wordcards", "worksheet", "coloring"];
/**
 * What a lesson for young children (the "young" look, under 8) prints when
 * the tutor has not chosen: the match page in place of nothing, since a
 * child who cannot write yet can still draw a line (CheerPlay, 8 Dec).
 */
export const YOUNG_SHEETS: SheetKind[] = ["wordcards", "worksheet", "coloring", "match"];
/**
 * What a Bible story prints: made by code from the story card as written,
 * never by the model - the same rule as its slides.
 */
export const STORY_SHEETS: SheetKind[] = ["order", "reading"];

/** One printable A4 page. */
export type Sheet = {
  id: string;
  kind: SheetKind;
  title: string;
  /**
   * Word cards: the words. Worksheet: the lines, with ___ for a gap.
   * Word search: the words hidden in the grid. Reading: the questions.
   */
  items: string[];
  /** Worksheet and reading: the answers, for the tutor's copy. */
  answers?: string[];
  /** Colouring page: what the outline drawing shows. */
  picture?: string;
  image?: string;
  /** Match: each word with the emoji that shows it. */
  pairs?: { word: string; emoji: string }[];
  /** Word search: the rows of letters. */
  grid?: string[];
  /** Reading: the short text to read. */
  text?: string;
  /** Reading, for a story: the answers to circle under each question. */
  choices?: string[][];
};

/** A search to run, not a checked video: the tutor watches it first. */
export type VideoIdea = { platform: "YouTube" | "Bilibili"; query: string; what: string };

export type PlanCardStatus = "planned" | "done" | "moved";

// ---------------------------------------------------------------------------
// The lesson blueprint (F03 LD-02): what a lesson sets out to teach and how
// ---------------------------------------------------------------------------

/** Ways of teaching an activity can take (F03 LD-03). None is required. */
export const ACTIVITY_TYPES = [
  "explanation",
  "guided_discovery",
  "demonstration",
  "conversation",
  "storytelling",
  "role_play",
  "game",
  "problem_solving",
  "discussion",
  "independent_practice",
  "review",
] as const;
export type ActivityType = (typeof ACTIVITY_TYPES)[number];

/** What an activity asks of the learner: pick it out, produce it, or use it on their own. */
export type PracticeLevel = Exclude<AssessmentType, "observation">;

export type BlueprintObjective = {
  /** Stable across rebuilds: the plan check and later lessons refer to it. */
  id: string;
  /** What the learners will be able to do: "Ask and answer about last weekend with went, saw, ate". */
  text: string;
  /** The skill it builds, by name: "Past simple". */
  skill?: string;
  /** The taxonomy concept (taxonomy.ts) when the skill is one on the list; never guessed. */
  concept?: string;
  domain?: Domain;
  /** Going back over something from the practice record, not new learning. */
  review?: boolean;
};

export type BlueprintActivity = {
  /** Stable across rebuilds, like an objective's. */
  id: string;
  type: ActivityType;
  title: string;
  /** A planned estimate, explanation, answers and feedback included. Guidance, not a promise. */
  minutes: number;
  /** The objectives it serves, by id: at least one. */
  objectives: string[];
  /** For the tutor: what to do and say. */
  instructions: string;
  /** What it needs: "slides", "word cards", "a ball". */
  materials: string[];
  /** Support for whoever needs it, a step up for whoever is ready. */
  differentiation?: string;
  /** How the tutor sees it was understood. */
  check?: string;
  practice?: PracticeLevel;
  /** An extension: only if there is time. Not counted in the lesson's minutes. */
  optional?: boolean;
  /** How to shorten or skip it if time runs short. */
  ifShort?: string;
  /**
   * A group's per-learner support inside this activity (F03 LD-06), by the
   * lesson's anonymous learner letter (LessonBlueprint.learners). The core
   * of the activity stays shared. Absent for one learner and on older plans.
   */
  support?: LearnerSupport[];
};

/**
 * What one learner gets inside a shared activity: help to take part, the
 * task made easier or harder, a step further, or a point of their own.
 */
export const SUPPORT_KINDS = ["scaffolding", "difficulty", "extension", "focus"] as const;
export type SupportKind = (typeof SUPPORT_KINDS)[number];

export type LearnerSupport = {
  /** The anonymous letter, "A": never a name. */
  learner: string;
  kind: SupportKind;
  text: string;
  /** How the tutor sees this learner got it, when it differs from the shared check. */
  check?: string;
};

/**
 * Where a learner's given level sits against the level the group's shared
 * core is pitched at. "unknown" when no level was given: never guessed.
 */
export type LevelPlace = "below" | "at" | "above" | "unknown";

/**
 * A group lesson's learner letter and who it stands for. The letter is all a
 * model ever sees; the student id stays in the app, so whatever is assessed
 * later can be tied back to the right child.
 */
export type BlueprintLearner = {
  ref: string;
  studentId: string;
  level?: EnglishLevel;
  place: LevelPlace;
};

/**
 * One lesson's design, made before its slides and kept on the card. It is
 * what was planned, never evidence that anything was taught or learnt: that
 * comes only from the lesson itself (the plan check, the tutor's notes).
 */
export type LessonBlueprint = {
  /** 1 for the first, one up on every rebuild. */
  version: number;
  /** The lesson length it was planned for. */
  minutes: number;
  /** One line: why this way of teaching suits these learners. */
  approach: string;
  objectives: BlueprintObjective[];
  /** Skills the lesson works on, by name. */
  skills: string[];
  /** What the learners should know already. */
  prerequisites: string[];
  /** In teaching order; extensions (optional) included where they would go. */
  activities: BlueprintActivity[];
  /** What the app's checks changed or could not fix, in plain words, for the tutor. */
  issues?: string[];
  madeAt: string;
  /** The tutor's wish this version was made with. */
  wish?: string;
  /**
   * The tutor approved this outline (F03-T05): materials are written from it
   * as it is, and it is never replaced without the tutor asking.
   */
  approvedAt?: string;
  /** The tutor changed the outline by hand. */
  editedAt?: string;
  /** A group's learner letters (LD-06). Absent for one learner and on older plans. */
  learners?: BlueprintLearner[];
  /**
   * The level the shared core is pitched at on screen, and how it was
   * chosen: the group's typical level, the only one given, or none given.
   */
  pitch?: { level?: EnglishLevel; basis: "typical" | "single" | "unknown" };
};

/**
 * What the tutor set for one lesson only (F03-T05, the customized way in).
 * It is this task's instruction: above the tutor's defaults and the
 * learner's preferences, below every mandatory line. Never written back to
 * the learner or the tutor.
 */
export type LessonBrief = {
  /** What the learners should be able to do by the end, one per line. */
  objectives?: string[];
  /** This lesson's length when it differs from the plan's. */
  minutes?: number;
  /** Kinds of activity the tutor wants: "a role-play, something with movement". */
  activities?: string;
  /** Anything else for this lesson. */
  instructions?: string;
};

/** One finding of the lesson checks (lessonCheck.ts). */
export type LessonCheckItem = {
  code: string;
  /** problem: wrong as it stands; check: a simple test says look; note: worth knowing. */
  severity: "problem" | "check" | "note";
  text: string;
};

/** One slide as the deck's own page script fitted it in a real browser (deck.ts `quality()`). */
export type SlideMeasure = {
  id: string;
  /** How far the text was turned down to fit: 1 is not at all; the deck stops at 0.56. */
  fit: number;
  /** Still too long at the smallest size: the slide scrolls. */
  scrolls: boolean;
};

/** Every slide of one version of a lesson, as measured (F04-T06 v1.1). */
export type RenderedSlides = {
  /** deckVersion() of the slides that were measured. */
  version: string;
  at: string;
  slides: SlideMeasure[];
};

/** What the app did about slides that did not fit (F04-T06 v1.1). */
export type FittedSlides = {
  at: string;
  /** Slides asked to be shorter, once each: never asked again. */
  tried: string[];
  /** The ones that came back shorter and replaced the slide. */
  shortened: string[];
  /** What the shortening cost, from the usage log's own figures. */
  costUsd?: number;
};

/** The optional model read of a lesson's language and level (F03-T05). */
export type LanguageReview = {
  at: string;
  /** What was read: the outline version and the materials as built then. */
  blueprintVersion?: number;
  builtAt?: string;
  /** teachingVersion() of the slides and sheets read (F06-T05); absent on older checks. */
  read?: string;
  ok: boolean;
  items: { where: string; problem: string; fix: string }[];
};

export type LessonMaterials = {
  slides: Slide[];
  sheets: Sheet[];
  videos: VideoIdea[];
  builtAt: string;
  /** The tutor's last wish the materials were rebuilt with. */
  wish?: string;
  /** The blueprint version they were written from; absent without one. */
  blueprintVersion?: number;
  /**
   * Slides held aside, newest first (F06-T03): ones the tutor took out, and
   * ones the AI proposed. A slide that comes back by id - Undo, or accepting
   * the proposal - gets its picture, plan activity and quiz from here, never
   * from the browser. Never shown or sent to a model; dropped on a rebuild.
   */
  held?: HeldSlide[];
};

/** A slide held aside (LessonMaterials.held), and why. */
export type HeldSlide = { why: "removed" | "proposed"; at: string; slide: Slide };

/**
 * What one build of a card took (F04 safeguard F): model calls, tokens, cost,
 * time and retries, read from the usage log's own figures (usage.ts) as the
 * build ran. A record to set a baseline from, not a target.
 */
export type BuildStats = {
  at: string;
  /** The whole lesson, or the outline only. */
  scope: "lesson" | "outline";
  /**
   * complete: every slide as written; partial: the lesson is there but some
   * slides came back unusable and are plain ones now; failed: nothing changed.
   */
  outcome: "complete" | "partial" | "failed";
  /** Wall-clock time of the whole job, pictures included when drawn. */
  ms: number;
  /** Each step's time, in order: "plan", "slides", "repair", "pictures". */
  steps: { step: string; ms: number }[];
  /** Paid calls of any kind (text, pictures), every attempt counted. */
  calls: number;
  /** Attempts thrown away and asked again, or handed to the fallback model. */
  retries: number;
  inputTokens: number;
  outputTokens: number;
  costUsd: number;
  slides?: number;
  /** Slides written again on their own because they came back unusable. */
  repaired?: number;
  /** Slides kept as plain one-idea slides because a repair did not work either. */
  fellBack?: number;
  /** A failed build: what kind of failure (llm.ts failureKind), never the payload. */
  failure?: "timeout" | "unreachable" | "busy" | "truncated" | "invalid" | "other";
};

/**
 * The eight Character Development categories (F09-T06, D28/D31). Secular by
 * default; English is assessed independently of the reflection, which is
 * never scored or used to infer a learner's beliefs or character.
 */
export const CHARACTER_CATEGORIES = [
  "empathy",
  "honesty",
  "responsibility",
  "resilience",
  "emotional_awareness",
  "communication",
  "gratitude",
  "decision_making",
] as const;
export type CharacterCategory = (typeof CHARACTER_CATEGORIES)[number];

export type PlanCard = {
  id: string;
  topic: string;
  /** 3 to 6 words to learn. */
  words: string[];
  /** "Talk about animals, use can". */
  goal: string;
  /** How it follows on from the lessons before. */
  link?: string;
  source: "ai" | "tutor";
  status: PlanCardStatus;
  /** Not used yet: kept so a calendar can come later without moving data. */
  plannedDate?: string;
  /** The lesson taught from this card. */
  lessonId?: string;
  /** What the lesson actually covered, from its summary. */
  covered?: string[];
  /** Points carried over from an earlier card that were not reached. */
  carried?: string[];
  /**
   * Review the last build worked in from the children's practice (planMemory.ts),
   * one line each: "Warm-up: past tense - went, saw (came back in homework)".
   * Kept apart from goal and words, which are only the new learning.
   */
  review?: string[];
  /** Review lines the tutor took out: a rebuild is told not to put them back. */
  reviewSkipped?: string[];
  /** The tutor wants no review in this lesson: a rebuild leaves it out. */
  reviewOff?: boolean;
  /**
   * The lesson's design, made first on every build; the materials are written
   * from it. Absent on cards built before it existed, which work as before.
   */
  blueprint?: LessonBlueprint;
  /** Earlier versions, oldest first: a rebuild keeps the one it replaces. */
  blueprintHistory?: LessonBlueprint[];
  /** What the tutor set for this lesson only (the customized way in). */
  brief?: LessonBrief;
  materials?: LessonMaterials;
  /** Materials being made in the background. */
  building?: { since: string; step: string };
  buildError?: string;
  /**
   * What the last build could not do as asked, in plain words: slides that
   * had to be written again or kept plain. Cards built before 3 Dec 2026 may
   * still say their plan step failed and the slides were written the older
   * way; that fallback no longer exists (F04-T06): the build stops instead.
   */
  buildNote?: string;
  /** What the last build took: calls, tokens, cost, time, retries (F04). */
  buildStats?: BuildStats;
  /** The last optional model read of the language and level. */
  languageReview?: LanguageReview;
  /**
   * How the slides really drew when the tutor's editor last measured them
   * (F04-T06 v1.1, deckQuality.ts), for the version of the slides they were
   * then. Ids and numbers only. Not an edit: the offline file stays fresh.
   */
  rendered?: RenderedSlides;
  /** Slides the app shortened because they did not fit (deckQuality.ts); a full build starts afresh. */
  fitted?: FittedSlides;
  /** When the offline pack was last downloaded; stale once updatedAt passes it. */
  packAt?: string;
  /** The sheets the tutor ticked to print; DEFAULT_SHEETS until they choose. */
  sheetKinds?: SheetKind[];
  /** Who the materials were written for, without naming anyone: for the library. */
  audience?: { ages: number[]; level?: string };
  /** The tutor's own note on how it went. */
  mark?: "worked" | "not";
  /**
   * Library visibility. Everything is "private" for now; the field is here so
   * a shared library can open later without moving data.
   */
  visibility?: "private" | "shared";
  /** Copied from another card in the library. */
  copiedFrom?: string;
  /**
   * A Bible story for a live lesson (the Christianity track). Kept apart from
   * the ordinary plan: the model never adds one, and it shows only while the
   * programme is open to the tutor and switched on for every child.
   */
  story?: { storyId: string };
  /**
   * A Character Development lesson (F09-T06): an original reviewed card, or
   * one built from an attached book/video resource. Secular by default - see
   * character.ts. Kept apart from the ordinary plan the same way a Bible
   * story is: the tutor picks it, the model never adds one on its own.
   */
  character?: { cardId: string; category: CharacterCategory };
  /** The tutor chose the look; absent: picked from who the lesson is for (F04 PG-03). */
  theme?: DeckTheme;
  /** Answers given on this card's check slides in live lessons (F05). */
  live?: LiveResult[];
  /**
   * The highest version each check has had (checkVersions.ts, F06-T05), so a
   * quiz put back by Undo or a restore and then changed never takes a number
   * answers were already given to. Absent on older cards.
   */
  checkHigh?: Record<string, number>;
  /** Teaching resources the tutor attached (F09): every build of this card is given their excerpts. */
  resources?: CardResource[];
  /** Where the last build's excerpts came from, by reference (F09 TR-05). Never the text itself. */
  sources?: SourceRef[];
  /** What the last build could not take from a must-use source, said to the tutor (D32/D04). */
  sourceGaps?: SourceGap[];
  updatedAt: string;
  /**
   * Which structured objective(s) (F08-T02) this lesson addresses. Absent on
   * every card today - no generation writes it yet - and stays optional
   * permanently: Bible-story and Character Development cards are deliberately
   * kept apart from the objective model, the same way they're kept apart from
   * the ordinary plan.
   */
  objectiveIds?: string[];
};

/**
 * A plan's lifecycle (F08-T02). Absent on every plan today - legacy plans
 * read as before: open unless `archivedAt` is set (`isOpenPlan` in
 * plans.ts). Deliberately has no `"archived"` value: `archivedAt` stays the
 * single source of truth for that, exactly as it is today.
 */
export type PlanLifecycle = "draft" | "active" | "paused" | "completed" | "superseded";

/**
 * A goal, milestone or objective is revised, never edited in place: a
 * change creates a new row with a new id, pointing back at the one it
 * replaces (`supersedes`). The replaced row gets `retiredAt` and is never
 * deleted - the same pattern `PlanCard.blueprintHistory` already uses.
 * Nothing here stores progress: achieved/demonstrated/retained is always
 * derived from F02 evidence when read (F08-T02+), never cached here.
 */
type PlanEntity = {
  id: string;
  text: string;
  mandatory: boolean;
  /** No inheritance by convention: each entity states its own. */
  createdAt: string;
  /** Set when a newer row (naming this one in its own `supersedes`) replaces it. Never deleted. */
  retiredAt?: string;
  /** The row this one replaces, if it's a revision. */
  supersedes?: string;
};

// Named PlanGoal/PlanMilestone/PlanObjective, not LearningGoal/Learning*
// (checked against types.ts first, per section 4.5): LearningGoal already
// exists (StudentProfile.goal's enum - a different concept, why the family
// wants tutoring) - a collision the original Notion draft's drafted names
// would have caused on merge.
export type PlanGoal = PlanEntity;

export type PlanMilestone = PlanEntity & {
  goalId: string;
  /** Other milestones (same plan, same level) that must come first. Checked for loops when saved - plans.ts's prerequisiteProblems(). */
  prerequisiteIds?: string[];
  /** The tutor's own step (1-based, PlanBrief.steps) this milestone carries out, in a tutor-directed plan. */
  step?: number;
  /**
   * In a source-led plan: the plan's source step (LessonPlan.sourceSteps.id)
   * this milestone carries out, in the tutor's order. The stable reference -
   * `step` is only its place in that order.
   */
  sourceStepId?: string;
};

/** Roughly how many lessons an objective takes: small about one, medium two, large three (planEngine.ts). */
export type PlanEffort = "small" | "medium" | "large";

export type PlanObjective = PlanEntity & {
  milestoneId: string;
  successCriteria?: string;
  estimatedEffort?: PlanEffort;
  /** Other objectives (same plan, same level) that must come first. Checked for loops when saved - plans.ts's prerequisiteProblems(). */
  prerequisiteIds?: string[];
};

/**
 * How a plan's structure is asked for (F08-T02). "auto": from the
 * learners' profiles and practice. "tutor": from the tutor's own steps,
 * kept in their order and mandatory. "source": from the ordered book and
 * video steps already on the plan (F09-T06), kept in that order and
 * mandatory. One engine for all three (planEngine.ts).
 */
export type PlanPath = "auto" | "tutor" | "source";

/**
 * A source step a source-led plan is drafted from (F08-T02): the plan's own
 * step id (LessonPlan.sourceSteps) and the tutor's words for it. Never the
 * book's or the video's contents - the id keeps the reference stable if the
 * tutor reorders the steps later.
 */
export type PlanSourceStep = {
  id: string;
  /** "The Kind Fox, Chapter 2" - the tutor's own words. */
  label: string;
};

export type PlanBrief = {
  path: PlanPath;
  /** What the learner works towards, in the tutor's words. */
  goal?: string;
  /** A tutor-directed plan's steps, in order. */
  steps?: string[];
  /**
   * A source-led plan's steps, in order (set by the draft route from the
   * plan's own sourceSteps; never sent by the client). The approved plan keeps
   * them in its brief, so every milestone's sourceStepId still has a name.
   */
  sourceSteps?: PlanSourceStep[];
  /** Planned lessons a week: what the time available is worked out from. F13 still books them. */
  lessonsPerWeek: number;
  /** An end date ("2027-03-01"). Absent: ongoing. */
  until?: string;
  /** Weeks without lessons before `until` (holidays). */
  weeksOff?: number;
};

/**
 * A drafted structure waiting for the tutor (F08-T02): nothing on the plan
 * changes until it is approved, and approving it twice changes nothing more.
 */
export type PlanProposal = {
  id: string;
  brief: PlanBrief;
  createdAt: string;
  goals: PlanGoal[];
  milestones: PlanMilestone[];
  objectives: PlanObjective[];
  /** For the tutor: what does not fit, and what was not known. Never blocking. */
  warnings: string[];
  /** Lessons the objectives need, and (with an end date) the lessons that fit. */
  estimate: { lessons: number; fit?: number };
};

/**
 * A change to a live plan suggested from what the lessons' checks recorded,
 * waiting for the tutor (F08-T04). This slice proposes one kind only: skip
 * an objective the evidence says is met, so planning moves on to what is
 * not. Moving, removing or replacing an objective or milestone is
 * consequential, so it is never applied without the tutor's decision; the
 * proposal rides on the plan's own record rather than a store of its own.
 */
export type PlanAdaptation = {
  id: string;
  kind: "skip_objective";
  /** The live objective it would retire: kept as history, never deleted. */
  objectiveId: string;
  milestoneId: string;
  /** The lessons whose plan checks it was read from, so the evidence is traceable. */
  evidenceRefs: string[];
  /** Why, in plain words, with the counts it was read from. */
  reason: string;
  /**
   * The plan's structure when it was read (planRevision in
   * planAdaptation.ts). A plan that moved on since makes it stale: a stale
   * suggestion is refused, never guessed at.
   */
  baseRevision: string;
  /** What it asks for before it can happen. Consequential changes need the tutor. */
  authorisation: "tutor_approval";
  createdAt: string;
  status: "proposed" | "approved" | "rejected" | "stale";
  decidedAt?: string;
};

/**
 * A learner's (or a saved group's) lessons, in order: a board of cards. One
 * open plan per student/group (`isOpenPlan` in plans.ts) - paused counts as
 * open, completed and superseded don't. A card named by the tutor and a
 * month suggested by the model end up on the same board.
 */
export type LessonPlan = {
  id: string;
  tutorId: string;
  studentId?: string;
  groupId?: string;
  /**
   * Absent = legacy plan, open iff !archivedAt (isOpenPlan in plans.ts).
   * F08-T02's structured-plan fields - inline, not a separate store
   * collection: one plan is one file under one lock, so a card's
   * objectiveIds and the objectives they point at always change together.
   */
  lifecycle?: PlanLifecycle;
  /** Every pause, resume and completion, by whom and when: never rewritten. */
  lifecycleLog?: { from: PlanLifecycle; to: PlanLifecycle; at: string; by: string }[];
  /** How far ahead lessons are suggested, as the tutor last chose (planHorizon.ts). */
  horizon?: PlanHorizon;
  goals?: PlanGoal[];
  milestones?: PlanMilestone[];
  objectives?: PlanObjective[];
  /** The plan that replaced this one, when lifecycle is "superseded". */
  supersededBy?: string;
  /** What the approved structure was asked for with. */
  brief?: PlanBrief;
  /** A drafted structure waiting for the tutor to approve or discard. */
  proposal?: PlanProposal;
  /**
   * The copilot proposals prepared for this plan and what the tutor decided
   * about each (F07-T05). One "pending" at a time; a newer proposal
   * supersedes the waiting one, and none is deleted. Nothing in here is on
   * the plan's board until an apply succeeds.
   */
  copilotApprovals?: CopilotApproval[];
  /** The last proposal approved: approving it again is a no-op, not a second copy. */
  appliedProposalId?: string;
  /**
   * Suggested changes to the approved structure, from what the lessons
   * recorded, and what the tutor decided about each (F08-T04). The one with
   * status "proposed" is waiting; the rest are history, never deleted.
   */
  adaptations?: PlanAdaptation[];
  /** A structure being drafted in the background; `id` is the proposal it will be. */
  drafting?: { since: string; id: string };
  draftError?: string;
  /**
   * What the parents wanted, typed on plans made before each child's profile
   * kept it (StudentProfile.parentWish). Never written any more, only
   * cleared; read while no child on the plan has one on their profile
   * (legacyPlanWishes in profile.ts).
   */
  parentWishes?: string;
  durationMinutes: 30 | 45 | 60;
  cards: PlanCard[];
  /** A month of cards being suggested in the background. */
  suggesting?: { since: string };
  suggestError?: string;
  /**
   * The plan's way through books and videos (D33, F09-T06): sections and
   * segments in the order the tutor set. Absent on every plan before it.
   */
  sourceSteps?: SourceStep[];
  createdAt: string;
  archivedAt?: string;
};

/**
 * One step of a plan through a book or a video: which section or segment,
 * in the tutor's words, and how far the lessons got with it. The id never
 * changes, whatever the order becomes, so a homework or a lesson can point
 * at it. Never the book's or the video's contents.
 */
export type SourceStep = {
  id: string;
  resourceId: string;
  /** "Chapter 2, pages 14-20" or "02:10-05:30". */
  part: string;
  /** The tutor's own note. */
  note?: string;
  /** The lesson card it is planned for. */
  cardId?: string;
  /** Absent: not yet. partial: started, not finished. covered: done. */
  coverage?: "partial" | "covered";
  createdAt: string;
};

/** One thing a plan card asked for, with its blueprint id when it has one (coverage.ts). */
export type PlanPoint = {
  text: string;
  ref?: string;
  kind: "goal" | "objective" | "activity" | "word" | "carried" | "story";
};

/**
 * One state of a card's slides a lesson was taught from (F10-T02). `hash`
 * names the kept version (slideRevisions.ts materialsHash), `teaching` what
 * the learners were taught by it (teachingContent.ts): two versions with the
 * same `teaching` differ only in their look.
 */
export type TaughtVersion = { at: string; hash: string; teaching: string; slides: number };

/**
 * One slide shown during a lesson (F10-T02). "class": on the class's screen
 * (the child's window, or full screen); "tutor": only on the tutor's own
 * page, which a tutor may share on a call. Slide ids only, nothing a learner
 * said or did.
 */
export type ShownSlide = { id: string; at: string; screen: "class" | "tutor" };

/** See Lesson.taughtFrom. */
export type TaughtFrom = {
  at: string;
  /** The plan's points when the lesson started: what the lesson is checked against. */
  points: PlanPoint[];
  /** The card's words and goal then, for the homework's reading of the check. */
  words: string[];
  goal: string;
  blueprintVersion?: number;
  /** The slides as the lesson started. Absent: the card had no slides then. */
  start?: TaughtVersion;
  /** The slides as the lesson ended, only when they had changed during it. */
  end?: TaughtVersion;
};

export type PlanCheck = {
  done: string[];
  partial: string[];
  missed: string[];
  /**
   * Points with no evidence either way, for the tutor to confirm. Absent on
   * checks from before it existed, which counted such points as missed.
   */
  unclear?: string[];
  /**
   * The same verdicts by blueprint id (objective or activity), for a card
   * built with a blueprint: what was planned against what was taught, by
   * stable reference. Taught only - never that anything was learnt.
   */
  byRef?: Record<string, "done" | "partial" | "missed" | "unclear">;
  at: string;
  /** The tutor's answer on carrying the rest to the next card. */
  carried?: "yes" | "no";
};

export type ParentReportBody = {
  /** What moved this week - the question a parent is actually asking. */
  trajectory: string;
  /** Stable things the child is good at, not this week's wins. */
  strengths: string[];
  wins: string[];
  working: string[];
  atHome: string[];
};

/**
 * What a weekly note was written from (F16-T03). A digest, not the evidence
 * itself: if the lessons of that week, their summaries, their practice
 * results or the learner's evidence for it change, the digest no longer
 * matches and the note is stale. Taken when the note is written and again
 * when the tutor revalidates it.
 */
export type ParentReportEvidence = {
  digest: string;
  /** The newest piece of evidence it covered. */
  upTo?: string;
  /** When the digest was taken. */
  at: string;
};

/**
 * One meaningful change to a weekly note, kept so an edited bit stays
 * traceable to the generated text (F16-T03): who changed it, when, which
 * fields, and the text after the change.
 */
export type ParentReportRevision = {
  at: string;
  /** The tutor's id, or "model" for text the model wrote. */
  by: string;
  kind: "generated" | "edited" | "regenerated" | "rejected";
  /** Fields that changed, on an edit. */
  changed?: (keyof ParentReportBody)[];
  /** The tutor's reason, on a reject. */
  reason?: string;
  /** The note after this revision. */
  body: ParentReportBody;
};

export type ParentReport = {
  id: string;
  studentId: string;
  /** The tutor's name for this note in Materials, and its archiving there (UI/UX V2). */
  materialMeta?: MaterialMeta;
  /** ISO dates, Monday to Sunday. */
  weekStart: string;
  weekEnd: string;
  lessonIds: string[];
  body: ParentReportBody;
  generatedAt: string;
  model: string;
  /** Nothing is visible to a parent until the tutor approves it. */
  approvedAt?: string;
  editedByTutor: boolean;
  /**
   * The evidence the note was written from. Absent on notes from before it
   * was recorded: nothing to compare, so they are never called stale.
   */
  evidence?: ParentReportEvidence;
  /** The text exactly as first generated; edits never overwrite it. */
  original?: ParentReportBody;
  /** The generated text and each change since, oldest first. */
  revisions?: ParentReportRevision[];
  /** The tutor re-checked a stored note against the evidence as it now is. */
  revalidatedAt?: string;
  revalidatedBy?: string;
  /** The tutor turned this draft down; the reason stays with it. */
  rejectedAt?: string;
  rejectionReason?: string;
  /**
   * When the note first became visible on the family's page, and the tutor who
   * published it (F16-T04). Publication is visibility in the app, not a send:
   * there is no address, channel or delivery state here, and nothing leaves
   * the app (D42).
   */
  publishedAt?: string;
  publishedBy?: string;
  /**
   * The tutor relationship ended (F16-T04): the note and its audit lines stay,
   * but the family link no longer shows it until a tutor publishes it again by
   * approving it.
   */
  revokedAt?: string;
  revokedReason?: "tutor-changed";
};

export const DEBRIEF_PROMPTS = [
  { id: "covered", label: "What did you cover?" },
  { id: "struggled", label: "What did they struggle with?" },
  { id: "improved", label: "What improved, and how could you tell?" },
  { id: "matters", label: "What matters most here?" },
  { id: "next", label: "What should happen next lesson?" },
] as const;

/**
 * Quick debrief (UI/UX V2, prototype 08): one reflection in the tutor's own
 * words, said or typed, instead of the five questions. Saved as one answer;
 * the summary reads it like any other.
 */
export const QUICK_PROMPT = { id: "reflection", label: "How did the lesson go?" } as const;

/**
 * The five questions for a child you have not taught yet.
 *
 * "What did you cover?" is meaningless before the first lesson, but everything
 * downstream - topics, games, the note home - is built from a debrief, so a
 * new child gets the same machine with the questions changed.
 */
export const INTRO_PROMPTS = [
  { id: "level", label: "Where are they now, roughly?" },
  { id: "hard", label: "What do they find hard?" },
  { id: "likes", label: "What are they into?" },
  { id: "goal", label: "What do they need to get to?" },
  { id: "start", label: "Where will you start?" },
] as const;

/**
 * The group question after a group lesson (F10-T03): what belongs to the group
 * as a whole, or to a child the tutor cannot name. Its answer stays on the
 * group lesson - it reaches no child's own lesson, summary or parents.
 */
export const GROUP_PROMPT = {
  id: "group",
  label: "How did the group do? Anything you're not sure who it was about goes here too.",
} as const;

/** The bar the group question sits under; no student id can be this. */
export const WHOLE_GROUP = "group";

/**
 * The questions after a group lesson (UI/UX V2, decided 13 Dec 2026): first
 * the group as a whole, then one open question about each child, said or
 * typed. An answer about a child belongs to that child from the moment it is
 * given, so what is said about one cannot reach another's summary or
 * parents; the group's answer stays on the group lesson (F10-T03). A child
 * left empty is not owed: the tutor is reminded, never stopped. Ids must fit
 * a transcript tag (40 characters).
 */
export function groupPrompts(students: { id: string; name: string }[]) {
  return [
    { ...GROUP_PROMPT, child: WHOLE_GROUP, childName: "Whole group", optional: true },
    ...students.map((s) => ({
      id: childPromptIds(s.id).reflection,
      label: `How did ${s.name} do?`,
      child: s.id,
      childName: s.name,
    })),
  ];
}

/** A group debrief begun or saved with the three questions on each child. */
export function usesLegacyGroupPrompts(lesson: Pick<Lesson, "debrief" | "debriefTranscript">): boolean {
  const legacy = (id: string | undefined) => Boolean(id && /^[whnc]:/.test(id));
  return lesson.debrief.some((a) => legacy(a.promptId)) || lesson.debriefTranscript.some((seg) => legacy(seg.tag));
}

/**
 * The questions after a group lesson before UI/UX V2: three about each child, none shared,
 * then one for the group. An answer about a child belongs to that child from
 * the moment it is given, so what is said about one cannot reach another's
 * summary or parents. Ids must fit a transcript tag (40 characters).
 *
 * Kept for a debrief begun or saved with them: it reopens as it was given.
 */
export function legacyGroupPrompts(students: { id: string; name: string }[]) {
  return [
    ...students.flatMap((s) => {
      const ids = childPromptIds(s.id);
      return [
        { id: ids.worked, label: `What did ${s.name} work on?`, child: s.id, childName: s.name },
        { id: ids.hard, label: `What was hard for ${s.name}?`, child: s.id, childName: s.name },
        { id: ids.next, label: `What should ${s.name} do next?`, child: s.id, childName: s.name },
      ];
    }),
    { ...GROUP_PROMPT, child: WHOLE_GROUP, childName: "Whole group", optional: true },
  ];
}

export function childPromptIds(studentId: string) {
  return { worked: `w:${studentId}`, hard: `h:${studentId}`, next: `n:${studentId}`, reflection: `r:${studentId}` };
}

/** Every prompt the app asks, whichever set it came from. */
export function promptLabel(id: string): string {
  const all = [...DEBRIEF_PROMPTS, ...INTRO_PROMPTS, GROUP_PROMPT, QUICK_PROMPT] as { id: string; label: string }[];
  return all.find((p) => p.id === id)?.label ?? id;
}

// ---------------------------------------------------------------------------
// Pronunciation scoring.
// ---------------------------------------------------------------------------

/** What the learner agreed to, and which wording they saw. */
export type VoiceConsent = { at: string; version: number };

/** One line said aloud, as the scoring service heard it. 0-100 throughout. */
export type Pronounced = {
  overall: number;
  /** How clearly each sound was made. */
  pronunciation: number;
  /** Pace and pauses. */
  fluency: number;
  /** Stress and rhythm. */
  rhythm: number;
  /** How much of the line was said at all. */
  complete: number;
  words: PronouncedWord[];
  at: string;
};

export type PronouncedWord = {
  word: string;
  score: number;
  /** Not heard at all. */
  missed?: boolean;
  /** The sounds that went wrong, with what was heard instead when known. */
  sounds?: { sound: string; heard?: string }[];
};

// ---------------------------------------------------------------------------
// Teaching resources (F09): the tutor's own textbooks, worksheets, curricula
// ---------------------------------------------------------------------------

export const RESOURCE_KINDS = ["textbook", "worksheet", "curriculum", "other"] as const;
export type ResourceKind = (typeof RESOURCE_KINDS)[number];

/** What the file is, decided from its bytes, never from its name alone. */
export type ResourceFormat = "pdf" | "docx" | "text" | "image";

/**
 * file: an uploaded document, read for text as today (F09). book: a physical
 * or e-book the tutor owns, held as metadata only - title, author, where it
 * is from - never its text, unless a separate authorized excerpt is uploaded
 * as its own file resource. video: a link the tutor picked, with a time
 * range and their own notes; never downloaded, scraped or transcribed by the
 * app. Absent on a resource means "file" (every record before F09-T06).
 */
export const RESOURCE_SOURCE_KINDS = ["file", "book", "video"] as const;
export type ResourceSourceKind = (typeof RESOURCE_SOURCE_KINDS)[number];

/** A physical or e-book held as metadata only (F09-T06). */
export type BookMeta = {
  author?: string;
  isbn?: string;
  /** "pp. 12-20", "Chapter 3": what part the tutor means, in their words. */
  range?: string;
  publisherUrl?: string;
};

/** A video the tutor links to, never fetched or stored by the app (F09-T06). */
export type VideoMeta = {
  url: string;
  platform?: "YouTube" | "Bilibili" | "other";
  /** "4:10", "12:00-15:30": where the tutor means, in their words. */
  range?: string;
};

/**
 * Who a resource is for. "tutor": any of the tutor's lessons. "group" and
 * "student": only plans for that saved group or that child.
 */
export type ResourceScope = { kind: "tutor" | "group" | "student"; id: string };

/**
 * One uploaded file, one revision. A new edition of a book is a new record in
 * the same family with the next revision number; the old one stays readable,
 * so a lesson built from it can still be checked against it.
 */
export type Resource = {
  id: string;
  /** The owner. Nobody else sees it, by id or by URL, unless it is shared below. */
  tutorId: string;
  scope: ResourceScope;
  /**
   * F17-T04: the agency this resource is shared with by its owner. Absent: the
   * owner's alone, as every resource was before. Present: the agency's active
   * tutors may see it and attach it to their own lessons as a supplement only;
   * no tutor outside that agency ever sees it. Revoking clears this field - the
   * one record, its file and its text are never copied or moved (ARCH-F17).
   * Only meaningful while AGENCY_TENANTS is on.
   */
  agencyId?: string;
  /** When the owner last shared it with that agency (F17-T04). */
  sharedAt?: string;
  /** Who shared it: "tutor:<id>" (F17-T04). Provenance only; `tutorId` stays the owner. */
  sharedBy?: string;
  title: string;
  kind: ResourceKind;
  /** "2nd edition", "2024". */
  edition?: string;
  /** What part of the book this file is, in the tutor's words: "Units 3-4, pp. 30-52". */
  unit?: string;
  /** Where it came from: "the school's teacher pack", "made by me". */
  source?: string;
  /**
   * file (absent) read for text as today; book or video held as metadata
   * only (F09-T06) - never quoted as if it were the source text.
   */
  sourceKind?: ResourceSourceKind;
  book?: BookMeta;
  video?: VideoMeta;
  /**
   * The tutor's own factual notes on a book or video: never the model's.
   * Named apart from `notes` (ResourceText's extraction notes) and from
   * StudentProfile's own `tutorNotes` (a private note about a child, guarded
   * by privacy.test.mjs) - this is about the resource, never a learner.
   */
  resourceNotes?: string;
  /** When the tutor confirmed they may use it for teaching (TR-06). */
  rightsConfirmedAt: string;
  /** The first revision's id: every revision of one book shares it. */
  family: string;
  revision: number;
  /** SHA-256 of the file: the same file uploaded twice is one resource. */
  hash: string;
  mime: string;
  format: ResourceFormat;
  size: number;
  /** Pages in a PDF (or Word's own page breaks); 0 where a file has none. */
  pages: number;
  /** How much text could be read: all of it, some pages, or none (a scan, a picture). */
  text: "ok" | "partial" | "none";
  /** The stored file's own name under data/resources/files: never the uploaded name. */
  fileName: string;
  /** The name it was uploaded with, shown to its tutor only and never sent to a model. */
  originalName?: string;
  createdAt: string;
  updatedAt?: string;
  /** Out of use: not offered for lessons and not used by a build, kept on disk. */
  archivedAt?: string;
  /** Deleted: the file and its text are gone; only this marker is left. */
  deletedAt?: string;
};

/** A piece of a resource's text with where it came from. */
export type ResourceChunk = {
  id: string;
  page?: number;
  /** The nearest heading above it: "Unit 3: Animals at the Farm". */
  section?: string;
  /** Read from a table, row by row, cells split by " | ". */
  table?: boolean;
  text: string;
};

/** What extraction made of one file: kept beside it, its own JSON. */
export type ResourceText = {
  resourceId: string;
  extractedAt: string;
  /** Each page and whether any text could be read from it. */
  pages: { n: number; read: boolean }[];
  /** Pages counted from Word's own breaks: close to the printed page, not certain. */
  pagesApprox?: boolean;
  chunks: ResourceChunk[];
  /** Plain-words notes for the tutor: "Could not read text from page 3." */
  notes: string[];
  /** How long reading it took, for the cost and latency record. */
  ms: number;
};

/**
 * What a resource is to a lesson (D32/D04). mandatory: the lesson is made from
 * it. optional: used where it fits. supplement: only ever added on top, never
 * the basis of the lesson. excluded: kept on the card but not sent to the build.
 */
export type ResourceUse = "mandatory" | "optional" | "supplement" | "excluded";

/** A resource attached to a lesson card, and how the build must use it. */
export type CardResource = {
  id: string;
  use: ResourceUse;
  /** "34-36, 40": only these pages. Absent: the whole file, best matches first. */
  pages?: string;
  /**
   * Its role in single activities of the lesson outline, by activity id
   * (BlueprintActivity.id), where it differs from `use` (D32/D04, per-block
   * roles). An activity not listed takes `use`. Absent on cards from before
   * it existed, which work exactly as before.
   */
  blocks?: Record<string, ResourceUse>;
};

/**
 * Something the tutor should know about a must-use source after a build
 * (D32/D04), in plain words. unavailable: archived, deleted or not for this
 * plan. unreadable: no text in the file. no-match: nothing in it (or on the
 * pages named) fitted the lesson. details-only: a book or video held as
 * details, so there is nothing to quote. writer: the lesson writer said the
 * source was not enough for part of the lesson. Never filled in or replaced.
 */
export type SourceGap = {
  kind: "unavailable" | "unreadable" | "no-match" | "details-only" | "writer";
  resourceId?: string;
  text: string;
};

/** One source a build was given, recorded on the card so the tutor can check the lesson against it. */
export type SourceRef = {
  /** "S1": how the tutor's notes refer to it. Empty where nothing was quoted. */
  ref: string;
  resourceId: string;
  revision: number;
  /** "Farm Friends Book 2, 2nd ed., p. 34", or "Deleted resource". */
  label: string;
  use: Exclude<ResourceUse, "excluded">;
  /**
   * used: quoted to the model. unreadable: no text in it. no-match: nothing in
   * it fitted this lesson. unavailable: archived, deleted or out of scope, so
   * not sent. deleted: deleted after the build that used it.
   */
  status: "used" | "unreadable" | "no-match" | "unavailable" | "deleted";
  page?: number;
};
