import { bandOf, themeFor } from "./deckTheme";
import {
  DEFAULT_SHEETS,
  YOUNG_SHEETS,
  DECK_THEMES,
  LIVE_KINDS,
  SHEET_KINDS,
  STORY_SHEETS,
  type ActivityType,
  type BlueprintLearner,
  type DeckTheme,
  type Exercise,
  type LiveCheck,
  type PlanCard,
  type Sheet,
  type SheetKind,
  type Slide,
  type SlideLayout,
  type SupportKind,
  type VideoIdea,
} from "./types";

/**
 * Plan helpers with nothing server-side in them, for the pages in the
 * browser and the slide document alike.
 */

/** A search link that opens in the browser. Built here, never by the model. */
export function videoSearchUrl(v: VideoIdea): string {
  const q = encodeURIComponent(v.query);
  return v.platform === "Bilibili"
    ? `https://search.bilibili.com/all?keyword=${q}`
    : `https://www.youtube.com/results?search_query=${q}`;
}

/** The saved pack still matches the lesson: nothing changed since. */
export function packFresh(card: Pick<PlanCard, "packAt" | "updatedAt">): boolean {
  return Boolean(card.packAt && card.packAt >= card.updatedAt);
}

export const PART_LABEL: Record<string, string> = {
  warmup: "Warm-up",
  words: "New words",
  activity: "Game",
  speaking: "Speaking",
  wrapup: "Wrap-up",
};

/** A blueprint activity's kind, as the tutor reads it. */
export const ACTIVITY_LABEL: Record<ActivityType, string> = {
  explanation: "Explanation",
  guided_discovery: "Guided discovery",
  demonstration: "Demonstration",
  conversation: "Conversation",
  storytelling: "Storytelling",
  role_play: "Role-play",
  game: "Game",
  problem_solving: "Problem-solving",
  discussion: "Discussion",
  independent_practice: "Practice on their own",
  review: "Review",
};

/**
 * The lesson checks that stop a plan being approved (lessonCheck.ts): it
 * cannot be taught as it stands. Here so the page can grey out the button.
 */
export const BLOCKING_CODES = ["ids", "no-core", "activity-no-objective", "objective-uncovered"];

/** Per-learner support in a group activity, as the tutor reads it. */
export const SUPPORT_LABEL: Record<SupportKind, string> = {
  scaffolding: "Support",
  difficulty: "Easier or harder",
  extension: "Stretch",
  focus: "Own focus",
};

/**
 * A learner's letter as the tutor reads it: with the child's name, which is
 * looked up here in the app and never goes to a model.
 */
export function learnerName(ref: string, refs: BlueprintLearner[] | undefined, names: Record<string, string>): string {
  const id = refs?.find((r) => r.ref === ref)?.studentId;
  const name = id ? names[id] : undefined;
  return name ? `${name} (${ref})` : `Learner ${ref}`;
}

export const STATUS_LABEL: Record<PlanCard["status"], string> = {
  planned: "Planned",
  done: "Done",
  moved: "Moved",
};

/** Whether a time is within the last `ms`: for "still being written" states. */
export function within(iso: string | undefined, ms: number): boolean {
  return Boolean(iso && Date.now() - Date.parse(iso) < ms);
}

/** Each kind of printed sheet as the tutor sees it, in print order. */
export const SHEET_LABEL: Record<SheetKind, { name: string; what: string }> = {
  wordcards: { name: "Word cards", what: "the lesson's words, to cut out" },
  worksheet: { name: "Fill the gaps", what: "short sentences with a word missing, and the lesson's quizzes on paper" },
  coloring: { name: "Colouring page", what: "one thing from the lesson to colour in" },
  match: { name: "Match the word and the picture", what: "draw a line from each word to its picture" },
  wordsearch: { name: "Find the words", what: "the lesson's words hidden in a grid of letters" },
  order: { name: "Put the story in order", what: "what happened, to number 1, 2, 3" },
  reading: { name: "Read and answer", what: "a tiny text and three questions" },
};

/** The kinds a card can print at all: a story has its own. */
export function sheetKindsFor(card: Pick<PlanCard, "story">): SheetKind[] {
  return card.story ? STORY_SHEETS : SHEET_KINDS.filter((k) => k !== "order");
}

/**
 * The kinds this card prints: the tutor's ticks, or the ones it always had -
 * with the match page added for young children. `theme` is the look the
 * deck is drawn in when the caller knows it; otherwise the card's own.
 */
export function chosenKinds(card: Pick<PlanCard, "sheetKinds" | "story" | "theme" | "audience">, theme = themeFor(card)): SheetKind[] {
  return card.sheetKinds ?? (card.story ? STORY_SHEETS : theme === "young" ? YOUNG_SHEETS : DEFAULT_SHEETS);
}

/**
 * The sheets to print, in print order, only the ticked kinds. A lesson's
 * check slides print as fill-in pages too, with the fill-the-gaps worksheet
 * (F04 PG-06): the same tasks as on screen, for a lesson on paper or for
 * homework. They are made here from the slides as they are now, so a check
 * the tutor changed prints as changed.
 */
export function sheetsToPrint(
  card: Pick<PlanCard, "sheetKinds" | "story" | "theme" | "audience"> & { materials?: { slides: Pick<Slide, "check">[] } },
  sheets: Sheet[],
  theme?: DeckTheme,
): Sheet[] {
  const on = chosenKinds(card, theme);
  const checks = card.story ? [] : checkSheets(card.materials?.slides ?? []);
  return SHEET_KINDS.filter((k) => on.includes(k)).flatMap((k) => [
    ...sheets.filter((s) => s.kind === k),
    ...(k === "worksheet" ? checks : []),
  ]);
}

// ---------------------------------------------------------------------------
// Topics and lesson components (F04)
// ---------------------------------------------------------------------------

/**
 * How long a lesson's topic may be. It used to be cut at 60 characters
 * without a word; longer is refused with a reason now, and instructions for
 * one lesson go in its brief ("This lesson only").
 */
export const TOPIC_MAX = 120;

/** At most this many slides are rewritten by the AI in one go (F06-T03). */
export const PROPOSE_MAX = 8;

/**
 * What one slide component can hold and still be read from the back of a
 * room (F04 PG-02/PG-04). Every component is cut to these when it is saved,
 * whoever wrote it; the model is asked for less.
 */
export const COMPONENT_LIMITS = {
  title: 60,
  text: 200,
  points: { count: 5, length: 140 },
  terms: { count: 8, word: 30, meaning: 80 },
  passage: 700,
  lines: { count: 8, who: 24, line: 140 },
  table: { cols: 3, rows: 6, cell: 40 },
  answers: { count: 8, length: 200 },
  check: { rounds: 8, title: 60 },
} as const;

/**
 * Comfortable amounts, by who the lesson is for: past these a slide is still
 * shown, but the lesson checks say it may be too much to read (lessonCheck.ts).
 */
export const READABLE: Record<DeckTheme, { words: number; points: number; terms: number; passage: number }> = {
  young: { words: 25, points: 3, terms: 4, passage: 220 },
  primary: { words: 60, points: 4, terms: 6, passage: 450 },
  teen: { words: 90, points: 5, terms: 8, passage: 700 },
  adult: { words: 110, points: 5, terms: 8, passage: 700 },
};

/** Each component as the tutor reads it. */
export const LAYOUT_LABEL: Record<SlideLayout, string> = {
  focus: "One idea",
  concept: "Explanation",
  vocab: "Words",
  reading: "Reading",
  dialogue: "Dialogue",
  compare: "Table",
  discussion: "Discussion",
  check: "Quiz",
  recap: "Recap",
};

/** Each composition as the tutor reads it (types.ts SLIDE_VARIANTS). */
export const VARIANT_LABEL: Record<string, string> = {
  hero: "centred",
  split: "picture beside text",
  statement: "big statement",
  list: "list",
  steps: "numbered steps",
  cards: "cards",
  rule: "rule and examples",
  grid: "word cards",
  rows: "word list",
  spotlight: "one word large",
  cols: "text and questions side by side",
  page: "page",
  chat: "chat",
  script: "script",
  table: "table",
  versus: "side by side",
  lead: "one big question",
  checklist: "checklist",
  live: "quiz",
};

/** The looks as the tutor picks them. */
export const THEME_LABEL: Record<DeckTheme, string> = {
  young: "Young children",
  primary: "Primary school",
  teen: "Teenagers",
  adult: "Adults",
};

/**
 * Who a lesson is for, by age (F04 PG-03): the youngest decides for a group,
 * as everywhere in the planner. No age given reads as about 8, the planner's
 * own assumption (learnerContext.ts AGE_UNKNOWN).
 */
export function voiceBandOf(ages: (number | undefined)[]): DeckTheme {
  const known = ages.filter((a): a is number => typeof a === "number" && a > 0);
  // The bands themselves are the deck's (deckTheme.ts), so voice and look agree.
  return bandOf(known.length ? Math.min(...known) : 8);
}

/**
 * The look the tutor picked in the card editor: one of DECK_THEMES, or
 * "auto" (or null) to go back to the learners' ages - `{}`. Null for
 * anything else, which is refused rather than guessed.
 */
export function readTheme(input: unknown): { theme?: DeckTheme } | null {
  if (input === null || input === "auto") return {};
  return typeof input === "string" && (DECK_THEMES as readonly string[]).includes(input) ? { theme: input as DeckTheme } : null;
}

/**
 * Who a card's content is written for: the tutor's chosen look, else the
 * youngest learner's band. Always a band - the voice and the age checks
 * need one. The look the deck is drawn in is deckTheme.ts themeFor, which
 * may pick none for a group of far-apart ages.
 */
export function contentBandOf(card: Pick<PlanCard, "theme" | "audience">): DeckTheme {
  return card.theme && DECK_THEMES.includes(card.theme) ? card.theme : voiceBandOf(card.audience?.ages ?? []);
}

/**
 * What is wrong with an exercise as it stands, in plain words, round by
 * round. Empty when it can be played and marked. The same exercise is played
 * live and as homework and marked by one function (marking.ts), so a round
 * that cannot be marked right is a problem wherever it is played.
 */
export function exerciseProblems(ex: Exercise): string[] {
  const out: string[] = [];
  if (!(LIVE_KINDS as readonly string[]).includes(ex.kind)) return ["this kind of task cannot be played on a slide"];
  const rounds = ex.rounds as unknown[];
  if (rounds.length < 2) out.push("it needs at least two questions");
  const n = (i: number) => `question ${i + 1}`;
  const same = (xs: string[]) => new Set(xs.map((x) => x.trim().toLowerCase())).size !== xs.length;
  const pick = (i: number, options: string[], answer: number) => {
    if (options.length < 2) out.push(`${n(i)} needs at least two options`);
    else if (options.some((o) => !o.trim())) out.push(`${n(i)} has an empty option`);
    else if (same(options)) out.push(`${n(i)} has the same option twice`);
    if (!Number.isInteger(answer) || answer < 0 || answer >= options.length) out.push(`${n(i)} has no right answer marked`);
  };
  if (ex.kind === "choose") {
    ex.rounds.forEach((r, i) => {
      const gaps = r.sentence.split("___").length - 1;
      if (gaps !== 1) out.push(`${n(i)} needs exactly one gap "___" (it has ${gaps})`);
      pick(i, r.options, r.answer);
    });
  } else if (ex.kind === "words") {
    ex.rounds.forEach((r, i) => {
      if (!r.meaning.trim()) out.push(`${n(i)} has no meaning to match`);
      pick(i, r.options, r.answer);
    });
  } else if (ex.kind === "questions") {
    ex.rounds.forEach((r, i) => {
      if (!r.question.trim()) out.push(`${n(i)} is empty`);
      pick(i, r.options, r.answer);
    });
  } else if (ex.kind === "build") {
    ex.rounds.forEach((r, i) => {
      const words = r.answer.filter((w) => w.trim());
      if (words.length !== r.answer.length) out.push(`sentence ${i + 1} has an empty word`);
      if (words.length < 2) out.push(`sentence ${i + 1} needs at least two words to put in order`);
    });
  } else if (ex.kind === "catch") {
    if (!ex.rule.trim()) out.push("it does not say which words to keep");
    if (ex.rounds.some((r) => !r.word.trim())) out.push("a word is empty");
    else if (same(ex.rounds.map((r) => r.word))) out.push("the same word is there twice");
    if (!ex.rounds.some((r) => r.keep)) out.push("no word is to be kept");
    if (!ex.rounds.some((r) => !r.keep)) out.push("no word is to be sent away");
  } else if (ex.kind === "order") {
    ex.rounds.forEach((r, i) => {
      const events = r.events.filter((e) => e.trim());
      if (events.length < 2) out.push(`list ${i + 1} needs at least two things to put in order`);
      else if (same(events)) out.push(`list ${i + 1} has the same thing twice`);
    });
  }
  return out;
}

/** The text of one exercise round as a learner sees it, and its right answer. */
function roundLines(ex: Exercise): { ask: string; right: string }[] {
  switch (ex.kind) {
    case "choose":
      return ex.rounds.map((r) => ({ ask: `${r.sentence} ${listed(r.options)}`, right: r.options[r.answer] ?? "" }));
    case "words":
      return ex.rounds.map((r) => ({ ask: `${r.meaning} ${listed(r.options)}`, right: r.options[r.answer] ?? "" }));
    case "questions":
    case "recall":
      return ex.rounds.map((r) => ({ ask: `${r.question} ${listed(r.options)}`, right: r.options[r.answer] ?? "" }));
    case "build":
      return ex.rounds.map((r) => ({ ask: r.answer.join(" "), right: r.answer.join(" ") }));
    case "catch":
      return ex.rounds.map((r) => ({ ask: r.word, right: r.keep ? "keep" : "send away" }));
    case "order":
      return ex.rounds.map((r) => ({ ask: r.events.join(" / "), right: r.events.join(" → ") }));
    default:
      return [];
  }
}

/**
 * What the learners see of a slide's component, line by line and labelled,
 * for a reader (the language check) or a word test (the lesson checks).
 * With `answers`, a check's right answers are said after each round - only
 * for the tutor's side of things, never for a learner's screen.
 */
export function studentLines(
  s: Pick<Slide, "points" | "terms" | "passage" | "lines" | "table" | "check">,
  answers = false,
): string[] {
  const out: string[] = [];
  for (const p of s.points ?? []) out.push(`point: ${p}`);
  for (const t of s.terms ?? []) out.push(`word: ${t.word}${t.meaning ? ` - ${t.meaning}` : ""}`);
  if (s.passage) out.push(`text: ${s.passage}`);
  for (const l of s.lines ?? []) out.push(`${l.who || "line"}: ${l.line}`);
  if (s.table) {
    out.push(`table: ${s.table.head.join(" | ")}`);
    for (const r of s.table.rows) out.push(`row: ${r.join(" | ")}`);
  }
  const ex = s.check?.exercise;
  if (ex) {
    out.push(`quiz: ${ex.title}${ex.kind === "catch" && ex.rule ? ` - ${ex.rule}` : ""}`);
    for (const r of roundLines(ex)) out.push(`  ${r.ask}${answers ? ` (answer: ${r.right})` : ""}`);
  }
  return out;
}

/** A fixed order that is not the right one, so a page never prints the answer as the question. */
function mixed<T>(items: T[], key: (t: T) => string): T[] {
  let h = 2166136261;
  for (const ch of items.map(key).join("|")) h = Math.imul(h ^ ch.charCodeAt(0), 16777619) >>> 0;
  const out = items
    .map((t, i) => ({ t, k: Math.imul(h ^ (i + 1), 2654435761) >>> 0 }))
    .sort((a, b) => a.k - b.k)
    .map((x) => x.t);
  if (out.length > 1 && out.every((t, i) => t === items[i])) out.push(out.shift()!);
  return out;
}

const listed = (options: string[]) => `(${options.join(" / ")})`;

/**
 * One check slide's exercise as a fill-in page: each round a line with a gap,
 * the answers in the sheet's `answers`, which only the tutor's part of the
 * page shows. Plain lines, so every task prints on the worksheet page the
 * deck already draws. Null for an exercise that cannot be played as it is.
 */
export function checkSheet(check: LiveCheck): Sheet | null {
  const ex = check.exercise;
  if (exerciseProblems(ex).length) return null;
  const items: string[] = [];
  const answers: string[] = [];
  let title = ex.title;
  if (ex.kind === "choose") {
    for (const r of ex.rounds) {
      items.push(`${r.sentence} ${listed(r.options)}`);
      answers.push(r.options[r.answer]);
    }
  } else if (ex.kind === "words" || ex.kind === "questions") {
    const rounds = ex.kind === "words" ? ex.rounds.map((r) => ({ ...r, ask: r.meaning })) : ex.rounds.map((r) => ({ ...r, ask: r.question }));
    for (const r of rounds) {
      items.push(`${r.ask}${r.ask.includes("___") ? "" : " ___"} ${listed(r.options)}`);
      answers.push(r.options[r.answer]);
    }
  } else if (ex.kind === "build") {
    for (const r of ex.rounds) {
      items.push(`Put in order: ${mixed(r.answer, (w) => w).join(" / ")} ___`);
      answers.push(r.answer.join(" "));
    }
  } else if (ex.kind === "catch") {
    title = `${ex.title}: ${ex.rule}`;
    for (const r of ex.rounds) {
      items.push(`${r.word}: keep it? ___ (yes / no)`);
      answers.push(r.keep ? "yes" : "no");
    }
  } else if (ex.kind === "order") {
    for (const r of ex.rounds) {
      const shown = mixed(r.events, (e) => e);
      const letter = (e: string) => String.fromCharCode(97 + shown.indexOf(e));
      items.push(`Number them in order: ${shown.map((e) => `${letter(e)}) ${e}`).join("   ")} ___`);
      answers.push(r.events.map(letter).join(", "));
    }
  } else {
    return null;
  }
  return { id: `check-${check.id}`, kind: "worksheet", title: `${title} (on paper)`, items, answers };
}

/** The lesson's check slides as fill-in pages, at most four. */
export function checkSheets(slides: Pick<Slide, "check">[]): Sheet[] {
  return slides
    .flatMap((s) => (s.check ? [checkSheet(s.check)] : []))
    .filter((s): s is Sheet => s !== null)
    .slice(0, 4);
}

/** What the card shows while slides that did not fit are written shorter (plans.ts startFit); edits go on meanwhile. */
export const FIT_STEP = "Making full slides shorter";
