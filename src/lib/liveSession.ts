import type { Exercise, LiveCheck, LiveResult } from "./types";

/**
 * A live lesson session (F05-T03): who may take part, which check is in front
 * of the class, and the four readings that must never be mixed up. Pure and
 * store-free, so the rules can be held to their word in
 * `scripts/liveSession.test.mjs`; the record itself lives in data/ and the
 * polling routes are slice 2.
 *
 * The design is ARCH-F05 (Engineering Reports, 8 Dec 2026), confirmed by
 * Alibi: a session is opened by the tutor for one lesson, a child joins from
 * their existing secure link with a short code, and the tutor admits them
 * unless the session is code-only. Only the current check can be answered;
 * nobody's answer is ever handed to a peer.
 */

/** How long a session stays joinable after it opens. */
export const SESSION_TTL_MS = 3 * 60 * 60 * 1000;

/** A classroom, not a stadium. */
export const MEMBER_MAX = 40;

/** No 0/O/1/I: a code a child reads off a screen or a board. */
const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
export const CODE_LENGTH = 6;

/** Which device carries the child's screen. */
export type SessionMode = "tutor_device" | "shared_device" | "student_devices";

export type SessionStatus = "open" | "closed";

export type SessionMember = {
  studentId: string;
  joinedAt: string;
  /** Set when the tutor let them in, or on join when the session is code-only. */
  admittedAt?: string;
  /** Set when they left or were removed; the record stays for attendance. */
  leftAt?: string;
};

export type LiveSession = {
  id: string;
  lessonId: string;
  tutorId: string;
  mode: SessionMode;
  /** Short and expiring; useless on its own without a child's own link. */
  joinCode: string;
  status: SessionStatus;
  openedAt: string;
  /** Where `isOpen` stops saying yes. */
  expiresAt: string;
  closedAt?: string;
  /** "code" lets a child in on the code alone; "admit" waits for the tutor. */
  admission: "code" | "admit";
  /** The one check a student device may answer right now. */
  currentCheckId?: string;
  /**
   * The current check whose answer the tutor has shown on purpose (safeguard
   * A). Set only by reveal(); cleared by hide() and by advancing.
   */
  revealedCheckId?: string;
  revealedAt?: string;
  /** Bumped on every change a student device has to notice. */
  rev: number;
  members: SessionMember[];
};

export type NewSessionInput = {
  id: string;
  lessonId: string;
  tutorId: string;
  mode?: SessionMode;
  admission?: "code" | "admit";
  code?: string;
  now?: string;
  ttlMs?: number;
};

export function makeJoinCode(random: () => number = Math.random): string {
  let out = "";
  for (let i = 0; i < CODE_LENGTH; i++) {
    // `Math.random` is never exactly 1; the modulo keeps the alphabet uniform enough for a code.
    const n = Math.floor(random() * ALPHABET.length) % ALPHABET.length;
    out += ALPHABET[n];
  }
  return out;
}

/** A session, open and empty, with its code and its own expiry. */
export function newSession(input: NewSessionInput): LiveSession {
  const now = input.now ?? new Date().toISOString();
  const ttl = input.ttlMs ?? SESSION_TTL_MS;
  return {
    id: input.id,
    lessonId: input.lessonId,
    tutorId: input.tutorId,
    mode: input.mode ?? "student_devices",
    joinCode: input.code ?? makeJoinCode(),
    status: "open",
    openedAt: now,
    expiresAt: new Date(new Date(now).getTime() + ttl).toISOString(),
    admission: input.admission ?? "admit",
    rev: 0,
    members: [],
  };
}

/** Open means open: not closed, not expired. */
export function isOpen(session: Pick<LiveSession, "status" | "expiresAt">, now = new Date().toISOString()): boolean {
  return session.status === "open" && now < session.expiresAt;
}

/** The children in the room now: joined, not left, and let in. */
export function admittedMembers(session: Pick<LiveSession, "members">): SessionMember[] {
  return session.members.filter((m) => !m.leftAt && m.admittedAt);
}

/** The children who turned up at all, for attendance. */
export function joinedMembers(session: Pick<LiveSession, "members">): SessionMember[] {
  return session.members.filter((m) => !m.leftAt);
}

export type JoinRefusal = "closed" | "expired" | "tutor_device" | "wrong_code" | "not_in_lesson" | "full" | "left";
export type JoinResult = { ok: true; session: LiveSession; member: SessionMember } | { ok: false; reason: JoinRefusal };

/**
 * A child joins: their own link says who they are, the code says which
 * session, and the lesson says whether they belong in it. The code alone is
 * never enough, and a child from another lesson is refused by name. A
 * tutor-device session takes no child devices at all, so the mode is refused
 * before the code is even looked at.
 */
export function join(
  session: LiveSession,
  input: { studentId: string; code: string; inLesson: boolean; now?: string },
): JoinResult {
  const now = input.now ?? new Date().toISOString();
  if (session.status === "closed") return { ok: false, reason: "closed" };
  if (now >= session.expiresAt) return { ok: false, reason: "expired" };
  if (session.mode === "tutor_device") return { ok: false, reason: "tutor_device" };
  if (input.code.trim().toUpperCase() !== session.joinCode) return { ok: false, reason: "wrong_code" };
  if (!input.inLesson) return { ok: false, reason: "not_in_lesson" };

  const existing = session.members.find((m) => m.studentId === input.studentId);
  if (existing && !existing.leftAt) {
    // A second tap is not a second child: hand back the same membership.
    return { ok: true, session, member: existing };
  }
  if (existing?.leftAt) {
    // Coming back after leaving keeps the record; it is not a new arrival.
    const back: SessionMember = Object.fromEntries(
      Object.entries({ ...existing, leftAt: undefined }).filter(([, v]) => v !== undefined),
    ) as SessionMember;
    const members = session.members.map((m) => (m.studentId === input.studentId ? back : m));
    return { ok: true, session: { ...session, members }, member: back };
  }
  if (session.members.filter((m) => !m.leftAt).length >= MEMBER_MAX) return { ok: false, reason: "full" };

  const member: SessionMember = {
    studentId: input.studentId,
    joinedAt: now,
    ...(session.admission === "code" && { admittedAt: now }),
  };
  return { ok: true, session: { ...session, members: [...session.members, member] }, member };
}

/** The tutor lets a waiting child in; a code-only session needs no admission. */
export function admit(session: LiveSession, studentId: string, now = new Date().toISOString()): LiveSession {
  return {
    ...session,
    members: session.members.map((m) =>
      m.studentId === studentId && !m.leftAt && !m.admittedAt ? { ...m, admittedAt: now } : m,
    ),
    rev: session.rev + 1,
  };
}

/** A child leaves, or the tutor removes them; either way the record stays. */
export function removeMember(session: LiveSession, studentId: string, now = new Date().toISOString()): LiveSession {
  return {
    ...session,
    members: session.members.map((m) => (m.studentId === studentId && !m.leftAt ? { ...m, leftAt: now } : m)),
    rev: session.rev + 1,
  };
}

/** Put one check in front of the class. Moving on is also the end of any reveal. */
export function advance(session: LiveSession, checkId: string | undefined): LiveSession {
  const next: LiveSession = { ...session, currentCheckId: checkId, rev: session.rev + 1 };
  // Moving on hides the old answer: the reveal belongs to one check, never the next.
  delete next.revealedCheckId;
  delete next.revealedAt;
  return next;
}

/**
 * The tutor shows the current check's answer on purpose (F05 safeguard A).
 * Revealing is per current check: with nothing in front of the class there is
 * nothing to reveal, and a closed session has nothing to show.
 */
export function reveal(session: LiveSession, now = new Date().toISOString()): LiveSession {
  if (!session.currentCheckId || !isOpen(session, now)) return session;
  return { ...session, revealedCheckId: session.currentCheckId, revealedAt: now, rev: session.rev + 1 };
}

/** Hide a revealed answer again; harmless when nothing is revealed. */
export function hide(session: LiveSession): LiveSession {
  if (!session.revealedCheckId && !session.revealedAt) return session;
  const next: LiveSession = { ...session, rev: session.rev + 1 };
  delete next.revealedCheckId;
  delete next.revealedAt;
  return next;
}

export function close(session: LiveSession, now = new Date().toISOString()): LiveSession {
  return { ...session, status: "closed", closedAt: now, rev: session.rev + 1 };
}

export type AnswerRefusal = "closed" | "expired" | "tutor_device" | "not_joined" | "not_admitted" | "no_check" | "wrong_check";
export type AnswerGuard = { ok: true } | { ok: false; reason: AnswerRefusal };

/**
 * Whether this child may answer this check now. The check is part of the
 * guard, not advice: an answer to last week's question must not land in this
 * lesson's record. A tutor-device session has no child devices to answer from.
 */
export function answerGuard(
  session: LiveSession,
  studentId: string,
  input: { checkId: string; now?: string },
): AnswerGuard {
  const now = input.now ?? new Date().toISOString();
  if (session.status === "closed") return { ok: false, reason: "closed" };
  if (now >= session.expiresAt) return { ok: false, reason: "expired" };
  if (session.mode === "tutor_device") return { ok: false, reason: "tutor_device" };
  const member = session.members.find((m) => m.studentId === studentId && !m.leftAt);
  if (!member) return { ok: false, reason: "not_joined" };
  if (!member.admittedAt) return { ok: false, reason: "not_admitted" };
  if (!session.currentCheckId) return { ok: false, reason: "no_check" };
  if (session.currentCheckId !== input.checkId) return { ok: false, reason: "wrong_check" };
  return { ok: true };
}

/**
 * What one child's device is allowed to know: the current check, whether they
 * are in, and nothing about anybody else. No names, no answers, no peers.
 *
 * The one exception is deliberate: when the tutor has revealed the current
 * check, `reveal` carries that check's answer text so the child's screen can
 * show it. It is derived from the check on the server, never sent earlier,
 * and a stale reveal (for a check no longer in front of the class) stays out.
 */
export type StudentState = {
  rev: number;
  open: boolean;
  currentCheckId?: string;
  joined: boolean;
  admitted: boolean;
  /** Seconds until the session stops accepting joins. */
  expiresIn: number;
  /** Only while the current check is revealed and this child was let in. */
  reveal?: { checkId: string; answers: string[] };
};

/**
 * The answer a child would give for each round, worded for showing: the
 * option, the sentence, the events in order, keep/send-away. Practice hints
 * and `why` are not part of it.
 */
export function answerTexts(exercise: Exercise): string[] {
  switch (exercise.kind) {
    case "choose":
    case "words":
    case "questions":
      return exercise.rounds.map((r) => r.options[r.answer] ?? "");
    case "build":
      return exercise.rounds.map((r) => r.answer.join(" "));
    case "order":
      return exercise.rounds.map((r) => r.events.join(" → "));
    case "catch":
      return exercise.rounds.map((r) => (r.keep ? "Keep it" : "Send it away"));
    default:
      return [];
  }
}

export function stateFor(
  session: LiveSession,
  studentId: string,
  now = new Date().toISOString(),
  check?: LiveCheck | null,
): StudentState {
  const member = session.members.find((m) => m.studentId === studentId && !m.leftAt);
  const revealed =
    Boolean(member?.admittedAt) &&
    session.revealedCheckId !== undefined &&
    session.revealedCheckId === session.currentCheckId &&
    check?.id === session.currentCheckId;
  return {
    rev: session.rev,
    open: isOpen(session, now),
    ...(session.currentCheckId && { currentCheckId: session.currentCheckId }),
    joined: Boolean(member),
    admitted: Boolean(member?.admittedAt),
    expiresIn: Math.max(0, Math.round((new Date(session.expiresAt).getTime() - new Date(now).getTime()) / 1000)),
    ...(revealed && check && { reveal: { checkId: check.id, answers: answerTexts(check.exercise) } }),
  };
}

/**
 * The four readings, kept apart (F05-T03): who was present, who was let in,
 * who took part, how the work went. Never one number.
 */
export type SessionReadings = {
  attendance: { studentId: string; joinedAt: string; leftAt?: string }[];
  access: { studentId: string; admittedAt?: string; removed: boolean }[];
  participation: { studentId: string; answers: number; lastAt?: string }[];
  performance: { studentId: string; right: number; answered: number; notCounted: number }[];
};

export function readingsOf(session: LiveSession, results: LiveResult[] = []): SessionReadings {
  const of = (id: string) => results.filter((r) => r.studentId === id && !r.voidedAt);
  const attendance = session.members.map((m) => ({
    studentId: m.studentId,
    joinedAt: m.joinedAt,
    ...(m.leftAt && { leftAt: m.leftAt }),
  }));
  const access = session.members.map((m) => ({
    studentId: m.studentId,
    ...(m.admittedAt && { admittedAt: m.admittedAt }),
    removed: !m.admittedAt,
  }));
  const participation = session.members.map((m) => {
    const mine = of(m.studentId);
    return {
      studentId: m.studentId,
      answers: mine.length,
      ...(mine.length && { lastAt: mine.map((r) => r.at).sort().at(-1) }),
    };
  });
  const performance = session.members.map((m) => {
    const mine = of(m.studentId);
    // A skipped or assisted answer is kept but is not evidence of knowing it.
    const counted = mine.filter((r) => !r.skipped && r.attempt <= 1);
    return {
      studentId: m.studentId,
      right: counted.filter((r) => r.right).length,
      answered: counted.length,
      notCounted: mine.length - counted.length,
    };
  });
  return { attendance, access, participation, performance };
}

/** Keep an answer once. The browser makes the id; a retry is the same answer. */
export function keepResult(results: LiveResult[], incoming: LiveResult): LiveResult[] {
  return results.some((r) => r.id === incoming.id) ? results : [...results, incoming];
}
