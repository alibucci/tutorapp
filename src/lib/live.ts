import { z } from "zod";
import { checksOf } from "./deckLive";
import { markRound } from "./marking";
import type { MemoryWrite } from "./memoryPolicy";
import {
  LIVE_KINDS,
  LIVE_UNMARKED,
  type Assistance,
  type LiveCheck,
  type LiveResult,
  type LiveUnmarked,
  type PlanCard,
  type RoundReply,
} from "./types";

/**
 * Answers given on a lesson's check slides while it is taught (F05 LI-01,
 * LI-05, LI-06, LI-09, F05-T02/T04/T05). The deck posts each answer the tutor
 * taps; this file decides what is kept. Pure: the route reads and writes the
 * plan (store.ts, under its lock) and hands the card in.
 *
 * What is kept is what happened, never improved afterwards (safeguard B):
 * - the same answer sent twice (a network retry) is one answer: it has the
 *   id the browser made for it, and the second time gets the first verdict;
 * - another answer to the same round by the same child (or the class) is a
 *   new attempt, numbered here, never by the page;
 * - a replay after the tutor's Reset is marked with its `play`, and its
 *   answers are never first goes, because the first goes already happened;
 * - a tutor's correction never edits or deletes: the answer is struck out
 *   (voidedAt, with who and why) and, when it was the wrong child, a copy is
 *   added for the right one that names the original (correctionOf);
 * - "not observed" and "can't tell" are kept as what the tutor saw, never as
 *   wrong (safeguard D).
 *
 * Marking is markRound (marking.ts), the one shared with homework and Smart
 * Review: a live answer and a homework answer mean the same thing (LI-01).
 */

/** Answers kept per card, all checks together. Past this the card takes no more: a broken page cannot fill the plan. */
export const LIVE_KEPT = 1500;

/** "class" is the key of answers nobody was named for. */
const CLASS = "class";
const keyOf = (studentId?: string) => studentId ?? CLASS;

// ---------------------------------------------------------------------------
// What the deck may send
// ---------------------------------------------------------------------------

/** A reply as the live kinds send it: an option, a keep/send-away, words in order. */
const ReplyIn = z.union([
  z.number().int().min(0).max(50),
  z.boolean(),
  z.array(z.string().max(200)).max(30),
]);

/** One answer, as the deck posts it. Anything else in the body is dropped. */
export const AnswerIn = z
  .object({
    /** Made by the browser, unique per answer: a resend of it is the same answer. */
    id: z.string().min(8).max(80).regex(/^[\w-]+$/),
    checkId: z.string().min(1).max(80),
    checkVersion: z.number().int().min(0).max(1_000_000),
    round: z.number().int().min(0).max(200),
    reply: ReplyIn.optional(),
    /** The child the tutor named; absent or null: the class. */
    studentId: z.string().min(1).max(80).nullable().optional(),
    assistance: z.enum(["independent", "assisted", "unknown"]).default("unknown"),
    /** Which run of the check (1, then 2 after Reset...). */
    play: z.number().int().min(1).max(1000).optional(),
    /** Instead of an answer: what the tutor saw. */
    outcome: z.enum(LIVE_UNMARKED).optional(),
    /** The page's own count, for its display only: the attempt kept is worked out here. */
    attempt: z.number().int().min(0).max(1000).optional(),
  })
  .strip();
export type AnswerInput = z.infer<typeof AnswerIn>;

/** A tutor's correction of an answer already kept. */
export const FixIn = z.discriminatedUnion("action", [
  z.object({ action: z.literal("void"), resultId: z.string().min(1).max(80), reason: z.string().trim().max(300).optional() }),
  z.object({
    action: z.literal("reattribute"),
    resultId: z.string().min(1).max(80),
    /** The child it really was; null: the class (nobody in particular). */
    studentId: z.string().min(1).max(80).nullable(),
  }),
]);
export type FixInput = z.infer<typeof FixIn>;

export type Refusal = { ok: false; status: number; error: string };

const refuse = (status: number, error: string): Refusal => ({ ok: false, status, error });

// ---------------------------------------------------------------------------
// Attempts
// ---------------------------------------------------------------------------

/** Answers that count: not struck out, and an answer rather than "not observed". */
const counts = (r: LiveResult) => !r.voidedAt && !r.unmarked;

/**
 * The attempt number an answer gets: one more than the answers this child
 * (or the class) already gave to this round of this version of the check.
 * Struck-out answers are left out: an answer given to the wrong child was
 * never this child's go. With `before`, only answers given before that time
 * count - for a correction, which is numbered where it happened.
 */
export function attemptFor(
  live: LiveResult[],
  at: { checkId: string; checkVersion: number; round: number; studentId?: string },
  before?: string,
): number {
  const key = keyOf(at.studentId);
  return (
    1 +
    live.filter(
      (r) =>
        counts(r) &&
        r.checkId === at.checkId &&
        r.checkVersion === at.checkVersion &&
        r.round === at.round &&
        keyOf(r.studentId) === key &&
        (before === undefined || r.at < before),
    ).length
  );
}

// ---------------------------------------------------------------------------
// Taking an answer
// ---------------------------------------------------------------------------

export type Recorded =
  | { ok: true; duplicate: true; result: LiveResult }
  | { ok: true; duplicate: false; result: LiveResult; live: LiveResult[] }
  | Refusal;

/**
 * One answer onto the card's list, or why not. `learners` are the plan's
 * children (one, or the group's): no one else can be named.
 */
export function recordAnswer(
  card: Pick<PlanCard, "materials" | "live">,
  input: AnswerInput,
  ctx: { learners: string[]; now: string },
): Recorded {
  const live = card.live ?? [];
  // A resend (the network dropped the reply): the verdict already given, even
  // if the check has changed since. The id is the answer.
  const seen = live.find((r) => r.id === input.id);
  if (seen) return { ok: true, duplicate: true, result: seen };

  const check = checksOf(card.materials?.slides ?? []).get(input.checkId);
  if (!check) return refuse(409, "This activity is no longer in the lesson. Reload the slides to carry on.");
  if (check.version !== input.checkVersion) {
    return refuse(409, "This activity was changed after the slides were opened. Reload the slides to carry on.");
  }
  if (!(LIVE_KINDS as readonly string[]).includes(check.exercise.kind)) {
    return refuse(409, "This activity cannot be played live.");
  }
  if (input.round >= check.exercise.rounds.length) return refuse(400, "That round is not in this activity.");
  const studentId = input.studentId ?? undefined;
  if (studentId && !ctx.learners.includes(studentId)) {
    return refuse(400, "That child is not in this lesson's plan.");
  }
  if (live.length >= LIVE_KEPT) return refuse(409, "This lesson has kept as many answers as it can.");

  const base = {
    id: input.id,
    at: ctx.now,
    checkId: check.id,
    checkVersion: check.version,
    round: input.round,
    ...(studentId && { studentId }),
    assistance: input.assistance as Assistance,
    ...(input.play && input.play > 1 && { play: input.play }),
  };

  let result: LiveResult;
  if (input.outcome) {
    // Not an answer: never right, never wrong, never an attempt.
    result = { ...base, reply: "", right: false, skipped: true, unmarked: input.outcome as LiveUnmarked, attempt: 0 };
  } else {
    if (input.reply === undefined) return refuse(400, "No answer in the request.");
    const marked = markRound(check.exercise, input.round, input.reply as RoundReply);
    if (!marked) return refuse(400, "That answer does not fit this activity.");
    result = {
      ...base,
      reply: input.reply as RoundReply,
      right: marked.right,
      ...(marked.skipped && { skipped: true }),
      attempt: attemptFor(live, { checkId: check.id, checkVersion: check.version, round: input.round, studentId }),
    };
  }
  return { ok: true, duplicate: false, result, live: [...live, result] };
}

// ---------------------------------------------------------------------------
// The tutor's corrections
// ---------------------------------------------------------------------------

export type Fixed = { ok: true; live: LiveResult[]; changed: LiveResult[]; touched: (string | undefined)[] } | Refusal;

/**
 * Strike an answer out: a slip of the finger, the wrong round. It stays on
 * the card with who and why, and stops counting everywhere (the evidence is
 * worked out again without it). Striking out twice changes nothing.
 */
export function voidResult(
  live: LiveResult[],
  resultId: string,
  ctx: { by: string; now: string; reason?: string },
): Fixed {
  const r = live.find((x) => x.id === resultId);
  if (!r) return refuse(404, "No such answer.");
  if (r.voidedAt) return { ok: true, live, changed: [], touched: [] };
  const struck: LiveResult = { ...r, voidedAt: ctx.now, voidedBy: ctx.by, voidReason: ctx.reason || "Struck out by the tutor." };
  return { ok: true, live: live.map((x) => (x.id === resultId ? struck : x)), changed: [struck], touched: [r.studentId] };
}

/**
 * The answer was another child's (or the class's). The original is struck out
 * and kept; a corrected copy is added for the right learner, numbered as an
 * attempt where it really happened, pointing at the original. Nothing is
 * rewritten in place, so what was first recorded can always be read back.
 */
export function reattribute(
  live: LiveResult[],
  resultId: string,
  studentId: string | null,
  ctx: { by: string; now: string; newId: string; learners: string[] },
): Fixed {
  const r = live.find((x) => x.id === resultId);
  if (!r) return refuse(404, "No such answer.");
  if (r.voidedAt) return refuse(409, "That answer was already struck out.");
  const to = studentId ?? undefined;
  if (to && !ctx.learners.includes(to)) return refuse(400, "That child is not in this lesson's plan.");
  if (keyOf(to) === keyOf(r.studentId)) return refuse(409, "That answer is already theirs.");
  if (live.length >= LIVE_KEPT) return refuse(409, "This lesson has kept as many answers as it can.");

  const struck: LiveResult = {
    ...r,
    voidedAt: ctx.now,
    voidedBy: ctx.by,
    voidReason: to ? "Given to another child." : "Given to the class.",
  };
  const rest = live.map((x) => (x.id === resultId ? struck : x));
  const copy: LiveResult = {
    ...r,
    id: ctx.newId,
    correctionOf: r.id,
    correctedAt: ctx.now,
    attempt: r.unmarked ? 0 : attemptFor(rest, { ...r, studentId: to }, r.at),
  };
  delete copy.studentId;
  if (to) copy.studentId = to;
  return { ok: true, live: [...rest, copy], changed: [struck, copy], touched: [r.studentId, to] };
}

// ---------------------------------------------------------------------------
// From the answers to a learner's evidence (F05-T05)
// ---------------------------------------------------------------------------

/**
 * Whether an answer had help. A hint or the answer shown first, as the deck
 * said; and an answer in a replay (after the tutor's Reset) to a round the
 * room had already been through in an earlier play - by anyone, struck out or
 * not, since it was heard all the same. A replay is not a first go
 * (safeguard B): at best it is right with help. A Reset before anything was
 * answered changes nothing.
 */
export function helpOf(live: LiveResult[], r: LiveResult): Assistance {
  if (r.assistance === "assisted") return "assisted";
  const play = r.play ?? 1;
  if (play > 1) {
    const before = live.some(
      (x) => !x.unmarked && x.checkId === r.checkId && x.checkVersion === r.checkVersion && x.round === r.round && (x.play ?? 1) < play,
    );
    if (before) return "assisted";
  }
  return r.assistance;
}

/**
 * A child's first goes at one check, as one result: per round, the earliest
 * answer still counted (struck-out ones are left out, so after a correction
 * the right child's earliest answer is their first). Only the version of
 * the check the child answered last, since rounds differ between versions.
 *
 * Help: "assisted" when any of those first goes came after a hint or the
 * answer shown, or in a replay of a round the room had already been through
 * (helpOf); "independent" only when every one was unaided. A retry after
 * a wrong first go never improves the result: it is an attempt, kept on the
 * card and shown to the tutor, and the first go is what counts here - the
 * same rule homework follows.
 */
export function liveEvidenceOf(
  live: LiveResult[],
  checkId: string,
  studentId: string,
): { version: number; attempts: number; result: { at: string; right: number; total: number; assistance: Assistance } | null } | null {
  const mine = live.filter((r) => r.checkId === checkId && r.studentId === studentId && counts(r) && !r.skipped);
  if (!mine.length) return null;
  // The version of the child's latest answer: after a quiz is put back, its
  // earlier version can be the newest one answered.
  const version = [...mine].sort((a, b) => a.at.localeCompare(b.at)).at(-1)!.checkVersion;
  const these = mine.filter((r) => r.checkVersion === version);
  const firsts = new Map<number, LiveResult>();
  for (const r of [...these].sort((a, b) => a.at.localeCompare(b.at) || a.attempt - b.attempt)) {
    if (!firsts.has(r.round)) firsts.set(r.round, r);
  }
  const first = [...firsts.values()];
  const help = first.map((r) => helpOf(live, r));
  const assistance: Assistance = help.some((h) => h === "assisted")
    ? "assisted"
    : help.every((h) => h === "independent")
      ? "independent"
      : "unknown";
  return {
    version,
    attempts: these.length,
    result: {
      at: first.map((r) => r.at).sort()[0],
      right: first.filter((r) => r.right).length,
      total: first.length,
      assistance,
    },
  };
}

/**
 * The memory write (memoryPolicy.ts live_result) for one child and one check,
 * from the card as it is now. Null when there is nothing to say: the class's
 * answers, a check no longer on the card (its kind and topic are gone with
 * it, so the entry made earlier stays as it was), or nothing ever answered.
 *
 * The task is the one the child answered (F06-T05): when the quiz was
 * changed after the lesson, a correction to an answer is written with the
 * earlier version's kind, topic, skills and objectives, found among
 * `earlier` (the card's kept versions and held slides), never with the new
 * task's. An answered version found nowhere is null too: the entry made
 * when it was answered stays as it was, rather than be rewritten wrongly.
 *
 * Which skills: the exercise's own skill ids, then the skill names and
 * concepts of the objectives the check is for (LessonBlueprint), then the
 * exercise's topic. memoryPolicy records it only on skills the child already
 * has - it never makes one up.
 */
export function liveWriteFor(
  planId: string,
  card: Pick<PlanCard, "id" | "materials" | "live" | "blueprint" | "lessonId">,
  checkId: string,
  studentId: string | undefined,
  earlier: readonly LiveCheck[] = [],
): Extract<MemoryWrite, { kind: "live_result" }> | null {
  if (!studentId) return null;
  const now = checksOf(card.materials?.slides ?? []).get(checkId);
  if (!now) return null;
  const live = card.live ?? [];
  const ever = live.some((r) => r.checkId === checkId && r.studentId === studentId);
  // A child once named and since struck out or moved: the write clears the
  // entry. Never named at all: nothing to write.
  if (!ever) return null;
  const found = liveEvidenceOf(live, checkId, studentId);
  const check =
    !found || found.version === now.version ? now : earlier.find((c) => c.id === checkId && c.version === found.version);
  if (!check) return null;
  const objectives = (card.blueprint?.objectives ?? []).filter((o) => check.objectiveIds?.includes(o.id));
  const skillRefs = [
    ...(check.exercise.skillIds ?? []),
    ...objectives.flatMap((o) => [o.skill, o.concept]).filter((x): x is string => Boolean(x)),
  ];
  return {
    kind: "live_result",
    studentId,
    ref: {
      planId,
      cardId: card.id,
      checkId,
      version: found?.version ?? check.version,
      attempts: found?.attempts ?? 0,
      ...(card.lessonId && { lessonId: card.lessonId }),
      ...(check.objectiveIds?.length && { objectiveIds: check.objectiveIds }),
    },
    exerciseKind: check.exercise.kind,
    topic: check.exercise.topic,
    skillRefs: [...new Set(skillRefs)],
    result: found?.result ?? null,
  };
}

// ---------------------------------------------------------------------------
// What the tutor reads back (F05-T05)
// ---------------------------------------------------------------------------

/**
 * How one round went for one child (or the class), from all their answers to
 * it (LI-06). "Partly right" is not here: markRound marks right or not, and
 * no new scoring rule is added for live lessons (safeguard F).
 */
export type RoundOutcome =
  | "independent_correct"
  | "correct_with_help"
  | "incorrect"
  | "unable_to_assess"
  | "not_observed";

export const ROUND_OUTCOME_LABEL: Record<RoundOutcome, string> = {
  independent_correct: "Right first go, on their own",
  correct_with_help: "Right with help or on a later go",
  incorrect: "Not yet",
  unable_to_assess: "Could not tell",
  not_observed: "Not observed",
};

/** `all`: every answer to the check, so a replay is known for one (helpOf). */
export function roundOutcome(answers: LiveResult[], all: LiveResult[] = answers): RoundOutcome | null {
  const kept = answers.filter((r) => !r.voidedAt).sort((a, b) => a.at.localeCompare(b.at));
  const marked = kept.filter((r) => !r.unmarked && !r.skipped);
  if (marked.length) {
    const first = marked[0];
    if (first.right && helpOf(all, first) === "independent") return "independent_correct";
    if (marked.some((r) => r.right)) return "correct_with_help";
    return "incorrect";
  }
  const last = kept.filter((r) => r.unmarked).at(-1);
  return last?.unmarked ?? null;
}

export type LiveLearnerSummary = {
  /** Absent: the class (nobody named). */
  studentId?: string;
  name: string;
  /** Rounds whose first go was right and unaided, out of rounds answered. */
  firstGo: { right: number; total: number };
  /** Rounds put right with a hint, the answer shown, or a later go. */
  withHelp: number;
  /** Answers given, retries included; struck-out ones not. */
  answers: number;
  rounds: { round: number; outcome: RoundOutcome }[];
};

export type LiveCheckSummary = {
  checkId: string;
  version: number;
  /** Still on the slides as this version: false for one changed or removed since. */
  current: boolean;
  title: string;
  kind: string;
  mode: LiveCheck["mode"] | null;
  rounds: number;
  learners: LiveLearnerSummary[];
  /** Answers struck out by the tutor: kept, never counted. */
  struckOut: number;
};

/**
 * A card's live answers for the tutor (the plan check or the lesson page can
 * show it): per check and version, per child and for the class. Names come
 * from `learners`, the plan's children; this is for the tutor only and is
 * never drawn on a child's screen.
 */
export function liveSummary(
  card: Pick<PlanCard, "materials" | "live">,
  learners: { id: string; name: string }[],
): LiveCheckSummary[] {
  const checks = checksOf(card.materials?.slides ?? []);
  const groups = new Map<string, LiveResult[]>();
  for (const r of card.live ?? []) {
    const k = `${r.checkId}\u0000${r.checkVersion}`;
    groups.set(k, [...(groups.get(k) ?? []), r]);
  }
  const nameOf = (id?: string) => (id ? (learners.find((l) => l.id === id)?.name ?? "A child no longer in the plan") : "The class");
  const out: LiveCheckSummary[] = [];
  for (const results of groups.values()) {
    const { checkId, checkVersion } = results[0];
    const check = checks.get(checkId);
    const current = check?.version === checkVersion;
    const byWho = new Map<string, LiveResult[]>();
    for (const r of results) byWho.set(keyOf(r.studentId), [...(byWho.get(keyOf(r.studentId)) ?? []), r]);
    const people: LiveLearnerSummary[] = [];
    for (const [key, theirs] of byWho) {
      const studentId = key === CLASS ? undefined : key;
      const rounds = [...new Set(theirs.map((r) => r.round))]
        .sort((a, b) => a - b)
        .map((round) => ({ round, outcome: roundOutcome(theirs.filter((r) => r.round === round), results) }))
        .filter((x): x is { round: number; outcome: RoundOutcome } => x.outcome !== null);
      if (!rounds.length) continue;
      const answered = rounds.filter((x) => x.outcome !== "not_observed" && x.outcome !== "unable_to_assess");
      people.push({
        ...(studentId && { studentId }),
        name: nameOf(studentId),
        firstGo: { right: answered.filter((x) => x.outcome === "independent_correct").length, total: answered.length },
        withHelp: answered.filter((x) => x.outcome === "correct_with_help").length,
        answers: theirs.filter(counts).length,
        rounds,
      });
    }
    // The children in the plan's order, then the class.
    people.sort((a, b) => order(a.studentId) - order(b.studentId));
    out.push({
      checkId,
      version: checkVersion,
      current,
      title: current && check ? check.exercise.title : "An activity changed or removed since",
      kind: current && check ? check.exercise.kind : "",
      mode: current && check ? check.mode : null,
      rounds: current && check ? check.exercise.rounds.length : Math.max(...results.map((r) => r.round)) + 1,
      learners: people,
      struckOut: results.filter((r) => r.voidedAt).length,
    });
  }
  return out;

  function order(id?: string): number {
    if (!id) return learners.length + 1;
    const i = learners.findIndex((l) => l.id === id);
    return i < 0 ? learners.length : i;
  }
}
