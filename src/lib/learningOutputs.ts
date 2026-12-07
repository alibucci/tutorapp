import { KIND_ASSESSMENT, RULES_VERSION, assessSkill, isObservation, readEvidence, recurringByItem } from "./evidence";
import { forFamily, forFamilyLesson } from "./familyView";
import { homeworkDone } from "./homework";
import { learnerEvidence, legacyRecordId, participationOf, pendingVerdicts, type EvidenceRecord, type Participation, type PendingVerdict } from "./learningEvidence";
import { movementSince, type Movement } from "./learningMemory";
import { memoryState, withIds } from "./memory";
import { domainOf } from "./taxonomy";
import { setAside } from "./week";
import {
  LEARNING_STATE_LABEL,
  MEMORY_STATE_LABEL,
  type Domain,
  type ExerciseKind,
  type LearningState,
  type Lesson,
  type MemoryState,
  type PracticeLevel,
  type Skill,
  type Student,
} from "./types";

/**
 * One set of learning analytics, read the same way for every consumer
 * (F02 LE-07, LE-08; F02-T05). The rules are evidence.ts's and the evidence
 * is learningEvidence.ts's: nothing here works out a state of its own, so no
 * page or prompt can come to a different conclusion from the same evidence.
 *
 * Two things are kept apart throughout, because they answer different
 * questions:
 * - performance: what the learner showed they know and can do - states,
 *   results, mistakes, levels;
 * - engagement: whether the work happened - homework sent and finished,
 *   missed, how often they practised, how they took part in group lessons.
 *   Not doing something is never read as not knowing it.
 *
 * Every conclusion carries `refs`: the ids of the evidence records behind it
 * (in `evidence`), so a tutor can always see why.
 *
 * Each consumer then gets its own slice, below: the planner, the
 * before-lesson brief, Smart Review, the weekly note to the family, and the
 * tutor's own page. Only the weekly note's slice is for the family.
 */

const DAY = 86_400_000;
/** Homework sent this long ago and still not finished counts as missed. A working value, not calibrated. */
export const MISSED_DAYS = 7;
/** How far back performance and engagement look unless the caller says. */
const WINDOW_DAYS = 30;

/**
 * The newest piece of evidence among these lessons and the learner's skills:
 * when the lesson happened, when its summary was written or corrected, when
 * homework went out, when a game was handed in, and what the tutor recorded
 * about a skill. Anything written from that evidence reads it through here,
 * so a new practice result or a corrected summary counts as new evidence.
 */
export function newestEvidenceAt(student: Pick<Student, "skills">, lessons: Lesson[] = []): string | undefined {
  return [
    ...lessons.flatMap((l) => [
      l.createdAt,
      l.summary?.generatedAt,
      l.homework?.sentAt,
      ...(l.homework?.results ?? []).map((r) => r.finishedAt),
    ]),
    ...(student.skills ?? []).flatMap((s) => (s.evidence ?? []).map((e) => e.at)),
  ]
    .filter((at): at is string => Boolean(at))
    .sort()
    .at(-1);
}

/** A count with its denominator spelt out. Never a percentage. */
export type Tally = {
  right: number;
  /** Marked rounds: skipped rounds and games not played are not in here. */
  total: number;
  /** Activities the rounds came from, each counted once. */
  activities: number;
  /** "6 of 10 marked rounds right, first try, over 3 activities". */
  line: string;
};

export type Attempt = {
  at: string;
  source: EvidenceRecord["source"];
  kind?: ExerciseKind;
  right?: number;
  total?: number;
  skipped?: number;
  /** Times played; only the first is in any count. */
  attempts?: number;
  /** A tutor's word, when it was one. */
  status?: string;
  counted: boolean;
  ref: string;
};

export type SkillOutput = {
  id: string;
  topic: string;
  domain: Domain | null;
  state: LearningState;
  why: string;
  rulesVersion: number;
  shown: PracticeLevel[];
  retained: boolean;
  /** The newest evidence is old: the state may no longer hold, either way. */
  uncertain: boolean;
  /** Seen done with help (evidence.ts): said as help, never as alone. */
  helped: boolean;
  /**
   * Held back (F10-T04, D40): the debrief and the evidence disagree about
   * this skill, so it names no conclusion until the tutor confirms. The
   * state is still shown to the tutor, marked as waiting.
   */
  unresolved: boolean;
  due: boolean;
  /** Smart Review's view (memory.ts): it drives review timing, which stays as it is. */
  memory: MemoryState;
  /** First-try results on this skill, all time. */
  results: Tally;
  /** Every piece of evidence about it, newest first, counted or not. */
  attempts: Attempt[];
  /** Mistakes on the same item in more than one activity. */
  recurring: { item: string; answered: string; correct?: string; times: number; refs: string[] }[];
  /** The evidence the state was read from. */
  refs: string[];
};

export type Conclusion = { skillId: string; topic: string; state: LearningState; why: string; refs: string[] };

export type Engagement = {
  /** Homework and Smart Reviews sent in the window. */
  sent: number;
  finished: number;
  /** Sent, not finished, and still recent: in progress, not missed. */
  open: number;
  /** Sent at least MISSED_DAYS ago and not finished. */
  missed: number;
  /** Days with at least one game finished. */
  practiceDays: number;
  replays: number;
  /** Group lessons in the window, by how the learner took part. */
  participation: Record<Participation["how"], number>;
};

export type LearnerAnalytics = {
  at: string;
  since: string;
  rulesVersion: number;
  skills: SkillOutput[];
  strengths: Conclusion[];
  needs: Conclusion[];
  developing: Conclusion[];
  /** Recurring mistakes, newest first, each with where it came from. */
  mistakes: ({ skillId: string; topic: string } & SkillOutput["recurring"][number])[];
  /** States that moved since `since`, with the evidence after it. */
  progress: (Movement & { refs: string[] })[];
  /** Performance in the window: first try, marked rounds only. */
  performance: { firstTry: Tally; byLevel: Record<PracticeLevel, Tally> };
  /** Engagement in the window. Never a measure of ability. */
  engagement: Engagement;
  /**
   * What lessons taught from a plan reached: taught, never learnt. Group
   * lessons' coverage is the group's; when there is no record of the learner
   * taking part, its points are listed as unsure, not taught.
   */
  coverage: {
    taught: { point: string; ref: string; group: boolean }[];
    notReached: { point: string; ref: string; group: boolean }[];
    unsure: { point: string; ref: string; group: boolean; why: string }[];
  };
  /** Evidence that is a group's, not this learner's. The tutor's only. */
  groupEvidence: EvidenceRecord[];
  /**
   * What waits for the tutor (F10-T04, D40): a debrief that disagrees with the
   * recording, a plan point no evidence settles, or evidence the source could
   * not vouch for. A conflict here holds its skill back from every conclusion.
   */
  unresolved: PendingVerdict[];
  /** Every record a ref can point at. */
  evidence: EvidenceRecord[];
};

// ---------------------------------------------------------------------------
// Building it
// ---------------------------------------------------------------------------

export function tally(records: Pick<EvidenceRecord, "right" | "total">[]): Tally {
  const scored = records.filter((r) => (r.total ?? 0) > 0);
  const right = scored.reduce((n, r) => n + (r.right ?? 0), 0);
  const total = scored.reduce((n, r) => n + (r.total ?? 0), 0);
  const activities = scored.length;
  const line = total
    ? `${right} of ${total} marked rounds right, first try, over ${activities} ${activities === 1 ? "activity" : "activities"}`
    : "no marked rounds yet";
  return { right, total, activities, line };
}

/** The record a reading of evidence.ts came from. */
function refOfReading(r: { activity: string; source: string }, skillId: string): string {
  if (r.activity === "lesson:legacy") return legacyRecordId(skillId);
  return isObservation({ source: r.source as "lesson" }) ? `${r.activity}|${skillId}` : r.activity;
}

const isGame = (r: EvidenceRecord) => r.source === "homework" || r.source === "review";
/** A learner's own game result that may count: the rule in learningEvidence.ts admit. */
const ownGame = (r: EvidenceRecord) => isGame(r) && r.movesState;

function skillOutput(skill: Skill, evidence: EvidenceRecord[], now: string, unresolved = false): SkillOutput {
  const id = skill.id!;
  const a = assessSkill(skill, now);
  const about = evidence.filter((r) => r.skillIds.includes(id));
  const counted = new Set(
    readEvidence(skill)
      .filter((r) => r.outcome !== null && !r.unreliable)
      .map((r) => refOfReading(r, id)),
  );
  const refs = about.filter((r) => counted.has(r.id)).map((r) => r.id);
  const mistakeRef = (lessonId: string, kind?: ExerciseKind) =>
    about.find((r) => r.lessonId === lessonId && (!kind || r.kind === kind) && isGame(r))?.id ?? `${lessonId}:${kind ?? ""}`;
  return {
    id,
    topic: skill.topic,
    domain: domainOf(skill),
    state: a.state,
    why: a.why,
    rulesVersion: a.rulesVersion,
    shown: a.shown,
    retained: a.retained,
    uncertain: a.uncertain,
    helped: a.helped,
    unresolved,
    due: Boolean(skill.reviewAt && skill.reviewAt <= now),
    memory: memoryState(skill, now),
    results: tally(about.filter(ownGame)),
    attempts: [...about]
      .sort((x, y) => y.at.localeCompare(x.at))
      .map((r) => ({
        at: r.at,
        source: r.source,
        ...(r.kind && { kind: r.kind }),
        ...(r.right !== undefined && { right: r.right }),
        ...(r.total !== undefined && { total: r.total }),
        ...(r.skipped && { skipped: r.skipped }),
        ...(r.attempts && { attempts: r.attempts }),
        ...(r.status && { status: r.status }),
        counted: counted.has(r.id),
        ref: r.id,
      })),
    recurring: recurringByItem(skill).map(({ item, mistakes }) => ({
      item,
      answered: mistakes.at(-1)!.answered,
      ...(mistakes.at(-1)!.correct && { correct: mistakes.at(-1)!.correct }),
      times: mistakes.length,
      refs: [...new Set(mistakes.map((m) => mistakeRef(m.lessonId, m.kind)))],
    })),
    refs,
  };
}

const LEVELS: PracticeLevel[] = ["recognition", "recall", "application"];

/**
 * The analytics for one learner: everything every consumer's slice is cut
 * from. `lessons` are the learner's own; `groupLessons` the group lessons
 * their split lessons came from (optional). `since` bounds performance,
 * engagement and progress; states always read all the evidence.
 */
export function analyseLearner(
  student: Pick<Student, "id" | "skills">,
  lessons: Lesson[] = [],
  opts: { now?: string; since?: string; groupLessons?: Lesson[] } = {},
): LearnerAnalytics {
  const now = opts.now ?? new Date().toISOString();
  const since = opts.since ?? new Date(Date.parse(now) - WINDOW_DAYS * DAY).toISOString();
  const skills = withIds(student.skills ?? []);
  const groupLessons = opts.groupLessons ?? [];
  const evidence = learnerEvidence({ ...student, skills }, lessons, groupLessons);
  const unresolved = pendingVerdicts({ ...student, skills }, lessons, groupLessons, evidence);
  // Only a debrief-vs-evidence conflict holds a conclusion back (D40). Missing
  // evidence is already never counted, and is never guessed either way.
  const held = new Set(unresolved.filter((p) => p.kind === "conflict" && p.skillId).map((p) => p.skillId!));
  const outputs = skills.map((s) => skillOutput(s, evidence, now, held.has(s.id!)));
  const conclusion = (o: SkillOutput): Conclusion => ({ skillId: o.id, topic: o.topic, state: o.state, why: o.why, refs: o.refs });
  const concluded = (state: LearningState) => outputs.filter((o) => !o.unresolved && o.state === state).map(conclusion);
  const inWindow = (at: string) => at >= since && at <= now;

  const games = evidence.filter((r) => ownGame(r) && inWindow(r.at));
  const byLevel = Object.fromEntries(
    LEVELS.map((l) => [l, tally(games.filter((r) => (r.kind ? KIND_ASSESSMENT[r.kind] : r.assessment) === l))]),
  ) as Record<PracticeLevel, Tally>;

  const participation = participationOf(student.id, lessons, groupLessons);
  const quiet = new Set(participation.filter((p) => p.how === "no_record").map((p) => p.groupLessonId));
  const coverage: LearnerAnalytics["coverage"] = { taught: [], notReached: [], unsure: [] };
  for (const r of evidence.filter((x) => x.category === "coverage" && x.points)) {
    const group = r.attribution === "group";
    if (group && quiet.has(r.lessonId)) {
      for (const point of [...r.points!.done, ...r.points!.partial]) {
        coverage.unsure.push({ point, ref: r.id, group, why: "taught to the group; no record of this learner taking part" });
      }
    } else {
      for (const point of [...r.points!.done, ...r.points!.partial]) coverage.taught.push({ point, ref: r.id, group });
    }
    for (const point of r.points!.missed) coverage.notReached.push({ point, ref: r.id, group });
    for (const point of r.points!.unclear) coverage.unsure.push({ point, ref: r.id, group, why: "the check could not tell; the tutor confirms" });
  }

  return {
    at: now,
    since,
    rulesVersion: RULES_VERSION,
    skills: outputs,
    strengths: concluded("demonstrated_strength"),
    needs: concluded("needs_practice"),
    developing: concluded("developing"),
    mistakes: outputs
      .flatMap((o) => o.recurring.map((m) => ({ skillId: o.id, topic: o.topic, ...m })))
      .sort((x, y) => y.times - x.times),
    progress: movementSince(skills, since, now)
      .filter((m) => !held.has(m.id))
      .map((m) => ({
        ...m,
        refs: evidence.filter((r) => r.skillIds.includes(m.id) && r.at > since && r.movesState).map((r) => r.id),
      })),
    performance: { firstTry: tally(games), byLevel },
    engagement: engagementOf(student.id, lessons, participation, since, now),
    coverage,
    groupEvidence: evidence.filter((r) => r.attribution === "group"),
    unresolved,
    evidence,
  };
}

/**
 * Whether the work happened, from the learner's own homework and their group
 * lessons. Read from the lessons, never from skills: it says nothing about
 * what the learner knows.
 */
function engagementOf(studentId: string, lessons: Lesson[], participation: Participation[], since: string, now: string): Engagement {
  const inWindow = (at?: string) => Boolean(at) && at! >= since && at! <= now;
  const sent = lessons.filter((l) => l.studentId === studentId && l.kind !== "group" && l.homework?.sentAt && !setAside(l) && inWindow(l.homework.sentAt));
  const finished = sent.filter((l) => homeworkDone(l.homework));
  const late = (l: Lesson) => Date.parse(now) - Date.parse(l.homework!.sentAt!) >= MISSED_DAYS * DAY;
  const notDone = sent.filter((l) => !homeworkDone(l.homework));
  const days = new Set<string>();
  let replays = 0;
  for (const l of lessons) {
    if (l.studentId !== studentId || l.kind === "group") continue;
    for (const r of l.homework?.results ?? []) {
      if (!inWindow(r.finishedAt)) continue;
      days.add(r.finishedAt.slice(0, 10));
      if ((r.attempts ?? 1) > 1) replays++;
    }
  }
  const how = { spoke: 0, noted: 0, no_record: 0 };
  for (const p of participation) if (inWindow(p.at)) how[p.how]++;
  return {
    sent: sent.length,
    finished: finished.length,
    open: notDone.filter((l) => !late(l)).length,
    missed: notDone.filter(late).length,
    practiceDays: days.size,
    replays,
    participation: how,
  };
}

// ---------------------------------------------------------------------------
// Each consumer's slice
// ---------------------------------------------------------------------------

/** The lesson planner (F03): what to practise and how, anonymous. No names, no answers word for word. */
export function forPlanner(a: LearnerAnalytics) {
  return a.skills
    .filter((s) => s.state !== "insufficient_evidence" && !s.unresolved)
    .map((s) => ({ topic: s.topic, state: s.state, shown: s.shown, due: s.due, results: s.results.line, refs: s.refs }));
}

/** Smart Review (F12): retention and what is due. Timing stays memory.ts's; this is what it can show for why. */
export function forReview(a: LearnerAnalytics) {
  return a.skills
    .filter((s) => s.due || s.recurring.length || s.uncertain)
    .map((s) => ({
      skillId: s.id,
      topic: s.topic,
      state: s.state,
      due: s.due,
      retained: s.retained,
      uncertain: s.uncertain,
      /** The state is contested (D40): shown as why, never counted. */
      unresolved: s.unresolved,
      recurring: s.recurring.map((m) => m.item),
      refs: [...new Set([...s.refs, ...s.recurring.flatMap((m) => m.refs)])],
    }));
}

/**
 * The before-lesson brief's lines (brief.ts): per skill, the state and why,
 * the first-try results with their denominator, and the mistakes that keep
 * coming back; then engagement on its own line, never mixed in.
 */
export function forBrief(a: LearnerAnalytics): { skills: string[]; engagement: string } {
  const skills = a.skills.map((s) => {
    const games = s.attempts.filter((x) => x.total !== undefined && (x.source === "homework" || x.source === "review")).slice(0, 3);
    const recurring = s.recurring.slice(0, 3).map((m) => `"${m.answered}"${m.correct ? ` -> "${m.correct}"` : ""} (${m.times} times)`);
    return (
      `- ${s.topic}: ${MEMORY_STATE_LABEL[s.memory]}; evidence: ${LEARNING_STATE_LABEL[s.state]} (${s.why})` +
      (games.length ? `; practice ${s.results.line}; newest first go ${games.map((g) => `${g.right}/${g.total}`).join(", ")}` : "; not practised in homework") +
      (recurring.length ? `; keeps coming back: ${recurring.join(", ")}` : "") +
      (s.unresolved ? "; held back: the debrief and the recording disagree - the tutor confirms" : "")
    );
  });
  const e = a.engagement;
  const engagement =
    `ENGAGEMENT (completion, not ability): ${e.finished} of ${e.sent} sent finished` +
    (e.open ? `, ${e.open} still open` : "") +
    (e.missed ? `, ${e.missed} not finished after ${MISSED_DAYS} days` : "") +
    `; practised on ${e.practiceDays} ${e.practiceDays === 1 ? "day" : "days"}` +
    (e.participation.spoke + e.participation.noted + e.participation.no_record
      ? `; group lessons: spoke in ${e.participation.spoke}, noted in ${e.participation.noted}, no record in ${e.participation.no_record}`
      : "");
  return { skills, engagement };
}

/** The tutor's student page and dashboard (F14): all of it. Never for the family. */
export function forTutor(a: LearnerAnalytics): LearnerAnalytics {
  return a;
}

// --- the family ---------------------------------------------------------------

/** States in words a parent reads without a curriculum. "Insufficient evidence" is not said at all. */
export const FAMILY_WORD: Partial<Record<LearningState, string>> = {
  introduced: "just started",
  needs_practice: "still working on this",
  developing: "getting there",
  demonstrated_strength: "doing this confidently",
};

export type FamilyProgress = {
  progress: { topic: string; word: string }[];
  strengths: string[];
  workingOn: string[];
  /** Completion only. Says nothing about ability. */
  completion: { sent: number; finished: number };
};

/**
 * The weekly note's slice (F16): only what a family should see. Made from the
 * family's copies of the record (familyView.ts), so the tutor's notes,
 * removed results with their reasons, transcripts, summaries and plan checks
 * are not there to leak. On top of that it leaves out every mistake and
 * answer, every reason line, every evidence id, the group's evidence and
 * other children, and anything with too little evidence to say.
 */
export function forWeeklyNote(student: Student, lessons: Lesson[], opts: { now?: string; since?: string } = {}): FamilyProgress {
  const a = analyseLearner(forFamily(student), lessons.map(forFamilyLesson), opts);
  const said = a.skills.filter((s) => FAMILY_WORD[s.state]);
  return {
    progress: said.map((s) => ({ topic: s.topic, word: FAMILY_WORD[s.state]! })),
    strengths: a.strengths.map((c) => c.topic),
    workingOn: [...a.needs, ...a.developing].map((c) => c.topic),
    completion: { sent: a.engagement.sent, finished: a.engagement.finished },
  };
}

/** The weekly note's block for its prompt (parentReport.ts). */
export function describeForFamily(p: FamilyProgress): string {
  const lines = p.progress.length ? p.progress.map((x) => `- ${x.topic}: ${x.word}`) : ["(not enough practice yet to say)"];
  const done = p.completion.sent
    ? `Homework this week: ${p.completion.finished} of ${p.completion.sent} finished. This is about doing the work, not about ability: never present unfinished work as a weakness.`
    : "No homework was sent this week.";
  return [...lines, "", done].join("\n");
}
