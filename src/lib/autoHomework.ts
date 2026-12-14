import { after } from "next/server";
import { backgroundRecordOpen } from "./agency";
import { cardById as characterCardById, characterComprehensionExercises, characterGoal, characterReflectionRead } from "./character";
import { cardById, moduleOn, storyComprehensionExercises } from "./christianity";
import { summaryBehindDebrief } from "./debrief";
import { wordPoint } from "./coverage";
import { labelSpeakers } from "./diarize";
import { buildExercisesChecked } from "./exercises";
import { sentStyle, styleFor } from "./gameStyles";
import { autoEligible, homeworkDone, sendsItself } from "./homework";
import { writeParentMessage } from "./parentMessage";
import { getLesson, getStudent, updateLesson, updateStudent } from "./store";
import { summarizeLesson } from "./summarize";
import { fromSignals, levelCandidate, raiseSuggestions, type ProfileSignal } from "./suggestions";
import { characterOpenTo, learningOpenTo } from "./tutorList";
import { ensurePlanCheck, recordCovered, runPlanCheck } from "./planCheck";
import { markUsed, redoFor } from "./redo";
import { withUsage } from "./usage";
import type { Exercise, Homework, Lesson, PlanCheck, ReadAndAnswer, Student } from "./types";

/**
 * Homework goes out by itself.
 *
 * Once the tutor's debrief is in, the server writes the summary, builds the
 * games from the lesson's mistakes and sends them to the child - whether or
 * not the tutor ever opens the review page. The tutor keeps the corrections:
 * build different ones before the child starts, take it back, edit the tip.
 *
 * The same for every kind of homework, programme items (Bible stories) too;
 * see programmes.ts for how a programme's next item starts by itself.
 *
 * What it never does: send content whose card is not approved, send to an
 * archived student, or send again something the tutor took back - from then
 * on that homework is theirs to send.
 */

export type Outcome<T> = { ok: true; value: T } | { ok: false; error: string; status: number };

const fail = (error: string, status: number) => ({ ok: false as const, error, status });

/**
 * Work in progress, by key. A second request for the same lesson - the tutor
 * opening the page while the server is already on it - waits for the first
 * instead of paying for a second. On globalThis so every route bundle shares
 * the one map; in-process, which is right for one server.
 */
const jobs: Map<string, Promise<unknown>> = ((globalThis as { __aloudliJobs?: Map<string, Promise<unknown>> })
  .__aloudliJobs ??= new Map());

function once<T>(key: string, run: () => Promise<T>): Promise<T> {
  const running = jobs.get(key) as Promise<T> | undefined;
  if (running) return running;
  const job = run().finally(() => jobs.delete(key));
  jobs.set(key, job);
  return job;
}

// ---------------------------------------------------------------- summary

/**
 * Write the summary and the parent message. By student too: a lesson just
 * moved must not wait for, and be handed, the summary still being written
 * about the child it was moved away from.
 */
export function summarizeOnce(id: string, lesson: Lesson, student: Student): Promise<Outcome<Lesson | null>> {
  return once(`summary:${id}:${student.id}`, () => writeSummary(id, lesson, student));
}

async function writeSummary(id: string, lesson: Lesson, student: Student): Promise<Outcome<Lesson | null>> {
  if (!lesson.transcript.length && !lesson.debrief.length) {
    return fail("Nothing to summarise yet - record a lesson or a debrief.", 400);
  }
  // Snapshotted before the model call: a debrief saved while this run is on
  // the model must not be allowed to join it (H184) - checked again at save.
  const debriefAt = lesson.debriefAt;
  try {
    // Speaker labels only mean something when the student is in the same room
    // as the microphone. Online, their voice comes out of a speaker and the
    // browser's echo cancellation removes most of it, so the labels would be
    // noise. Skipping it there also saves a whole model call.
    // A child's lesson from a group already says who spoke: the tutor checked it.
    const inRoom = lesson.capture === "both" && lesson.mode === "classroom" && !lesson.groupId;
    let working = lesson;
    if (inRoom && lesson.transcript.length) {
      working = { ...lesson, transcript: await labelSpeakers(lesson.transcript, student.name) };
    }

    // Independent of each other, so they run side by side.
    const [{ profileSignals, disagreements, ...summary }, parentMessage] = await Promise.all([
      summarizeLesson(working, student),
      // A tutor's edited message is theirs; regenerating must not overwrite it.
      lesson.parentMessage?.editedAt
        ? Promise.resolve(lesson.parentMessage)
        : withUsage({ purpose: "parent_message" }, () => writeParentMessage(working, student)),
      // Taught from a plan: what of it the lesson reached. Its own record; it
      // never holds up or fails the summary.
      lesson.planCard && !lesson.groupId ? runPlanCheck(id) : Promise.resolve(null),
    ]);

    // Decided against the record as it is now, under its lock: the tutor may
    // have edited the message meanwhile, or moved the lesson to another child.
    const saved = await updateLesson(id, (current) =>
      current.studentId !== student.id || current.debriefAt !== debriefAt
        ? null
        : {
            ...(working.transcript !== lesson.transcript && { transcript: working.transcript }),
            summary,
            // Rewritten with the summary each time: what disagreed before may
            // be settled by a corrected debrief (F10-T03).
            conflicts: disagreements.length ? disagreements : undefined,
            parentMessage: current.parentMessage?.editedAt ? current.parentMessage : parentMessage,
          },
    );
    if (saved) await recordCovered(saved, summary.covered).catch(() => {});
    // What the summary heard about the learner, as suggestions for the tutor.
    // After the save and never failing it: homework does not wait on these.
    if (saved) await raiseFromLesson(saved, profileSignals).catch((e) => console.error("[suggestions]", e));
    return { ok: true, value: saved };
  } catch (e) {
    return fail(e instanceof Error ? e.message : "Summary failed.", 502);
  }
}

/**
 * Suggestions from one lesson: what its summary heard, and the level rule
 * read again. Only for the tutors the learner's memory is open to, and only
 * for the child the lesson belongs to, under that child's lock.
 */
async function raiseFromLesson(lesson: Lesson, signals: ProfileSignal[]) {
  const student = await getStudent(lesson.studentId);
  if (!student || student.archivedAt || !(await learningOpenTo(student.tutorId))) return;
  await updateStudent(lesson.studentId, (current) => {
    const level = levelCandidate(current);
    const suggestions = raiseSuggestions(current, [...fromSignals(lesson, signals), ...(level ? [level] : [])]);
    return suggestions ? { suggestions } : null;
  });
}

// ---------------------------------------------------------------- games

/** Build the practice games from what the child got wrong (not a programme story). */
export function buildGamesOnce(id: string, lesson: Lesson, student: Student): Promise<Outcome<Homework | undefined>> {
  return once(`games:${id}:${student.id}`, () => buildGames(id, lesson, student));
}

/**
 * Whether the plan check (planCheck.ts) found enough of a Bible story's own
 * facts actually taught to build homework about it - a majority, not every
 * fact, since a lesson can genuinely only get partway through a long story.
 * No check yet (still running, or no plan): unknown, so no story homework
 * rather than a guess.
 */
function storyCoveredEnough(check: PlanCheck | undefined, card: Parameters<typeof storyComprehensionExercises>[0]): boolean {
  if (!check) return false;
  const facts = card.facts.filter((f) => !f.frame).map((f) => f.say);
  if (!facts.length) return false;
  const missed = new Set(check.missed);
  return facts.filter((f) => !missed.has(f)).length / facts.length > 0.5;
}

/**
 * Extra exercises (and, for Character, an unscored reflection read) grounded
 * in the actual story or scenario this lesson's plan card covered - content-
 * track-aware homework on the same shared engine (F09-T06 follow-up), not a
 * second engine. Gated on the plan check covering this lesson (its own, or the
 * group's it was split from): homework reflects what the lesson actually
 * reached, never the whole card regardless of how the lesson went. Built
 * only from what the card already has written down - no model call, nothing
 * invented, nothing scored about a child's belief or character. A story
 * card is also gated the same way markSent already gates the programme
 * path: unapproved content is skipped, not sent.
 */
export function trackExercises(
  lesson: Lesson,
  /** The check that covers this lesson: its own, or the group's it came from. */
  planCheck: PlanCheck | undefined = lesson.planCheck,
): { exercises: Exercise[]; read?: ReadAndAnswer } {
  const storyId = lesson.planCard?.storyId;
  if (storyId) {
    const card = cardById(storyId);
    if (card?.approved && storyCoveredEnough(planCheck, card)) {
      return { exercises: storyComprehensionExercises(card) };
    }
    return { exercises: [] };
  }
  const characterId = lesson.planCard?.characterId;
  if (characterId) {
    const card = characterCardById(characterId);
    const check = planCheck;
    // No per-scenario-part tracking exists for Character the way story facts
    // have one - the card's own goal point (set as PlanCard.goal/words when
    // the card was built, coverage.ts's cardPoints) is the only coverage
    // signal available, same one checkPlan already grades for this lesson.
    if (card && check && !check.missed.includes(characterGoal(card))) {
      const missedWords = new Set(check.missed);
      const covered = card.vocabulary.filter((v) => !missedWords.has(wordPoint(v.word)));
      return { exercises: characterComprehensionExercises(card, covered), read: characterReflectionRead(card) };
    }
    return { exercises: [] };
  }
  return { exercises: [] };
}

async function buildGames(id: string, lesson: Lesson, student: Student): Promise<Outcome<Homework | undefined>> {
  try {
    // The tutor's "Practise these next time", read fresh: the student passed
    // in may be from before it was tapped.
    const redo = redoFor((await getStudent(student.id)) ?? student, id);
    // Taught from a plan: the games are built from what the lesson reached,
    // so the check comes first. A group's child would otherwise race the
    // group's check; a lesson with no plan does not wait at all.
    const planCheck = await ensurePlanCheck(lesson);
    const track = trackExercises(lesson, planCheck ?? undefined);
    const checked = await buildExercisesChecked(lesson, student, redo);
    const exercises = [...checked.exercises, ...track.exercises];
    if (exercises.length === 0) return fail("Could not build usable games from this lesson. Try again.", 502);
    let built = false;
    const updated = await updateLesson(id, (current) => {
      // Started by the child since: what they are playing stays as it is.
      if (current.homework?.answers || current.homework?.results?.length || current.studentId !== student.id) return null;
      const homework = current.homework ?? { focus: current.summary?.homeworkFocus ?? "" };
      built = true;
      const next = {
        ...homework,
        exercises,
        // Replaced on every build: what this set left out, in plain words for
        // the tutor. Nothing left out means the note goes, not the old one.
        qualityNotes: checked.qualityNotes.length ? checked.qualityNotes : undefined,
        ...(track.read && !homework.read ? { read: track.read } : {}),
        // So a later summary rewrite can be told apart from these games
        // (homework.ts's homeworkBehindSummary).
        builtAt: new Date().toISOString(),
      };
      if (redo.length) next.redo = redo.length;
      else delete next.redo;
      return { homework: next };
    });
    if (built) await markUsed(student.id, id, redo);
    return { ok: true, value: updated?.homework };
  } catch (e) {
    console.error("[exercises]", e);
    return fail(e instanceof Error ? e.message : "Could not build the games.", 502);
  }
}

// ---------------------------------------------------------------- sending

/**
 * The homework as sent, or why it cannot go. Used by the tutor's Send and by
 * the pipeline.
 *
 * `characterOpen`: whether this tutor's Character access is open right now -
 * the caller resolves it (an async lookup; this function stays synchronous
 * so it can run inside a locked record update). Only read when the lesson
 * carries a `characterId`; pass `true` for any other lesson.
 */
export function markSent(
  current: Lesson,
  student: Student,
  characterOpen: boolean,
): { homework: Homework } | { error: string; status: number } {
  const homework: Homework = { ...(current.homework ?? { focus: current.summary?.homeworkFocus ?? "" }) };
  if (!homework.imageFile && !homework.exercises?.length) {
    return { error: "Add a picture or build the games before sending.", status: 400 };
  }
  // Character access can be withdrawn after the lesson the same way
  // Christianity consent can; rechecked here, at the moment of send (D36).
  if (current.planCard?.characterId && !characterOpen) {
    return {
      error: "Character Development access for this tutor is off right now, so this cannot be sent. You can still preview it.",
      status: 409,
    };
  }
  // A story reaches a child only once its card is approved - the scheduled
  // programme's own lesson (module.storyId) or a live lesson taught from a
  // Christianity-track plan card (planCard.storyId) alike. Checked again
  // here, at the moment of send, not only when the lesson was taught: the
  // parent's consent or the card's approval can both change in between, and
  // a story already prepared must not go out once either has (D36).
  const storyId = current.module?.storyId ?? current.planCard?.storyId;
  if (storyId) {
    if (!moduleOn(student)) {
      return {
        error: "Christianity access for this student is off right now, so this story cannot be sent. You can still preview it.",
        status: 409,
      };
    }
    if (!cardById(storyId)?.approved) {
      return {
        error: "This story's card is not approved yet, so it cannot be sent. You can still preview it.",
        status: 409,
      };
    }
  }
  homework.sentAt ??= new Date().toISOString();
  delete homework.takenBackAt;
  // The look it goes out in stays with it: a profile changed next week
  // changes the next homework, not this one.
  homework.style ??= sentStyle(styleFor(student));
  return { homework };
}

// ---------------------------------------------------------------- the pipeline

/**
 * Whether this lesson's homework is the server's to build now, debrief in -
 * a Bible story too: the founder rule only holds its SEND for the tutor (see
 * autoApplies below), so Christianity still gets built the moment the
 * debrief lands, just stopped one step short of the child's screen.
 */
export function buildApplies(lesson: Lesson, student: Pick<Student, "archivedAt">): boolean {
  if (student.archivedAt || !autoEligible(lesson)) return false;
  // A group lesson becomes each child's own; theirs go out, not it.
  if (lesson.kind === "group") return false;
  const homework = lesson.homework;
  if (homework?.sentAt || homework?.takenBackAt || homework?.answers || homeworkDone(homework)) return false;
  // Extra homework is built from the tutor's request; a lesson from its summary,
  // which is only written once the debrief is in - or once the tutor has gone
  // on without one, when there is a recording to write it from (F10-T03).
  return (
    lesson.kind === "practice" ||
    Boolean(lesson.summary) ||
    lesson.debrief.length > 0 ||
    (Boolean(lesson.debriefSkipped) && lesson.transcript.length > 0)
  );
}

/** Whether this lesson's homework is the server's to make AND send now. */
export function autoApplies(lesson: Lesson, student: Pick<Student, "archivedAt">): boolean {
  return buildApplies(lesson, student) && sendsItself(lesson);
}

/**
 * Summary, games, send - whichever are still missing. Safe to call any number
 * of times: it joins a run in progress, and does nothing once it has gone out.
 */
export function runAutoHomework(id: string): Promise<Outcome<Homework | undefined>> {
  return once(`auto:${id}`, () => pipeline(id));
}

async function pipeline(id: string, retried = false): Promise<Outcome<Homework | undefined>> {
  let lesson = await getLesson(id);
  const student = lesson ? await getStudent(lesson.studentId) : null;
  if (!lesson || !student) return fail("No such lesson.", 404);
  // F17-T05: the lesson's own tenant, verified when the job executes. Off by
  // default, so the pipeline runs exactly as before while AGENCY_TENANTS is off.
  if (!(await backgroundRecordOpen(student.tutorId))) return fail("No such lesson.", 404);
  if (!buildApplies(lesson, student)) return { ok: true, value: lesson.homework };
  // Snapshotted at the top of this run (H184): a second debrief save while
  // this run is still on the model joins this same dedup'd job rather than
  // starting its own, so this run alone is responsible for noticing it and
  // picking it up - never silently finishing on what the first save saw.
  const debriefAt = lesson.debriefAt;
  const supersededByNewerDebrief = async (): Promise<boolean> => {
    const fresh = await getLesson(id);
    return Boolean(fresh && fresh.studentId === student.id && fresh.debriefAt !== debriefAt);
  };
  // Whose the calls below are. Extra homework is told apart from a lesson's
  // own: it is priced as a thing of its own.
  const who = { lessonId: id, studentId: student.id, tutorId: student.tutorId };
  const games = lesson.kind === "practice" ? "extra_homework" : "lesson_homework";

  const failed = async (error: string, status: number) => {
    console.error(`[auto] lesson ${id}: ${error}`);
    await updateLesson(id, (current) =>
      current.homework?.sentAt ? null : { autoFailed: { at: new Date().toISOString(), error } },
    );
    return fail(error, status);
  };

  // H184 follow-up: a debrief edit that lands AFTER the summary was saved
  // but BEFORE (or during) the games build leaves a summary written from an
  // older debrief than the one now on the lesson. buildGames has nothing of
  // its own to notice this - it only guards against the lesson being
  // answered, sent or moved to another child, the same as every other save
  // here - so without this it would quietly build games from that stale
  // summary; the blocks below would then see a summary and exercises that
  // already exist and skip rebuilding either, and the retry this run takes
  // for the edit (supersededByNewerDebrief, below) would just re-check the
  // send lock and ship the stale games once debriefAt catches up. Clearing
  // both under the lock - guarded exactly like buildApplies already is -
  // makes "exists" mean "built from the debrief now on record," so the two
  // blocks below rebuild both instead of skipping past them.
  if (lesson.summary && summaryBehindDebrief(lesson) && lesson.kind !== "practice") {
    const cleared = await updateLesson(id, (current) => {
      if (
        current.studentId !== student.id ||
        current.homework?.sentAt ||
        current.homework?.answers ||
        !summaryBehindDebrief(current)
      ) {
        return null;
      }
      return {
        summary: undefined,
        homework: current.homework && {
          ...current.homework,
          exercises: undefined,
          builtAt: undefined,
          qualityNotes: undefined,
          read: undefined,
        },
      };
    });
    // "Leave it alone" still hands back the record unchanged, not null - a
    // summary still present here is what actually shows the clear declined
    // (sent, answered or moved meanwhile), not cleared?.summary by itself.
    if (cleared && !cleared.summary) lesson = cleared;
  }

  if (!lesson.summary && lesson.kind !== "practice") {
    const current = lesson;
    const written = await withUsage({ purpose: "lesson_summary", ...who }, () => summarizeOnce(id, current, student));
    if (!written.ok) return failed(written.error, written.status);
    // updateLesson's own "leave it alone" convention hands back the record
    // UNCHANGED, not null, when writeSummary's guard declines to save - so a
    // summary still missing here (it was missing going into this block) is
    // what actually proves the save was discarded, not written.value itself.
    if (!written.value?.summary) {
      // Discarded by writeSummary's own debriefAt guard, not a real move to
      // another child: the edit that caused this is still unprocessed, so
      // pick it up once from a fresh read rather than reporting a failure.
      if (!retried && (await supersededByNewerDebrief())) return pipeline(id, true);
      return fail("This lesson changed in the meantime.", 409);
    }
    lesson = written.value;
  }

  // A programme item is built with its lesson, from its card, and checked
  // there; a lesson's own games could not stand in for it.
  if (lesson.module && !lesson.homework?.exercises?.length) {
    return failed("This item was not built. Build it again from the student's page.", 409);
  }
  if (!lesson.homework?.exercises?.length) {
    const current = lesson;
    const built = await withUsage({ purpose: games, ...who }, () => buildGamesOnce(id, current, student));
    if (!built.ok) return failed(built.error, built.status);
  }

  let problem: { error: string; status: number } | null = null;
  // Read again, not the snapshot from the top of this run: the model calls
  // above take real time, and consent or archiving can change while they run.
  const sendingTo = (await getStudent(student.id)) ?? student;
  const characterOpen = lesson.planCard?.characterId ? await characterOpenTo(sendingTo.tutorId) : true;
  const sent = await updateLesson(id, (current) => {
    // Decided again under the lock: the tutor may have sent, taken back or
    // moved it while the model was working - or (H184) corrected the debrief,
    // in which case what was just built must not go out under the new one.
    if (current.studentId !== student.id || current.debriefAt !== debriefAt || !autoApplies(current, sendingTo)) {
      return null;
    }
    const result = markSent(current, sendingTo, characterOpen);
    if ("error" in result) {
      problem = result;
      return null;
    }
    return { homework: result.homework, autoFailed: undefined };
  });
  if (problem) {
    const { error, status } = problem;
    return failed(error, status);
  }
  // Same "leave it alone" convention: sent comes back as the record
  // UNCHANGED, not null, when the lock-time guard declines - so still
  // missing sentAt is what shows this run's send did not go through.
  if (!sent?.homework?.sentAt && !retried && (await supersededByNewerDebrief())) return pipeline(id, true);
  if (sent?.homework?.sentAt) console.log(`[auto] lesson ${id}: homework sent`);
  return { ok: true, value: (sent ?? (await getLesson(id)))?.homework };
}

/**
 * Run the pipeline for these lessons once the response has gone. The tutor's
 * request returns straight away; the work goes on even if they lock the phone.
 * One after another, so a group of three is not three model calls at once.
 */
export function autoHomeworkAfter(...ids: string[]): void {
  if (!ids.length) return;
  after(async () => {
    for (const id of ids) {
      await runAutoHomework(id).catch((e) => console.error(`[auto] lesson ${id}:`, e));
    }
  });
}
