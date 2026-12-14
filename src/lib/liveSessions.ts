import { randomUUID } from "crypto";
import { z } from "zod";
import { checksOf } from "./deckLive";
import { liveWriteFor, recordAnswer } from "./live";
import {
  advance,
  admit,
  answerGuard,
  close,
  hide,
  isOpen,
  join,
  keepResult,
  makeJoinCode,
  newSession,
  readingsOf,
  removeMember,
  reveal,
  stateFor,
  type AnswerRefusal,
  type JoinRefusal,
  type LiveSession,
  type SessionMember,
  type SessionMode,
  type SessionReadings,
} from "./liveSession";
import { applyMemoryWrite, tutorActor } from "./memoryPolicy";
import { updateCard } from "./plans";
import {
  createLiveSessionRecord,
  getGroup,
  getLesson,
  getLiveSessionRecord,
  getPlan,
  getStudent,
  getStudentByKey,
  listLiveSessionRecords,
  updateLiveSessionRecord,
  updateStudent,
} from "./store";
import { learningCoreOpenTo } from "./tutorList";
import { LIVE_UNMARKED, type Exercise, type Lesson, type LessonPlan, type LiveCheck, type LiveResult, type PlanCard } from "./types";

/**
 * Live lesson sessions, wired to the store (F05-T03 slice 2). The rules are
 * in liveSession.ts; this file is the only place a session record is read
 * and written, and every change goes through the store's per-record lock.
 *
 * What is kept where:
 * - the session (who may join, who was admitted, which check is current,
 *   and the revision child devices poll) is its own JSON record;
 * - the answers stay on the lesson card (`PlanCard.live`), marked by the
 *   same live.ts/marking.ts code as before. A session does not keep a second
 *   copy of a child's answers, and the child's polling payload never sees
 *   any of them.
 *
 * Nothing here calls a model: marking is local, and the learning-profile
 * write is the same deterministic liveWriteFor the deck route already uses.
 */

export type LiveRefusal = { ok: false; status: number; error: string };
export type Outcome<T> = ({ ok: true } & T) | LiveRefusal;

const refuse = (status: number, error: string): LiveRefusal => ({ ok: false, status, error });

// ---------------------------------------------------------------------------
// Records
// ---------------------------------------------------------------------------

/** The session, or null. */
export function getLiveSession(id: string): Promise<LiveSession | null> {
  return getLiveSessionRecord(id);
}

/** Change a session under the store's lock; null when it no longer exists. */
export function updateLiveSession(
  id: string,
  change: Partial<LiveSession> | ((current: LiveSession) => Partial<LiveSession> | null),
): Promise<LiveSession | null> {
  return updateLiveSessionRecord(id, change);
}

/** A tutor's sessions, newest first. */
export function listLiveSessions(tutorId: string): Promise<LiveSession[]> {
  return listLiveSessionRecords(tutorId);
}

/** Whether this child belongs in this lesson (a one-to-one lesson, or a group one). */
export function studentInLesson(lesson: Pick<Lesson, "studentId" | "groupStudentIds">, studentId: string): boolean {
  return lesson.studentId === studentId || (lesson.groupStudentIds ?? []).includes(studentId);
}

/**
 * Open a session for one of the tutor's lessons. Ownership is checked here
 * as well as in the route, so no caller can open one on another tutor's
 * lesson. The code expires with the session (SESSION_TTL_MS).
 */
export async function openSession(
  tutorId: string,
  lessonId: string,
  opts: { mode?: SessionMode; admission?: "code" | "admit"; now?: string } = {},
): Promise<Outcome<{ session: LiveSession }>> {
  const lesson = await getLesson(lessonId);
  if (!lesson) return refuse(404, "No such lesson.");
  const owner = await lessonOwner(lesson);
  if (!owner || owner !== tutorId) return refuse(404, "No such lesson.");
  const session = newSession({
    id: randomUUID(),
    lessonId,
    tutorId,
    ...(opts.mode && { mode: opts.mode }),
    ...(opts.admission && { admission: opts.admission }),
    ...(opts.now && { now: opts.now }),
    code: makeJoinCode(),
  });
  await createLiveSessionRecord(session);
  return { ok: true, session };
}

/** The tutor a lesson's child belongs to. */
async function lessonOwner(lesson: Lesson): Promise<string | null> {
  const child = await getStudent(lesson.studentId);
  return child?.tutorId ?? null;
}

// ---------------------------------------------------------------------------
// Joining and admission
// ---------------------------------------------------------------------------

const joinRefusal = (reason: JoinRefusal): LiveRefusal => {
  switch (reason) {
    case "closed":
      return refuse(409, "This lesson has ended.");
    case "expired":
      return refuse(410, "This lesson link has expired. Ask your tutor for a new one.");
    case "tutor_device":
      return refuse(409, "This lesson runs on your tutor's device.");
    case "wrong_code":
      return refuse(403, "That code is not right.");
    case "not_in_lesson":
      return refuse(403, "This live lesson is not for you.");
    case "full":
      return refuse(409, "This live lesson is full.");
    default:
      return refuse(409, "You cannot join this lesson now.");
  }
};

/**
 * A child joins with their own link (which says who they are) and the short
 * code (which says which session). Re-reading and re-writing inside the lock
 * means two taps cannot add the child twice or lose the tutor's admission.
 */
export async function joinSession(
  id: string,
  key: string,
  code: string,
  now?: string,
): Promise<Outcome<{ session: LiveSession; member: SessionMember }>> {
  const existing = await getLiveSession(id);
  if (!existing) return refuse(404, "No such lesson.");
  // Closed or expired is answered first, so a late arrival is told the session
  // is over rather than something about who belongs in it.
  if (existing.status === "closed") return joinRefusal("closed");
  if ((now ?? new Date().toISOString()) >= existing.expiresAt) return joinRefusal("expired");
  const student = await getStudentByKey("studentKey", key);
  if (!student) return refuse(404, "No such lesson.");
  const lesson = await getLesson(existing.lessonId);
  if (!lesson || !studentInLesson(lesson, student.id)) return refuse(403, "This live lesson is not for you.");

  let outcome: ReturnType<typeof join> | undefined;
  const updated = await updateLiveSession(id, (current) => {
    outcome = join(current, { studentId: student.id, code, inLesson: true, ...(now && { now }) });
    if (!outcome.ok) return null;
    if (outcome.session === current) return null;
    // A join is news to the tutor's roster and the other devices, so it moves
    // the revision even though the pure join() leaves it alone.
    return { members: outcome.session.members, rev: current.rev + 1 };
  });
  if (!outcome) return refuse(404, "No such lesson.");
  if (!outcome.ok) return joinRefusal(outcome.reason);
  return { ok: true, session: updated ?? existing, member: outcome.member };
}

/** Let a waiting child in. The tutor's route owns the session before calling. */
export async function admitStudent(id: string, studentId: string): Promise<Outcome<{ session: LiveSession }>> {
  const existing = await getLiveSession(id);
  if (!existing) return refuse(404, "No such lesson.");
  let refusal: LiveRefusal | null = null;
  const updated = await updateLiveSession(id, (current) => {
    if (current.status === "closed") {
      refusal = refuse(409, "This lesson has ended.");
      return null;
    }
    const member = current.members.find((m) => m.studentId === studentId && !m.leftAt);
    if (!member) {
      refusal = refuse(404, "That child is not waiting in this lesson.");
      return null;
    }
    if (member.admittedAt) return null;
    const next = admit(current, studentId);
    return { members: next.members, rev: next.rev };
  });
  if (refusal) return refusal;
  if (!updated) return refuse(404, "No such lesson.");
  return { ok: true, session: updated };
}

/** A child left, or the tutor removed them; the attendance record stays. */
export async function removeStudent(id: string, studentId: string): Promise<Outcome<{ session: LiveSession }>> {
  const existing = await getLiveSession(id);
  if (!existing) return refuse(404, "No such lesson.");
  let refusal: LiveRefusal | null = null;
  const updated = await updateLiveSession(id, (current) => {
    if (current.status === "closed") {
      refusal = refuse(409, "This lesson has ended.");
      return null;
    }
    const member = current.members.find((m) => m.studentId === studentId && !m.leftAt);
    if (!member) {
      refusal = refuse(404, "That child is not in this lesson.");
      return null;
    }
    const next = removeMember(current, studentId);
    return { members: next.members, rev: next.rev };
  });
  if (refusal) return refusal;
  if (!updated) return refuse(404, "No such lesson.");
  return { ok: true, session: updated };
}

// ---------------------------------------------------------------------------
// The check in front of the class, and the end
// ---------------------------------------------------------------------------

/**
 * Put one check in front of the class. The check has to be on the lesson's
 * own plan card: a tutor cannot advance a session to somebody else's
 * activity, and a child device will only ever be offered this one.
 */
export async function advanceCheck(id: string, checkId: string): Promise<Outcome<{ session: LiveSession }>> {
  const session = await getLiveSession(id);
  if (!session) return refuse(404, "No such lesson.");
  const card = await lessonCard(session);
  if (!card) return refuse(409, "This lesson has no activity to show.");
  if (!checksOf(card.card.materials?.slides ?? []).has(checkId)) {
    return refuse(400, "That activity is not in this lesson.");
  }
  let refusal: LiveRefusal | null = null;
  const updated = await updateLiveSession(id, (current) => {
    if (!isOpen(current)) {
      refusal = refuse(409, "This lesson has ended.");
      return null;
    }
    const next = advance(current, checkId);
    // Advancing is also the end of any reveal; write the cleared fields too.
    return {
      currentCheckId: next.currentCheckId,
      revealedCheckId: next.revealedCheckId,
      revealedAt: next.revealedAt,
      rev: next.rev,
    };
  });
  if (refusal) return refusal;
  if (!updated) return refuse(404, "No such lesson.");
  return { ok: true, session: updated };
}

/**
 * Show the answer to the check in front of the class (F05 safeguard A). There
 * is no checkId in the request on purpose: only the current check can be
 * revealed, so a page cannot reach back to an earlier question. Advancing
 * clears the reveal on the session record itself.
 */
export async function revealCurrent(id: string): Promise<Outcome<{ session: LiveSession }>> {
  const existing = await getLiveSession(id);
  if (!existing) return refuse(404, "No such lesson.");
  let refusal: LiveRefusal | null = null;
  const updated = await updateLiveSession(id, (current) => {
    if (!isOpen(current)) {
      refusal = refuse(409, "This lesson has ended.");
      return null;
    }
    if (!current.currentCheckId) {
      refusal = refuse(409, "There is no activity to reveal yet.");
      return null;
    }
    const next = reveal(current);
    if (next === current) return null;
    return { revealedCheckId: next.revealedCheckId, revealedAt: next.revealedAt, rev: next.rev };
  });
  if (refusal) return refusal;
  return { ok: true, session: updated ?? existing };
}

/** Hide a revealed answer again. Harmless when nothing is revealed. */
export async function hideReveal(id: string): Promise<Outcome<{ session: LiveSession }>> {
  const existing = await getLiveSession(id);
  if (!existing) return refuse(404, "No such lesson.");
  const updated = await updateLiveSession(id, (current) => {
    const next = hide(current);
    if (next === current) return null;
    return { revealedCheckId: undefined, revealedAt: undefined, rev: next.rev };
  });
  return { ok: true, session: updated ?? existing };
}

export async function closeSession(id: string): Promise<Outcome<{ session: LiveSession }>> {
  const existing = await getLiveSession(id);
  if (!existing) return refuse(404, "No such lesson.");
  const updated = await updateLiveSession(id, (current) => {
    if (current.status === "closed") return null;
    const next = close(current);
    return { status: next.status, closedAt: next.closedAt, rev: next.rev };
  });
  return { ok: true, session: updated ?? existing };
}

// ---------------------------------------------------------------------------
// Answers
// ---------------------------------------------------------------------------

/** What a child device may post. No studentId and no right: both are the server's. */
export const SessionAnswerIn = z
  .object({
    /** Made by the browser, unique per answer: a resend of it is the same answer. */
    id: z.string().min(8).max(80).regex(/^[\w-]+$/),
    checkId: z.string().min(1).max(80),
    round: z.number().int().min(0).max(200),
    reply: z.union([z.number().int().min(0).max(50), z.boolean(), z.array(z.string().max(200)).max(30)]).optional(),
    assistance: z.enum(["independent", "assisted", "unknown"]).default("unknown"),
    play: z.number().int().min(1).max(1000).optional(),
    outcome: z.enum(LIVE_UNMARKED).optional(),
  })
  .strip();
export type SessionAnswerInput = z.infer<typeof SessionAnswerIn>;

function answerRefusal(reason: AnswerRefusal): LiveRefusal {
  switch (reason) {
    case "closed":
      return refuse(409, "This lesson has ended.");
    case "expired":
      return refuse(410, "This lesson link has expired.");
    case "tutor_device":
      return refuse(409, "This lesson runs on your tutor's device.");
    case "not_joined":
      return refuse(403, "Join the lesson before answering.");
    case "not_admitted":
      return refuse(403, "Wait until your tutor lets you in.");
    case "no_check":
      return refuse(409, "There is no activity to answer yet.");
    case "wrong_check":
      return refuse(409, "That activity is not in front of the class.");
  }
}

/**
 * One answer from one child. Authorised by their own link, admitted by the
 * tutor, and only for the check in front of the class. The verdict is made
 * here from the card's activity (recordAnswer/markRound) - a `right` sent by
 * the page is ignored because the schema drops it. The result id is the
 * idempotency key: the same id twice is one answer, with the first verdict.
 */
export async function submitAnswer(
  id: string,
  key: string,
  input: SessionAnswerInput,
): Promise<Outcome<{ result: LiveResult; duplicate: boolean; reveal: boolean }>> {
  const session = await getLiveSession(id);
  if (!session) return refuse(404, "No such lesson.");
  const student = await getStudentByKey("studentKey", key);
  if (!student) return refuse(404, "No such lesson.");

  const guard = answerGuard(session, student.id, { checkId: input.checkId });
  if (!guard.ok) return answerRefusal(guard.reason);

  const found = await lessonCard(session);
  if (!found) return refuse(409, "This lesson has no activity to mark.");
  const { plan, card } = found;
  const check = checksOf(card.materials?.slides ?? []).get(input.checkId);
  if (!check) return refuse(409, "That activity is not in this lesson.");
  const learners = await learnerIds(plan);
  if (!learners.includes(student.id)) return refuse(403, "This live lesson is not for you.");

  const now = new Date().toISOString();
  let refusal: LiveRefusal | null = null;
  let duplicate: LiveResult | undefined;

  const updated = await updateCard(plan.id, card.id, (current) => {
    const live = current.live ?? [];
    const seen = live.find((r) => r.id === input.id);
    if (seen) {
      duplicate = seen;
      return null;
    }
    const recorded = recordAnswer(
      current,
      {
        id: input.id,
        checkId: check.id,
        checkVersion: check.version,
        // The link already says who this is; naming them keeps the readings
        // and the evidence per child instead of crediting the class.
        studentId: student.id,
        round: input.round,
        ...(input.reply !== undefined && { reply: input.reply }),
        assistance: input.assistance,
        ...(input.play !== undefined && { play: input.play }),
        ...(input.outcome !== undefined && { outcome: input.outcome }),
      },
      { learners, now },
    );
    if (!recorded.ok) {
      refusal = refuse(recorded.status, recorded.error);
      return null;
    }
    if (recorded.duplicate) {
      duplicate = recorded.result;
      return null;
    }
    // keepResult is the one rule for "the same id is the same answer": the
    // page's retry can never put a second copy on the card.
    return { live: keepResult(live, recorded.result), updatedAt: current.updatedAt };
  });
  if (refusal) return refusal;
  if (!updated) return refuse(409, "This lesson has no activity to mark.");

  // A "check" is an independent answer: the child is told nothing until the
  // tutor says (F05 safeguard A). Practice games may answer right away.
  const reveal = check.mode !== "check";
  if (duplicate) {
    return { ok: true, result: duplicate, duplicate: true, reveal };
  }

  const result = (updated.card.live ?? []).find((r) => r.id === input.id);
  if (!result) return refuse(409, "The answer could not be kept.");

  // The same evidence write the deck route makes, from the saved card. A
  // failure here must not lose the answer: it stays on the card either way.
  try {
    if (await learningCoreOpenTo(session.tutorId)) {
      const write = liveWriteFor(plan.id, updated.card, check.id, student.id);
      if (write) {
        await updateStudent(student.id, (current) => applyMemoryWrite(current, write, tutorActor({ id: session.tutorId, role: "tutor" })).patch);
      }
    }
  } catch (e) {
    console.error("[live] evidence", e);
  }

  return { ok: true, result, duplicate: false, reveal };
}

// ---------------------------------------------------------------------------
// What the child's page may draw
// ---------------------------------------------------------------------------

export type ChildRound = {
  /** The sentence, meaning or question, worded for the child. */
  prompt?: string;
  /** Pick-one options. */
  options?: string[];
  /** build/order: the pieces, shuffled, never in the right order. */
  words?: string[];
  /** catch: the word to keep or send away. */
  word?: string;
};

export type ChildCheck = {
  id: string;
  kind: "choose" | "words" | "build" | "catch" | "questions" | "order";
  title: string;
  rule?: string;
  rounds: ChildRound[];
};

/**
 * The current check's questions, stripped for a child's browser: no `answer`,
 * no `why`, no `keep`/`best`, and build/order pieces are shuffled. The server
 * still marks from the card, so nothing here is trusted back. The page is
 * handed these once (it is the child's own lesson), while the polling payload
 * carries only the check id.
 */
export function childChecksOf(card: Pick<PlanCard, "materials">): ChildCheck[] {
  const out: ChildCheck[] = [];
  for (const check of checksOf(card.materials?.slides ?? []).values()) {
    const exercise = check.exercise;
    const kind = exercise.kind;
    if (!(["choose", "words", "build", "catch", "questions", "order"] as readonly string[]).includes(kind)) continue;
    out.push({
      id: check.id,
      kind: kind as ChildCheck["kind"],
      title: exercise.title,
      ...(exercise.kind === "catch" && { rule: exercise.rule }),
      rounds: childRounds(exercise),
    });
  }
  return out;
}

/** The pieces one exercise may show a child, without its answers. */
function childRounds(exercise: Exercise): ChildRound[] {
  switch (exercise.kind) {
    case "choose":
      return exercise.rounds.map((r) => ({ prompt: r.sentence, options: [...r.options] }));
    case "words":
      return exercise.rounds.map((r) => ({ prompt: r.meaning, options: [...r.options] }));
    case "questions":
      return exercise.rounds.map((r) => ({ prompt: r.question, options: [...r.options] }));
    case "build":
      return exercise.rounds.map((r) => ({ words: shuffled(r.answer) }));
    case "order":
      return exercise.rounds.map((r) => ({ words: shuffled(r.events) }));
    case "catch":
      return exercise.rounds.map((r) => ({ word: r.word }));
    default:
      return [];
  }
}

/** Fisher-Yates: the pieces a child drags into order are not handed in order. */
function shuffled<T>(items: T[]): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** The lesson's own plan card, or null. Never another tutor's plan. */
async function lessonCard(
  session: Pick<LiveSession, "lessonId" | "tutorId">,
): Promise<{ lesson: Lesson; plan: LessonPlan; card: PlanCard } | null> {
  const lesson = await getLesson(session.lessonId);
  if (!lesson?.planCard) return null;
  const plan = await getPlan(lesson.planCard.planId);
  if (!plan || plan.tutorId !== session.tutorId) return null;
  const card = plan.cards.find((c) => c.id === lesson.planCard?.cardId);
  return card ? { lesson, plan, card } : null;
}

/** The check in front of the class, or null; used only to word a reveal. */
async function currentCheck(session: LiveSession): Promise<LiveCheck | null> {
  if (!session.currentCheckId || session.revealedCheckId !== session.currentCheckId) return null;
  const found = await lessonCard(session);
  if (!found) return null;
  return checksOf(found.card.materials?.slides ?? []).get(session.currentCheckId) ?? null;
}

/**
 * The four readings for the tutor's view (F05-T03): per child, from the
 * answers already saved on the lesson card. Attendance and access are the
 * session's; participation and performance are the card's live results. No
 * total, no score, and nothing about a child who is not in this session.
 */
export async function sessionReadings(session: LiveSession): Promise<SessionReadings> {
  const found = await lessonCard(session);
  return readingsOf(session, found?.card.live ?? []);
}

/** The children a plan is for, as recordAnswer needs them. */
async function learnerIds(plan: { studentId?: string; groupId?: string }): Promise<string[]> {
  if (plan.studentId) return [plan.studentId];
  if (!plan.groupId) return [];
  const group = await getGroup(plan.groupId);
  return group?.studentIds ?? [];
}

/**
 * What a child's device is allowed to know. Used by the state and join
 * routes. The card is read only when a reveal is actually in force, so an
 * ordinary poll stays one record read.
 */
export async function childState(session: LiveSession, studentId: string) {
  const check = await currentCheck(session);
  return stateFor(session, studentId, new Date().toISOString(), check);
}
