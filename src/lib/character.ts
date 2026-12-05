import { randomUUID } from "crypto";
import { z } from "zod";
import { CHARACTER_CARDS, cardsByCategory, type CharacterCard } from "@/content/character/cards";
import { terms, type Grounding } from "./resourceGrounding";
import { WRITING, complete } from "./llm";
import type { CharacterCategory, EnglishLevel, Exercise, ReadAndAnswer, Slide, WordsRound } from "./types";

export { characterOpenTo } from "./tutorList";
export { CHARACTER_CARDS, cardsByCategory };
export type { CharacterCard };

/**
 * Character Development for live lessons (F09-T06, D28/D31): an original
 * reviewed card told at the learner's age and level, plus (where attached)
 * a book or video resource used for reference only - never invented from.
 *
 * Secular by default. Nothing here infers a learner's beliefs, scores a
 * moral choice, or diagnoses a personality: the reflection is the card's
 * own open questions, asked as written, never graded. English (the
 * vocabulary) is the only thing marked, the same as any other lesson's words.
 * Faith-based framing is a separate, not-yet-built decision gated by legal
 * review (D28/D36) - nothing below reads or writes it.
 */

export function cardById(id: string | undefined): CharacterCard | undefined {
  return CHARACTER_CARDS.find((c) => c.id === id);
}

/** The category's first card the plan has not already used, or its first card once all have been. */
export function nextCardInCategory(category: CharacterCategory, usedIds: string[]): CharacterCard | undefined {
  const inCategory = cardsByCategory(category);
  return inCategory.find((c) => !usedIds.includes(c.id)) ?? inCategory[0];
}

/**
 * The card's plan goal, in English-skill terms only (D28/D34: English is
 * assessed, character is never graded). Naming the category here ("Character
 * development: honesty") would become the lesson's one gradable plan point
 * (coverage.ts's cardPoints), and homework practises what a lesson's plan
 * points name - so a goal like that risks a scored "right answer" about
 * honesty. Retelling and vocabulary are the only things this names.
 */
export function characterGoal(card: CharacterCard): string {
  return `Retell "${card.title}" and use: ${card.vocabulary.map((v) => v.word).join(", ")}`.slice(0, 140);
}

/** Words that would make a "secular by default" card read as religious instruction. */
const RELIGIOUS_WORDS = [
  "god",
  "bible",
  "jesus",
  "christ",
  "allah",
  "buddha",
  "pray",
  "prayer",
  "church",
  "heaven",
  "hell",
  "sin",
  "soul",
  "faith",
  "worship",
  "scripture",
  "holy",
  "divine",
];

function escape(text: string) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function hasWord(text: string, word: string): boolean {
  const pattern = escape(word.toLowerCase()).replace(/\s+/g, "\\s+");
  return new RegExp(`(^|[^a-z])${pattern}(s|es|ed|d|ing)?([^a-z]|$)`, "i").test(text);
}

/** Religious words found in text that must stay secular. Never checked against a faith-based lesson (none exist yet). */
export function forbiddenReligious(text: string): string[] {
  return RELIGIOUS_WORDS.filter((w) => hasWord(text, w));
}

/**
 * A moral-score word: Character Development reflects, it never judges. Kept
 * separate from forbiddenReligious so each failure says plainly what it is.
 */
const JUDGING_WORDS = ["right answer", "wrong answer", "correct choice", "best choice", "good child", "bad child"];

export function forbiddenJudging(text: string): string[] {
  return JUDGING_WORDS.filter((w) => text.toLowerCase().includes(w));
}

// ---------------------------------------------------------------------------
// Telling the scenario at the learner's age and level
// ---------------------------------------------------------------------------

const Told = z.object({
  parts: z
    .array(z.string().min(5).max(220))
    .min(3)
    .max(6)
    .describe("The scenario, told in order, one or two sentences per part - one per slide"),
});

type Told_ = z.infer<typeof Told>;

const SYSTEM = `You tell one character-development scenario for an English lesson,
at the learner's age and English level.

THE SCENARIO BELOW IS THE WHOLE STORY. Tell exactly what happens, in that
order, and nothing else: no extra events, no new characters, no moral of
your own added on top, no lesson spelled out ("the lesson here is..."). The
scenario itself already carries what it carries; you are only re-telling it
in the right words for this learner.

Rules:
- Secular: no religion, no god, no prayer, no church, nothing about sin or
  being good or bad as a person. If the original scenario names a person
  (Mia, Sam), you may keep the name or make it neutral ("a student") -
  either is fine.
- English at the learner's level: simpler, shorter sentences for a beginner;
  natural, fuller sentences for a stronger or older learner. Never add words
  that are not already in the scenario's own vocabulary list unless the
  level needs a connecting word ("because", "so", "after that").
- Every part is one or two sentences - it is a slide, not a page.
- Never say what the "right" choice is, never call anyone good or bad: the
  scenario shows what happened, nothing is judged.`;

function describe(card: CharacterCard, ages: number[], level: EnglishLevel | undefined): string {
  return [
    `Scenario: ${card.title}`,
    "What happens, in order:",
    ...card.scenario.map((s, i) => `${i + 1}. ${s}`),
    `Words this lesson teaches: ${card.vocabulary.map((v) => v.word).join(", ")}`,
    ages.length ? `Learner age(s): ${ages.join(", ")}` : "Learner age not given.",
    level ? `English level: ${level}` : "English level not given.",
  ].join("\n");
}

function problemsWith(told: Told_, card: CharacterCard): string[] {
  const text = told.parts.join(" ");
  const problems: string[] = [];
  const bad = forbiddenReligious(text);
  if (bad.length) problems.push(`Keep it secular - remove: ${bad.join(", ")}`);
  const judging = forbiddenJudging(text);
  if (judging.length) problems.push(`Do not judge the choice - remove: ${judging.join(", ")}`);
  // The scenario's own significant words should mostly survive the retelling:
  // a loose check (not every word, not in this order), the same idea as
  // resourceGrounding's BM25 terms, reused so there is one definition of
  // "a significant word" in this codebase.
  const original = new Set(terms(card.scenario.join(" ")));
  const said = new Set(terms(text));
  const missing = [...original].filter((t) => !said.has(t));
  if (original.size > 0 && missing.length / original.size > 0.6) {
    problems.push(`Too much of the scenario is missing or changed. Keep it close to the original events.`);
  }
  return problems;
}

export class CharacterSlidesNotBuilt extends Error {}

/**
 * The slides for one card: the scenario retold at the learner's age and
 * level (one short LLM call, checked twice before anything is used), then
 * the card's own vocabulary, role-play and reflection - all written by
 * hand on the card, never by a model, so nothing there needs checking.
 *
 * `reference` is a book or video the tutor attached (F09-T06 external
 * resource workflow): shown as a plain, labelled slide pointing the tutor
 * to it, never filled in with invented content from it.
 */
export async function buildCharacterSlides(
  card: CharacterCard,
  opts: { ages?: number[]; level?: EnglishLevel; reference?: Grounding } = {},
): Promise<Slide[]> {
  const ages = opts.ages ?? [];
  let problems: string[] = [];
  let told: Told_ | null = null;
  for (let attempt = 0; attempt < 2 && !told; attempt++) {
    const parsed = await complete({
      system: SYSTEM,
      user: [
        describe(card, ages, opts.level),
        problems.length ? `\nYour last try did not pass these checks - fix them:\n${problems.map((p) => `- ${p}`).join("\n")}` : "",
      ]
        .filter(Boolean)
        .join("\n"),
      schema: Told,
      schemaName: "CharacterScenario",
      maxTokens: 4000,
      effort: "low",
      ...WRITING,
      outputLanguage: "English",
    });
    problems = problemsWith(parsed, card);
    if (!problems.length) told = parsed;
  }
  if (!told) {
    throw new CharacterSlidesNotBuilt(`The scenario did not pass its checks: ${problems.slice(0, 3).join(" ")}`);
  }

  const slides: Slide[] = [
    {
      id: randomUUID(),
      part: "warmup",
      title: card.title,
      emoji: "🌱",
      notes: "Read the title. Ask: what do you think this story is about?",
    },
    ...told.parts.map((text) => ({ id: randomUUID(), part: "words" as const, title: "", text, say: text.length <= 80 ? text : undefined })),
    {
      id: randomUUID(),
      part: "words",
      title: "New words",
      emoji: "📝",
      layout: "vocab" as const,
      terms: card.vocabulary.map((v) => ({ word: v.word, meaning: v.meaning })),
      notes: "Say each word, have the learner repeat it, then use it in a sentence about the story.",
    },
    {
      id: randomUUID(),
      part: "speaking",
      title: "Try it yourselves",
      emoji: "🎭",
      layout: "dialogue" as const,
      lines: card.roleplay.lines,
      notes: `${card.roleplay.setup} Swap roles and try it again.`,
    },
    {
      id: randomUUID(),
      part: "activity",
      title: "Let's talk about it",
      emoji: "💬",
      layout: "discussion" as const,
      points: card.reflection,
      notes: "These are open questions - there is no right answer. Listen, and let every answer stand; this is not marked.",
    },
  ];

  if (opts.reference?.prompt) {
    slides.push({
      id: randomUUID(),
      part: "wrapup",
      title: "Go further",
      emoji: "📚",
      layout: "recap" as const,
      points: referencePoints(opts.reference),
      notes: "This points to the tutor's own book or video. Do not invent what it says beyond this.",
    });
  }

  return slides;
}

/** The plain, provenance-only lines for an attached book/video reference slide. */
function referencePoints(reference: Grounding): string[] {
  return reference.references
    .filter((r) => r.status !== "deleted")
    .map((r) => (r.status === "used" ? r.label : `${r.label} - ${r.status === "unavailable" ? "no longer available" : "for reference"}`));
}

// ---------------------------------------------------------------------------
// The homework (F09-T06 follow-up: content-track-aware homework)
// ---------------------------------------------------------------------------

/**
 * One vocabulary word as a "which word fits" round: the wrong options are
 * padded from the card's full vocabulary, never only the (possibly
 * narrowed) words being quizzed, so there are always at least three to
 * choose from - and shuffled, so the right one isn't always the first
 * button. Null when even the full card can't make three distinct options.
 */
function wordsRound(term: CharacterCard["vocabulary"][number], pool: CharacterCard["vocabulary"]): WordsRound | null {
  const wrong = pool.filter((o) => o.word !== term.word).map((o) => o.word);
  const options = [term.word, ...wrong].slice(0, 4);
  if (options.length < 3) return null;
  const order = options.map((_, i) => i);
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  return {
    meaning: term.meaning,
    options: order.map((i) => options[i]),
    answer: order.indexOf(0),
    why: `${term.word}: ${term.meaning}`,
  };
}

/**
 * Comprehension and sequencing for a card already taught live, built only
 * from what is written on the card - no model call, nothing invented, the
 * same shape christianity.ts's storyComprehensionExercises uses for a Bible
 * story. The scenario's own order is the "what happened" check; there is no
 * authored question bank for a character card the way a Bible story has
 * one, so comprehension here is sequencing plus vocabulary, not quiz
 * questions about the plot.
 *
 * `vocabulary` defaults to the whole card for direct testing, but the
 * caller (autoHomework.ts's trackExercises) passes only the words the
 * lesson's plan check actually marked done/partial - homework quizzes what
 * was covered, not the full card regardless of how the lesson went.
 */
export function characterComprehensionExercises(card: CharacterCard, vocabulary: CharacterCard["vocabulary"] = card.vocabulary): Exercise[] {
  const topic = card.title;
  const exercises: Exercise[] = [
    { kind: "order", title: "What happened?", topic, rounds: [{ events: card.scenario, why: card.scenario.join(" Then: ") }] },
  ];
  const rounds = vocabulary.map((v) => wordsRound(v, card.vocabulary)).filter((r): r is WordsRound => r !== null);
  if (rounds.length >= 2) {
    exercises.push({ kind: "words", title: "New words", topic, rounds });
  }
  return exercises;
}

/**
 * The card's own reflection questions, read and thought about at home - never
 * scored, never an exercise with a "right" answer (the card's own rule: see
 * CharacterCard.reflection). Undefined when the card has none to show.
 */
export function characterReflectionRead(card: CharacterCard): ReadAndAnswer | undefined {
  if (!card.reflection.length) return undefined;
  return {
    pages: [{ heading: "Think about it", paragraphs: card.reflection, pictures: [] }],
    closing: "There is no right answer here - just think about it.",
  };
}
