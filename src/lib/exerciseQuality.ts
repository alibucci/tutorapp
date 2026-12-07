import type { EnglishKind } from "./types";

/**
 * The fairness check every built game goes through before it is saved
 * (F11-T03).
 *
 * A game is only fair if each round can be marked honestly. Code already
 * throws away rounds it cannot mark (exercises.ts), but it did so in silence,
 * so a tutor could not tell that a game arrived shorter than the model wrote
 * it - or why. This pass does the checks that need saying out loud. A round it
 * cannot make fair is left out, and the tutor is told in plain words: never a
 * child marked wrong for a right answer, never a round dropped without a
 * reason on the lesson page.
 *
 * Deterministic only: no model is asked, so the same games always get the same
 * verdict. What is checked is what can be *known* from the round's own words -
 * two choices that say the same thing, a sum whose numbers cannot be checked,
 * a "why" that explains a different skill than the game practises, a question
 * asked twice. Two genuinely different words being both right needs meaning,
 * and is not guessed at here; the prompt rules against it.
 */

/** What can make one round unfair, as the tutor's note names it. */
export type RoundIssue =
  | "no_gap"
  | "same_option"
  | "unchecked_sum"
  | "answer_missing"
  | "repeat_round"
  | "wrong_why";

export type Dropped = Partial<Record<RoundIssue, number>>;

export type CheckedRounds<T> = {
  /** The rounds that can be marked fairly, in order, untouched. */
  rounds: T[];
  /** How many went, and why: one count per issue. */
  dropped: Dropped;
};

/** A game the pass changed, as the tutor is told about it. */
export type CheckedGame = {
  /** The game's title, or its kind's name when it had none. */
  title: string;
  dropped: Dropped;
  /** Nothing fair was left of it, so there is no game at all. */
  leftOut: boolean;
};

const SUM = /(\d{1,4})\s*([+\-−–])\s*(\d{1,4})\s*=\s*/;
const NUMBER = /^\s*-?\d+\s*$/;

/**
 * The answer to the sum a round shows just before its gap - "7 + 5 = ___" -
 * or null when the gap is not the end of a plain sum. The same shape
 * exercises.ts checks its sums by, so a round this pass keeps is one it can
 * mark.
 */
function sumTotal(text: string): number | null {
  const m = text.match(new RegExp(`${SUM.source}___`));
  if (!m) return null;
  const a = Number(m[1]);
  const b = Number(m[3]);
  return m[2] === "+" ? a + b : a - b;
}

/**
 * The one spelling of a choice, so "Went", "went.", "don’t"/"do not" and
 * " 12 " count as the same answer. The marker compares option text for
 * nothing but the one it picked, so two spellings of one answer mean one of
 * them is marked wrong.
 */
export function optionKey(text: string): string {
  return text
    .toLowerCase()
    .replace(/[’‘]/g, "'")
    .replace(/\bwon't\b/g, "will not")
    .replace(/\bcan't\b/g, "can not")
    .replace(/n't\b/g, " not")
    .replace(/'re\b/g, " are")
    .replace(/'ll\b/g, " will")
    .replace(/'ve\b/g, " have")
    .replace(/'m\b/g, " am")
    .replace(/[.!?,;:"']+$/, "")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Words that name the *shape of a word* rather than the order of a sentence.
 * The BUILD game practises word order on purpose, and its prompt says so; a
 * "why" about the past form there explains a mistake the child did not make.
 */
const FORM_WORDS =
  /\b(?:tense|past|present|future|verbs?|nouns?|adjectives?|adverbs?|plural|singular|articles?|irregular|conjugat\w*|participles?|spelling|grammar|endings?)\b/i;
/** Words that name order, which is what the BUILD game's "why" is about. */
const ORDER_WORDS = /\b(?:order|first|then|next|before|after|start|begin|beginning|end|last|sequence)\b/i;

/** What the round asks, as written: the question a repeat would duplicate. */
function questionOf(kind: EnglishKind, round: Record<string, unknown>): string | null {
  const text = (key: string) => (typeof round[key] === "string" ? (round[key] as string) : null);
  switch (kind) {
    case "choose":
      return text("sentence");
    case "words":
      return text("meaning");
    case "build":
      return Array.isArray(round.answer) ? round.answer.map(String).join(" ") : null;
    case "catch":
      return text("word");
    case "repeat":
      return text("sentence");
    case "dialogue":
      return text("them");
    case "speak":
      return text("question");
  }
}

const keyOf = (text: string) => text.toLowerCase().replace(/\s+/g, " ").replace(/[.!?]+$/, "").trim();

/**
 * One game's rounds, filtered to the ones that can be marked fairly.
 *
 * Every round is left exactly as the model wrote it: the pass chooses which
 * rounds go, never edits a round that stays.
 */
export function checkRounds<T>(kind: EnglishKind, rounds: readonly T[]): CheckedRounds<T> {
  const kept: T[] = [];
  const dropped: Dropped = {};
  const go = (issue: RoundIssue) => {
    dropped[issue] = (dropped[issue] ?? 0) + 1;
  };
  const seen = new Set<string>();

  for (const raw of rounds) {
    const round = raw as Record<string, unknown>;
    const options = Array.isArray(round.options)
      ? (round.options as unknown[]).filter((o): o is string => typeof o === "string")
      : null;
    const sentence = typeof round.sentence === "string" ? round.sentence : "";

    // A gap game with no gap, or two of them, cannot be answered.
    if (kind === "choose" && sentence.split("___").length !== 2) {
      go("no_gap");
      continue;
    }
    // Two choices that are one answer: one of them would be marked wrong.
    if (options) {
      const keys = options.map(optionKey);
      const numbers = options.map((o) => o.trim()).filter((o) => NUMBER.test(o)).map(Number);
      if (new Set(keys).size !== keys.length || new Set(numbers).size !== numbers.length) {
        go("same_option");
        continue;
      }
    }
    // Sums are checked by code, not trusted to the model: a round whose
    // numbers cannot be worked out is not marked at all (exercises.ts).
    if (kind === "choose" && options) {
      const numeric = options.every((o) => NUMBER.test(o));
      const total = sumTotal(sentence);
      // Numbers to pick from with no sum at the gap: a word problem whose
      // numbers nobody checked.
      if (numeric && total === null) {
        go("unchecked_sum");
        continue;
      }
      // A sum with no number among the choices that is its answer - including
      // one written in words - cannot be marked.
      if (total !== null && (!numeric || !options.some((o) => Number(o.trim()) === total))) {
        go("answer_missing");
        continue;
      }
    }
    // The BUILD game practises word order; a "why" about the word's form
    // teaches the wrong thing. Only that game's concept is pinned this way.
    if (kind === "build" && typeof round.why === "string" && FORM_WORDS.test(round.why) && !ORDER_WORDS.test(round.why)) {
      go("wrong_why");
      continue;
    }
    const asked = questionOf(kind, round);
    if (asked) {
      const key = keyOf(asked);
      if (seen.has(key)) {
        go("repeat_round");
        continue;
      }
      seen.add(key);
    }
    kept.push(raw);
  }
  return { rounds: kept, dropped };
}

const plural = (n: number) => (n === 1 ? "1 round" : `${n} rounds`);
const was = (n: number) => (n === 1 ? "was" : "were");
const its = (n: number) => (n === 1 ? "its" : "their");
const them = (n: number) => (n === 1 ? "it" : "them");

/** Why a round went, in the tutor's words - never code words or a count alone. */
const REASON: Record<RoundIssue, (n: number) => string> = {
  no_gap: (n) => `${plural(n)} ${was(n)} left out: ${its(n)} sentence had no gap to fill.`,
  same_option: (n) =>
    `${plural(n)} ${was(n)} left out: two of the choices in ${them(n)} were the same answer, so picking one would have been marked wrong.`,
  unchecked_sum: (n) =>
    `${plural(n)} ${was(n)} left out: ${them(n)} had numbers to pick from but no sum that could be checked, so the right answer could not be trusted.`,
  answer_missing: (n) => `${plural(n)} ${was(n)} left out: the right answer was not among the choices.`,
  repeat_round: (n) => `${plural(n)} ${was(n)} left out: the same question was already in the game.`,
  wrong_why: (n) =>
    `${plural(n)} ${was(n)} left out: the explanation was about the word's form, not the word order this game practises.`,
};

const ISSUES: RoundIssue[] = ["no_gap", "same_option", "unchecked_sum", "answer_missing", "repeat_round", "wrong_why"];

/** Long enough to say what happened, short enough to read on the lesson page. */
const MAX_NOTES = 6;

/** The plain-words note for each game the pass changed. */
export function qualityNotes(games: CheckedGame[]): string[] {
  const lines: string[] = [];
  for (const game of games) {
    const name = game.title.trim() || "A game";
    if (game.leftOut) {
      // No round-by-round detail: the game is not on the page to match it to.
      lines.push(`“${name}” was left out: too few fair rounds were left to make a game.`);
      continue;
    }
    for (const issue of ISSUES) {
      const n = game.dropped[issue];
      if (n) lines.push(`“${name}”: ${REASON[issue](n)}`);
    }
  }
  if (lines.length <= MAX_NOTES) return lines;
  return [...lines.slice(0, MAX_NOTES - 1), "Some more rounds were left out in the other games."];
}
