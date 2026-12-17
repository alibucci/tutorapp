import { randomUUID } from "crypto";
import { teachingVersion } from "./teachingContent";
import { z } from "zod";
import { ICON_NAMES, isIconName } from "./icons";
import { MODEL_FAST, WRITING, complete } from "./llm";
import {
  BlueprintSchema,
  RawActivity,
  cleanBlueprint,
  describeBlueprint,
  describeConcepts,
  describePrevious,
  needsProduction,
  reviewLines,
  slidesMax,
  stageLine,
  wasClipped,
  type RawActivityT,
} from "./blueprint";
import { SUPPORT_RULES, describeGroupLearners, pitchOf } from "./differentiation";
import { Build, Catch, Choose, Order, Question, Words, shuffleOptions } from "./exercises";
import { cleanReview, describeMemory } from "./planMemory";
import { describeObjectives, objectiveIdsFor, type LessonObjective, type NextObjective } from "./planObjectives";
import { COMPONENT_LIMITS as L, exerciseProblems, studentLines, voiceBandOf } from "./planShared";
import { describeLearners, type Learner } from "./learnerContext";
import { PREFERENCE_RULES } from "./profile";
import { describeTeaching, withTeaching, type Teaching } from "./teaching";
import {
  EXERCISE_LABEL,
  LIVE_KINDS,
  SLIDE_LAYOUTS,
  SLIDE_VARIANTS,
  SLIDE_PARTS,
  type BlueprintActivity,
  type BlueprintLearner,
  type DeckTheme,
  type Exercise,
  type LanguageReview,
  type LessonBlueprint,
  type LessonBrief,
  type LessonMaterials,
  type LiveCheck,
  type LiveKind,
  type PlanCard,
  type Sheet,
  type Slide,
  type SlideLayout,
  type SlidePart,
  type SlideStep,
  type SlideTerm,
  type VideoIdea,
} from "./types";

/**
 * Lesson plans and materials, written by the model and checked here.
 *
 * What goes to the model about the children is their ages, levels and
 * interests - never a name. The cards are meant to be reused, and a card that
 * names a child cannot be.
 *
 * The tutor's teaching defaults (teaching.ts) come in as their own input,
 * `teaching`, never inside a learner: they are the tutor's, not the child's.
 *
 * A card is built in two steps (F03): its blueprint first - objectives and
 * activities chosen for these learners, with minutes (blueprint.ts) - then
 * the slides and sheets written from that blueprint. No fixed parts and no
 * fixed slide count: the activities decide.
 */

// ---------------------------------------------------------------------------
// Who the lesson is for: learnerContext.ts, shared with homework
// ---------------------------------------------------------------------------

export type { Learner };

/** Whether the plan's prompts need the programme rules at all. */
const hasProgrammes = (learners: Learner[]) => learners.some((l) => (l.preferences ?? "").trim());

/**
 * The system prompt with the programme rules, only when some child has a
 * programme: a plan for children without one is asked exactly as before.
 *
 * The no-religion rule does NOT give way to a curriculum focus. Bible stories
 * reach a lesson only through the story track (storySlides.ts), told from
 * checked cards - every fact there, nothing added. A general lesson written
 * by the model around "Bible stories" would skip those checks.
 */
export function withProgrammes(system: string, learners: Learner[]): string {
  if (!hasProgrammes(learners)) return system;
  return `${system}

${PREFERENCE_RULES}
- These rules never lift the ones above. A religious curriculum focus (Bible
  stories) is taught by the tutor's own story track, not here: keep these
  lessons to English, and use the focus only for themes the rules above allow.`;
}

/** The children's practice record for a prompt, or "" when none has one. */
const memoryOf = (learners: Learner[]) => describeMemory(learners.map((l) => l.memory));

// ---------------------------------------------------------------------------
// Shared rules
// ---------------------------------------------------------------------------

const RULES = `Rules for everything you write:
- English only on anything the learners see, at the level given with them.
- Do not invent facts. About animals, countries, nature or history, say only
  what is plainly true and well known; leave a fact out rather than guess.
- Games and tasks that suit the learners' age, in a room or on a video call. No
  timers or races against the clock, no losing points or "out" for a mistake.
- The children's interests are welcome in examples and themes. A description
  of a picture never names a brand, game, film, character or real person -
  say what it looks like instead. No religion, politics, fear or violence.
- Nothing about any particular child: no names, no personal details.
- The learner's gender is never given: in the tutor's notes say "the
  student" or "they", never "he", "she", "his" or "her".
- Correct, natural English everywhere, the tutor's notes and answers
  included: questions in the right order ("Where did you go yesterday?",
  never "Where went you yesterday?").`;

const WORD = z.string().trim().min(1).max(24);

// ---------------------------------------------------------------------------
// A month of cards
// ---------------------------------------------------------------------------

const MonthSchema = z.object({
  cards: z
    .array(
      z.object({
        topic: z.string().min(2).max(60).describe("The lesson's topic, a few words"),
        words: z.array(WORD).min(3).max(6).describe("3 to 6 English words or short phrases to learn"),
        goal: z.string().min(5).max(140).describe('What the children will do, e.g. "talk about animals, use can"'),
        link: z.string().max(140).describe("One short line on how it follows the lessons before"),
      }),
    )
    .min(1),
});

/** The month for a plan with objectives (F08-T02): each lesson names the ones it works on. */
const MonthWithObjectivesSchema = z.object({
  cards: z
    .array(
      MonthSchema.shape.cards.element.extend({
        objectives: z.array(z.string().trim().min(1).max(12)).min(1).max(2).describe("The keys of the 1 or 2 objectives this lesson works on"),
      }),
    )
    .min(1),
});

const MONTH_SYSTEM = `You plan a month of live English lessons for a tutor.
There is no textbook or school programme: the tutor leads, and you give them
an order of lessons that builds - each one uses what came before.

For each lesson give a topic, 3 to 6 words to learn, a short goal and a line
on how it links to the lessons before it.

Cover different everyday areas across the month - for example family, food,
the body, clothes, weather, home, school, actions, places, feelings. The
children's interests go into the examples and the themes of the lessons;
they are not the topic of every lesson. A child who loves cats gets a cat in
the food lesson, not a month about cats.

${RULES}
- Never repeat a topic the children have already had (listed below), and do
  not put the same topic twice in this plan.
- If the parents want something, work it in where it fits the children.`;

/**
 * Only when some child has a practice record. The month plans new topics; the
 * review itself is worked in when each lesson is built, from the results as
 * they are then - a month ahead they would be stale.
 */
const MONTH_MEMORY = `

What the children's practice shows is given below. Plan with it:
- Do not plan a lesson to teach again what is solid for them.
- Weak points and mistakes that keep coming back are reviewed inside the
  lessons when each one is built (a short warm-up); they are not extra
  topics. Only a whole area they clearly need taught again may become a
  lesson of its own, and at most one in the month.
- Keep an order of new topics that builds, and pitch it to the results: where
  little was right first time, go more slowly and keep the words simpler.`;

/**
 * Only for a plan with an approved structure (F08-T02): its objectives
 * decide the lessons, in their order. They come from the plan the tutor
 * approved, so they outrank the month's own wish for variety.
 */
const MONTH_OBJECTIVES = `

This plan has objectives the tutor approved (listed below), in the order
they are taught. They decide the lessons:
- Work through them in that order. Each lesson works on 1 or 2 of them,
  named by their keys in "objectives", and each objective gets about as many
  lessons as it still needs.
- Each lesson's goal says what the learner does towards its objectives; the
  words to learn serve them.
- The everyday variety asked for above gives way to the objectives. The
  children's interests still go into the examples.
- Never name a book, unit or page.`;

export type MonthCard = Pick<PlanCard, "topic" | "words" | "goal" | "link" | "objectiveIds">;

type RawMonthCard = { topic: string; words: string[]; goal: string; link: string; objectives?: string[] };

/**
 * The model's month as cards: a topic already had, or had twice, is left
 * out. With objectives, each card keeps the ones it named that exist, and a
 * card that names none is left out - in a plan with a structure every
 * suggested lesson says what it is for (H072).
 */
export function monthCardsFrom(raw: RawMonthCard[], opts: { had: string[]; count: number; objectives?: NextObjective[] }): MonthCard[] {
  const seen = new Set(opts.had.map((t) => t.trim().toLowerCase()));
  const cards: MonthCard[] = [];
  for (const c of raw) {
    const key = c.topic.trim().toLowerCase();
    if (seen.has(key)) continue;
    const objectiveIds = opts.objectives ? objectiveIdsFor(c.objectives ?? [], opts.objectives) : undefined;
    if (objectiveIds && !objectiveIds.length) continue;
    seen.add(key);
    cards.push({
      topic: c.topic.trim(),
      words: cleanWords(c.words),
      goal: c.goal.trim(),
      link: c.link.trim() || undefined,
      ...(objectiveIds && { objectiveIds }),
    });
    if (cards.length >= opts.count) break;
  }
  return cards;
}

export async function suggestMonth(opts: {
  learners: Learner[];
  count: number;
  minutes: number;
  parentWishes?: string;
  /** Topics already taught or already on the board. */
  had: string[];
  teaching?: Teaching;
  /** A saved group's shared objectives, in the tutor's words (F01-T09). */
  groupObjectives?: string;
  /** The plan's next objectives (F08-T02), when it has an approved structure. */
  objectives?: NextObjective[];
}): Promise<MonthCard[]> {
  const memory = memoryOf(opts.learners);
  const user = [
    describeLearners(opts.learners),
    opts.groupObjectives?.trim() ? `What the group works towards together (the tutor's words): ${opts.groupObjectives.trim()}` : "",
    memory,
    `Lessons: ${opts.count}, ${opts.minutes} minutes each.`,
    opts.parentWishes ? `The parents want (an older note on this plan - work it in where it fits): ${opts.parentWishes}` : "",
    opts.had.length ? `Already had (do not repeat):\n${opts.had.map((t) => `- ${t}`).join("\n")}` : "",
    opts.objectives?.length ? describeObjectives(opts.objectives) : "",
    describeTeaching(opts.teaching, "month"),
  ]
    .filter(Boolean)
    .join("\n\n");
  const withObjectives = Boolean(opts.objectives?.length);
  const system = withTeaching(
    withProgrammes(MONTH_SYSTEM + (memory ? MONTH_MEMORY : "") + (withObjectives ? MONTH_OBJECTIVES : ""), opts.learners),
    opts.teaching,
    "month",
  );
  const ask = { system, user, maxTokens: 6000, effort: "low" as const, timeoutMs: 110_000, ...WRITING };
  const parsed: { cards: RawMonthCard[] } = withObjectives
    ? await complete({ ...ask, schema: MonthWithObjectivesSchema, schemaName: "MonthPlan" })
    : await complete({ ...ask, schema: MonthSchema, schemaName: "MonthPlan" });
  return monthCardsFrom(parsed.cards, { had: opts.had, count: opts.count, ...(withObjectives && { objectives: opts.objectives }) });
}

function cleanWords(words: string[]): string[] {
  const out: string[] = [];
  for (const w of words) {
    const word = w.trim().replace(/\s+/g, " ");
    // A phrase of more than three words is a sentence, not a word to learn.
    if (!word || word.length > 24 || word.split(" ").length > 3) continue;
    if (!out.some((x) => x.toLowerCase() === word.toLowerCase())) out.push(word);
  }
  return out.slice(0, 6);
}

// ---------------------------------------------------------------------------
// One lesson's materials
// ---------------------------------------------------------------------------

/*
 * The slide as the model writes it (F04 PG-01/PG-02): one component from a
 * closed list, with that component's fields. Structured content only - the
 * deck draws every component itself, the model never writes HTML.
 *
 * Lenient on purpose, field by field: a field a little too long is cut at a
 * word, and a field that is wrong becomes empty instead of failing the whole
 * lesson. cleanSlide then decides whether the component is usable; one that
 * is not is written again on its own, and failing that the slide becomes a
 * plain one-idea slide - the rest of the lesson is kept either way (PG-08).
 */

/** A string cut to `max` at a word, with "…": a long line costs its end, not the slide. */
function cut(text: string, max: number): string {
  const t = text.trim().replace(/[ \t]+/g, " ");
  if (t.length <= max) return t;
  const head = t.slice(0, max - 1);
  const at = head.lastIndexOf(" ");
  return `${(at > max * 0.6 ? head.slice(0, at) : head).trimEnd()}…`;
}

const clipped = (max: number) =>
  z.preprocess((v) => (typeof v === "string" ? cut(v, max) : v), z.string().max(max)).catch("");

/** At most `n` items; an item that is wrong becomes null and is left out later. */
const upTo = <T extends z.ZodType>(item: T, n: number) =>
  z.preprocess((v) => (Array.isArray(v) ? v.slice(0, n) : v), z.array(item.nullable().catch(null)).max(n)).catch([]);

/**
 * A check slide's task, in the homework's own round shapes (exercises.ts):
 * the rounds for its kind, the other lists empty. Turned into one Exercise
 * by exerciseOfModel.
 */
const RawCheck = z.object({
  kind: z.enum(LIVE_KINDS).describe("Which task: choose, words, questions, build, catch or order"),
  title: clipped(L.check.title).describe("A short title for the task, in the learners' world"),
  rule: clipped(70).optional().describe("catch only: which ones to keep, as a whole short sentence"),
  choose: upTo(Choose, 6).optional(),
  words: upTo(Words, 6).optional(),
  questions: upTo(Question, 5).optional(),
  build: upTo(Build, 4).optional(),
  catch: upTo(Catch, 10).optional(),
  order: upTo(Order, 2).optional(),
});
type RawCheckT = z.infer<typeof RawCheck>;

const SlideSchema = z.object({
  activity: z.string().max(40).catch("").describe("The id of the activity in the lesson's design this slide is for"),
  layout: z.enum(SLIDE_LAYOUTS).catch("focus").describe("Which component this slide is (see Components)"),
  part: z.enum(SLIDE_PARTS).catch("activity").describe("A label for what the slide does, not a place in a fixed order"),
  title: clipped(L.title).describe("Big words on the screen"),
  text: clipped(L.text).describe("A short line under the title, or empty"),
  say: clipped(80).describe("A word or phrase the Listen button reads aloud, or empty"),
  emoji: clipped(16).describe("One or two emoji that show the slide, or empty"),
  icon: z.string().max(40).catch("").describe("One name from the Icons list that shows the slide's idea, or empty"),
  picture: clipped(300).describe("What a picture for this slide shows, for an image model; empty if none is needed"),
  notes: clipped(500).describe("For the tutor only: what to do and say on this slide"),
  points: upTo(clipped(L.points.length), L.points.count)
    .optional()
    .describe("concept, discussion, recap: one point each; reading: the questions"),
  terms: upTo(
    z.object({
      word: clipped(L.terms.word),
      meaning: clipped(L.terms.meaning).optional(),
      emoji: clipped(16).optional(),
    }),
    L.terms.count,
  )
    .optional()
    .describe("vocab: the words"),
  passage: clipped(L.passage).optional().describe("reading: the text to read together"),
  lines: upTo(z.object({ who: clipped(L.lines.who), line: clipped(L.lines.line) }), L.lines.count)
    .optional()
    .describe("dialogue: the lines in order"),
  table: z
    .object({
      head: upTo(clipped(L.table.cell), L.table.cols),
      rows: upTo(upTo(clipped(L.table.cell), L.table.cols), L.table.rows),
    })
    .nullable()
    .catch(null)
    .optional()
    .describe("compare: the column headings and the rows"),
  check: RawCheck.nullable().catch(null).optional().describe("check: the task"),
  answers: upTo(clipped(L.answers.length), L.answers.count)
    .optional()
    .describe("For the tutor only: expected answers or model responses to the questions on this slide"),
  harder: z
    .object({
      title: z.string().max(60),
      text: z.string().max(200),
      say: z.string().max(80),
    })
    .nullable()
    .optional()
    .catch(null)
    .describe("Groups only: the same slide one step up for the stronger children, or null"),
});
type RawSlide = z.infer<typeof SlideSchema>;

const VideoSchema = z.object({
  platform: z.enum(["YouTube", "Bilibili"]),
  query: z.string().min(3).max(80).describe("What to type into the search box"),
  what: z.string().min(3).max(120).describe("The kind of video to look for"),
});

const MaterialsSchema = z.object({
  topic: z.string().min(2).max(60),
  words: z.array(WORD).min(3).max(6),
  goal: z.string().min(5).max(140),
  slides: z.array(SlideSchema).min(1),
  videos: z.array(VideoSchema).max(4),
  worksheet: z
    .array(
      z.object({
        line: z.string().min(5).max(90).describe('A short sentence with one gap written as "___"'),
        answer: WORD.describe("The word that fills the gap"),
      }),
    )
    .max(6)
    .describe("4 to 6 fill-the-gap sentences using the lesson's words"),
  coloring: z
    .object({
      word: WORD.describe("One of the lesson's words"),
      picture: z.string().min(10).max(200).describe("One simple object or animal to colour in, for an outline drawing"),
    })
    .describe("A colouring page"),
  ...ExtraSheetsShape(),
});

/** The two sheets that need the model beyond the lesson itself: match and reading. */
function ExtraSheetsShape() {
  return {
    match: z
      .array(z.object({ word: WORD.describe("One of the lesson's words"), emoji: z.string().min(1).max(16).describe("One emoji that clearly shows it") }))
      .max(6)
      .catch([])
      .describe("Match the word to the picture: each lesson word that an emoji can show, with that emoji"),
    reading: z
      .object({
        text: z.string().min(20).max(400).describe("3 to 5 very short sentences on the topic, using the lesson's words"),
        questions: z
          .array(z.object({ question: z.string().min(5).max(90), answer: z.string().min(1).max(40).describe("One to three words") }))
          .max(4),
      })
      .nullable()
      .catch(null)
      .describe("Read and answer: a tiny text and 3 questions about it, answered from the text"),
  };
}

const ExtraSheetsSchema = z.object(ExtraSheetsShape());
type ExtraSheets = z.infer<typeof ExtraSheetsSchema>;

// ---------------------------------------------------------------------------
// The lesson's design: the blueprint (F03 LD-02 to LD-06)
// ---------------------------------------------------------------------------

const BLUEPRINT_SYSTEM = `You design one live English lesson for a tutor: what it
sets out to teach and how, before any slide is written. The slides are
written afterwards from your design.

Give:
- objectives: 1 to 4 things the learners will be able to do by the end,
  concrete and checkable ("ask and answer about last weekend with went, saw,
  ate"), not topics. Each with the skill it builds and, when that skill is
  exactly one of the listed concepts, its concept id - otherwise empty; never
  make an id up.
- skills: the skills the lesson works on, by name. prerequisites: what the
  learners should know already (empty when nothing in particular).
- activities, in teaching order. Each: a type, a short title, minutes, the
  objectives it serves (their ids), instructions for the tutor (what to do
  and say), the materials it needs, differentiation (how to support whoever
  needs it and stretch whoever is ready, within the same activity), a check
  (how the tutor sees it was understood), the practice level (recognition:
  picks it out from options; recall: produces it when prompted; application:
  uses it on their own) and what to do if time runs short.
- 1 or 2 extensions (optional: true) for when there is time, placed where
  they would go.
- approach: one line on why this way of teaching suits these learners.

How to choose:
- Start from the objectives and the learners, not from a template. No
  activity type is required and there is no fixed order or number of parts.
  Choose among explanation, guided discovery, demonstration, conversation,
  storytelling, role-play, games, problem-solving, discussion, independent
  practice and review as they serve the objectives for these learners. For
  example, the past tense for young beginners might use pictures, actions
  and guided speaking; for teenagers interviews and narrating; for adults a
  travel or workplace scenario with targeted feedback. These are
  illustrations, not templates.
- Pitch to the level, the age and the goal: how much is explained, how much
  is discovered, how long each step is, how much support there is. Short
  tasks: shorter activities and more changes.
- Interests only where they help the learning.
- A learning programme's MANDATORY lines are met by the design itself: the
  curriculum and what the parents require show in the objectives or the
  activities, and a topic to avoid appears nowhere - above the tutor's
  defaults and above what the tutor asks for this lesson.
- Timing: the core activities (not the extensions) fill the lesson's
  minutes, with about half a minute between activities for changing over.
  Each estimate includes explaining, the learners' answers and feedback -
  young learners and beginners need more time per item. Every core activity
  says how to shorten or skip it if time runs short. Estimates are guidance.
- Every activity serves at least one objective; every objective has at least
  one core activity and a check of understanding.
- What is not known about the learners stays unknown: do not invent a
  level, a weakness or an interest. With no practice record, assume no
  particular weakness.

${RULES}`;

/** A group: one lesson, differentiated inside it (LD-06). */
const GROUP_DESIGN = `

This is a group: one set of shared objectives and one sequence. Pitch the core
of each activity where the group can work together, not at the weakest child
alone; say in differentiation how to support whoever needs it and how to
stretch whoever is ready inside the same activity. Do not split it into
separate lessons.`;

/**
 * Only when some child has a practice record: a lesson for children without
 * one is asked without it. The plan's order leads - review is worked into the
 * lesson, never in place of it - and the review stays marked, so the tutor
 * can see and take out what was reviewed.
 */
const BLUEPRINT_MEMORY = `

What the children's practice shows is given below (lessons, homework games,
Smart Reviews). Use it like this:
- This lesson's topic, words and goal stay: it is the next lesson in the
  plan's order. Review is worked into it and never replaces it.
- A weak point or a mistake that keeps coming back: a review objective
  (review: true), worked in briefly - a quick question round with the right
  forms said aloud, at the start or inside the practice. At most 2 review
  objectives; the new learning gets most of the time.
- Coming along and due for review: may come back briefly the same way.
  Coming along and not due: no review - its results only say how hard to
  pitch the language around it.
- Solid: do not teach it again. It may be used as known language.
- What the learner has shown decides the practice. Picks it out but not yet
  produced: practise producing it (recall - say it, build it, write it).
  Produces it when prompted but not yet seen using it on their own: use it in
  their own sentences (application - tell, ask, role-play). No more picking
  from options for something they already pick out.
- Pitch to the results: where little was right first time, smaller steps and
  more support; where they did well, one step more.
- Results are for the tutor: no score, mark or result anywhere a learner
  sees, and nothing in the instructions to say aloud about them.`;

const BLUEPRINT_MEMORY_GROUP = `
- A point only one child needs: keep it light, for everyone, and never single
  that child out.`;

/**
 * A plan whose objectives the tutor has already approved (F08-T02): the
 * lesson is one step towards them, not a fresh idea. Sent only when the card
 * really names objective ids, so every other lesson is asked as it was.
 */
const BLUEPRINT_OBJECTIVES = `

This lesson is one step in a plan whose objectives the tutor has already
approved (listed below). They are given, not suggestions: the lesson's own
objectives must serve them, its activities must teach towards them, and its
checks must let the tutor see each one. Do not replace them with a different
idea for the lesson, and add nothing that does not serve them.`;

/**
 * What the tutor set for this lesson only (the customized way in), for the
 * prompt. It is this task's instruction in the order of authority
 * (teaching.ts): above the defaults and preferences, never above a
 * mandatory line. Empty when the tutor set nothing, so a quick lesson is
 * asked exactly as before.
 */
export function describeBrief(brief: LessonBrief | undefined): string {
  if (!brief) return "";
  const lines = [
    brief.objectives?.length
      ? `- Objectives the tutor wants - make these the lesson's objectives, worded so they can be checked:\n${brief.objectives.map((o) => `  - ${o}`).join("\n")}`
      : "",
    brief.activities ? `- Kinds of activity the tutor wants: ${brief.activities}` : "",
    brief.instructions ? `- The tutor's instructions: ${brief.instructions}` : "",
  ].filter(Boolean);
  if (!lines.length) return "";
  return `For this lesson only, the tutor sets the following. It is this task's instruction: it comes before the learners' preferences and the tutor's defaults, never before a mandatory line of the learning programme.\n${lines.join("\n")}`;
}

export type BlueprintResult = {
  blueprint: LessonBlueprint;
  /** The card's own when it had them; else what the design chose. */
  topic: string;
  words: string[];
  goal: string;
};

/**
 * The lesson's design, first step of every build. One model call. The
 * earlier version, when there is one, goes in so what stays keeps its ids.
 */
export async function buildBlueprint(opts: {
  learners: Learner[];
  minutes: number;
  card: Pick<PlanCard, "topic" | "words" | "goal" | "carried" | "reviewSkipped" | "reviewOff">;
  parentWishes?: string;
  had: string[];
  /** This build only: never stored as a default. */
  wish?: string;
  previous?: LessonBlueprint;
  teaching?: Teaching;
  /** A group's learner letters, in the learners' order (differentiation.ts). */
  refs?: BlueprintLearner[];
  /** What the tutor set for this lesson only. */
  brief?: LessonBrief;
  /** A saved group's shared objectives, in the tutor's words (F01-T09). */
  groupObjectives?: string;
  /** The plan's approved objectives this card works on (F08-T02). */
  objectives?: LessonObjective[];
  /** The tutor's attached resources, quoted as data (F09, resourceGrounding.ts). */
  resources?: { prompt: string };
}): Promise<BlueprintResult> {
  const topic = opts.card.topic.trim();
  // The tutor said no review in this lesson: the record is not sent at all.
  const memory = opts.card.reviewOff ? "" : memoryOf(opts.learners);
  const skipped = opts.card.reviewSkipped ?? [];
  const group = opts.learners.length > 1;
  // Per-learner support needs letters; without them a group is designed as before.
  const refs = group && opts.refs?.length === opts.learners.length ? opts.refs : undefined;

  const user = [
    describeLearners(opts.learners),
    stageLine(opts.learners),
    refs ? describeGroupLearners(opts.learners, refs, { memory: Boolean(memory) }) : "",
    opts.groupObjectives?.trim() ? `What the group works towards together (the tutor's words): ${opts.groupObjectives.trim()}` : "",
    memory,
    memory && skipped.length
      ? `The tutor took these review points out of this lesson. Do not work them in again:\n${skipped.map((r) => `- ${r}`).join("\n")}`
      : "",
    `Lesson: ${opts.minutes} minutes.`,
    topic ? `Topic: ${topic}` : "Topic: not chosen - pick one that suits these learners.",
    opts.card.words.length ? `Words to learn: ${opts.card.words.join(", ")}` : "",
    opts.card.goal ? `Goal: ${opts.card.goal}` : "",
    opts.objectives?.length
      ? `This lesson serves these objectives from the plan, which the tutor approved:\n${opts.objectives
          .map((o) => `- ${o.text}${o.successCriteria ? ` - check: ${o.successCriteria}` : ""}`)
          .join("\n")}`
      : "",
    opts.card.carried?.length ? `Not reached last time, include it: ${opts.card.carried.join("; ")}` : "",
    opts.parentWishes ? `The parents want (an older note on this plan - work it in where it fits): ${opts.parentWishes}` : "",
    opts.had.length ? `Topics they already had: ${opts.had.join("; ")}` : "",
    describeConcepts(),
    opts.previous ? describePrevious(opts.previous) : "",
    describeTeaching(opts.teaching, "lesson"),
    describeBrief(opts.brief),
    opts.resources?.prompt ?? "",
    opts.wish ? `The tutor asks: ${opts.wish}` : "",
  ]
    .filter(Boolean)
    .join("\n\n");

  const parsed = await complete({
    system: withTeaching(
      withProgrammes(
        BLUEPRINT_SYSTEM +
          (group ? GROUP_DESIGN + (refs ? SUPPORT_RULES : "") : "") +
          (memory ? BLUEPRINT_MEMORY + (group ? BLUEPRINT_MEMORY_GROUP : "") : "") +
          (opts.objectives?.length ? BLUEPRINT_OBJECTIVES : ""),
        opts.learners,
      ),
      opts.teaching,
      "lesson",
    ),
    user,
    schema: BlueprintSchema,
    schemaName: "LessonBlueprint",
    // 6000 was cut off on real lessons (H019): a fuller plan for a long
    // lesson, plus the thinking a reasoning model does first, did not fit.
    // 12000 came within 2200 of the limit on production in December
    // (9818 out): flash answers up to ~24000 there (diarize), and only the
    // tokens used are paid for.
    maxTokens: 24000,
    effort: "low",
    timeoutMs: 90_000,
    ...WRITING,
    // A plan in the wrong shape twice costs the tutor the whole build: the
    // fallback model gets one go before the build says it failed.
    fallbackOnInvalid: true,
  });

  const blueprint = cleanBlueprint(parsed, {
    minutes: opts.minutes,
    previous: opts.previous,
    needsProduction: Boolean(memory) && needsProduction(opts.learners),
    noRecord: !memory,
    wish: opts.wish,
    ...(refs && { learners: refs, pitch: pitchOf(opts.learners.map((l) => l.level)) }),
  });
  // Wording cut to fit the plan's limits is said, never silent (F04-T06).
  const cut = [parsed.goal, ...blueprint.objectives.map((o) => o.text), ...blueprint.activities.flatMap((a) => [a.title, a.instructions])];
  if (cut.some(wasClipped)) {
    blueprint.issues = [
      ...(blueprint.issues ?? []),
      "Some wording was longer than the plan allows and was shortened where it ends with \"…\". Check it before you approve.",
    ];
  }
  return {
    blueprint,
    topic: topic || parsed.topic.trim(),
    words: opts.card.words.length ? opts.card.words : cleanWords(parsed.words),
    goal: opts.card.goal || parsed.goal.trim(),
  };
}

// ---------------------------------------------------------------------------
// The materials, written from the blueprint
// ---------------------------------------------------------------------------

/**
 * The component library (F04 PG-02), as the model is told it. Which one a
 * slide is follows from the activity it serves; nothing forces a component
 * onto every lesson, and most slides stay short.
 */
const COMPONENTS = `Components. Each slide is ONE of these; give it in "layout" and fill
only that component's fields (leave the others out):
- focus: one big idea - a title, at most one short line, a word or phrase to
  listen to ("say"), an emoji. A single new word, a question to the room, an
  instruction, a picture to talk about.
- concept: an explanation - a title and 2 to 4 "points", one rule or example
  each, under 100 characters. For explaining, demonstrating, guided discovery.
- vocab: several words at once - 3 to 6 "terms", each a word or short phrase,
  a short meaning (under 60 characters) and an emoji where one shows it.
- reading: a short "passage" to read together (2 to 5 sentences for
  beginners, at most about 600 characters for anyone) and 2 or 3 questions
  about it in "points". Their expected answers go in "answers".
- dialogue: 2 to 6 "lines" of a short exchange to read or act out, each with
  who says it - a role ("Waiter", "Friend"), never a learner's name or letter.
- compare: a small "table" - 2 or 3 column headings and 2 to 5 rows, each
  cell under 40 characters. For forms side by side (go / went) or comparing.
- discussion: 2 to 4 questions to talk about, in "points". For teenagers and
  adults; for younger learners, a focus slide with one question instead.
- check: a task the learners answer on screen, marked by the app (below).
- recap: what the lesson covered, 2 to 4 "points", at the end.

Icons: teenagers and adults see a drawn icon instead of the emoji. Give
"icon" one name from this list that shows the slide's idea, or leave it
empty when none fits: ${ICON_NAMES.join(", ")}.

The words for the learners go in these fields, never inside a picture. A
picture is optional: describe one ("picture") only where it helps.
"answers" is for the tutor only, like "notes": expected answers and model
responses for questions on the slide. Neither ever appears in a field the
learners see.

Check slides. At most one per activity, where the activity's check of
understanding is best done on screen - never every slide. Fill "check" with
its kind, a short title and the rounds for that kind only:
- choose: 3 to 5 sentences, each with exactly one gap "___", three
  different options, "answer" the index of the right one (0 to 2), "why" one
  short line.
- words: 3 to 5 rounds - a meaning (or a sentence with "___"), three
  different words, the right one's index, why.
- questions: 2 to 4 questions about the reading just before it, three
  different options, the right one's index, why.
- build: 2 to 4 sentences of 3 to 8 words, one word per entry, in the right
  order; "why" is about the order.
- catch: a "rule" ("Keep the things that already happened") and 6 to 10
  single words or short phrases, about half to keep (keep: true).
- order: 1 or 2 lists of 3 to 6 events in the order they happened, with why.
Every round must be unambiguously right or wrong: the app marks it.`;

/**
 * Who the slides are written for (F04 PG-03): tone, how much is on screen,
 * what the notes call the learners. The audit found one voice for everyone -
 * a 14-year-old at B1 got "robot, smart, app" and notes that said "Greet the
 * child". The youngest decides for a group, as everywhere in the planner,
 * without talking down to the oldest.
 */
const VOICE: Record<DeckTheme, string> = {
  young: `Who the slides are for: young children (about 4 to 7). Very few words on
screen - a word, or a line of three or four words; pictures, emoji and
actions carry the meaning. Vocab slides with 3 or 4 words, each with an
emoji. No grammar words on screen. Checks are short: choose, words or catch,
with familiar words. The notes say "the children" (or "the child" for one)
and are full of actions: point, mime, sing, clap.`,
  primary: `Who the slides are for: children at primary school (about 8 to 13). Short
sentences on screen; a story, a mission or a challenge running through the
lesson is welcome. Say an idea in the children's own words rather than with
grammar words on screen. The notes say "the children" (or "the child").`,
  teen: `Who the slides are for: teenagers (about 14 to 17). Never childish: no
"kids", "little ones", mascots, baby words or "Great job, superstar!", and
never "the child" in the notes - say "the student" or "the students".
Topics and examples from their world (their interests below, school,
friends, media, sport, technology), with words at their level - never
easier words because a topic is simple. Discussion and opinions are welcome;
grammar words are fine in an explanation.`,
  adult: `Who the slides are for: adults. Plain, respectful and practical, like a
good professional course: their goal and real situations (work, travel,
daily life). No games talk, no cartoon tone, emoji only where they help, and
never "the child" in the notes - say "the learner" or "the learners".
Vocabulary at their level and useful in their life; grammar words are fine
in an explanation.`,
};

/** The interests and the goal used, not only read (the audit: Minecraft was given and never used). */
const MAKE_IT_THEIRS = `Make it theirs. Work what they are into (given above) and what their lessons
are for into the lesson where it fits the objective naturally - at least one
example, reading, dialogue or discussion set in it - without making it the
topic. A speaking goal leans on dialogue, discussion and role-play; school
English on explanations, reading and checks; accent on listening ("say" on
focus and vocab slides) and lines to read aloud. Nothing is known beyond what
is given: never invent an interest.`;

/** The voice for these learners, or for the look the tutor chose. */
export function voiceFor(learners: Pick<Learner, "age">[], theme?: DeckTheme): string {
  return VOICE[theme ?? voiceBandOf(learners.map((l) => l.age))];
}

/** What every materials prompt says after the slides' order. */
const MATERIALS_TAIL = `${COMPONENTS}

The tutor's notes say what to do and what to ask, from the activity's
instructions, with its check where it comes - that is where the teaching
goes. The slide holds only what the learners need to see.

Printed sheets: a fill-the-gap worksheet (4 to 6 short sentences, each with
one gap "___" that one of the lesson's words fills), a colouring page of one
simple thing from the lesson, a match-the-word-to-the-picture list (each word
with one emoji that shows it plainly) and a tiny text to read with 3 questions
answered from it. They practise the lesson's objectives.

Videos: 2 to 4 searches the tutor can run, for both YouTube and Bilibili
(YouTube does not open in mainland China without a VPN). These are search
ideas, not links; the tutor checks a video before showing it.

${RULES}
- Results from the learners' practice are for the tutor: no score, mark or
  result on any slide or sheet.`;

const MATERIALS_SYSTEM = `You write the materials for one live English lesson
that is already designed: the slides a tutor shows and talks through, printed
sheets, and ideas for short videos to look up. The lesson's design -
objectives and activities in order, with minutes - is given. Follow it: do
not add, drop or reorder activities.

Slides: write the slides each activity needs, in the activities' order, and
give on each the id of the activity it is for. Activities need different
numbers of slides (a guide per activity is given): new words on a vocab
slide or one per focus slide, an explanation on a concept or compare slide,
a conversation or a role-play one dialogue or discussion slide, a check of
understanding a check slide, something done away from the screen at most one
prompt slide. An extension gets a slide only if it needs one. Choose each
slide's component from what its activity does and its practice level -
recognition: picking out (vocab, choose, words, catch); recall: producing
when prompted (build, a focus question, a dialogue to complete);
application: using it on their own (discussion, role-play, a reading to
talk about). Give each slide a label for what it does (part): warmup, words,
activity, speaking or wrapup. It is a label, not a place in a fixed order.
Use only as many slides as the activities need.

${MATERIALS_TAIL}`;

/**
 * When the design step failed on a lesson's first build: the slides are
 * planned here, in the order lessons had before designs existed, so the
 * tutor has a lesson rather than none (plans.ts startBuild says so).
 */
const MATERIALS_SYSTEM_PLAIN = `You write the materials for one live English lesson:
the slides a tutor shows and talks through, printed sheets, and ideas for
short videos to look up.

Slides: plan them yourself in a sensible order - a warm-up, the new words,
an activity, speaking, a wrap-up - as many as the lesson needs, each the
component that suits it. Give each a label for what it does (part): warmup,
words, activity, speaking or wrapup.
Leave "activity" empty on every slide: this lesson has no design to tie
slides to.

${MATERIALS_TAIL}`;

/**
 * A group: every child is kept busy. The slide is where the group works
 * together, and the tutor can reveal a step up on top of it for the ones
 * who are ready.
 */
const MIXED_LEVELS = `

This is a group, and children in a group are at different levels. On slides
where the activity's differentiation asks for a step up, also give "harder":
the same idea one step up for whoever is ready - harder words on the same
theme, a longer sentence, a question to answer instead of a word to repeat.
The tutor shows it after the first version, so the slide itself stays where
the whole group can work. Its line, if any, adds something - a question, a
second sentence - rather than repeating its title. Slides that only open or
close the lesson need none (null). Mention the step up in the notes.
Where the learners' levels differ (given above), the slide's own words are at
the group's typical level, and the notes say how to support whoever is below
it. Where the design gives support by learner letter, put it in the notes
for the activity; a letter never goes on the slide itself.`;

const ONE_CHILD = `

This is one child: give "harder" as null on every slide.`;

export type SlideDraft = Omit<Slide, "id">;

/**
 * What went wrong on the way and was put right, or could not be: slides that
 * came back unusable were written again on their own (repaired); those that
 * still were not usable are plain one-idea slides now (fellBack), or were
 * left out when nothing in them could be shown (dropped). The rest of the
 * lesson is kept either way (F04 PG-08, safeguard D).
 */
export type Recovery = {
  repaired: number;
  fellBack: number;
  dropped: number;
  /** For the tutor, in plain words; absent when nothing went wrong. */
  note?: string;
};

export type BuiltMaterials = {
  topic: string;
  words: string[];
  goal: string;
  /** Review worked in from the children's practice, kept apart from the goal. */
  review: string[];
  slides: Slide[];
  videos: VideoIdea[];
  sheets: Sheet[];
  recovery: Recovery;
};

/** No lesson has more slides than this, whatever its plan: the slide editor holds 30. */
export const SLIDES_HARD_MAX = 30;

const TALK_TYPES = new Set<string>(["conversation", "role_play", "discussion"]);

/**
 * How many slides one activity may take, from what it is and how long: a
 * conversation needs a prompt, not a deck; ten minutes of new words and
 * practice can use several. An extension gets at most one.
 */
export function activitySlides(a: Pick<BlueprintActivity, "type" | "minutes" | "optional">): { min: number; max: number } {
  if (a.optional) return { min: 0, max: 1 };
  if (TALK_TYPES.has(a.type)) return { min: 1, max: 2 };
  return { min: 1, max: Math.min(5, Math.max(1, Math.ceil(a.minutes / 3))) };
}

/**
 * How many slides a lesson may have (F04 PG-01): what its activities need,
 * not a number per lesson length. Three long talking activities get a few
 * slides; new words, an explanation and two checks get more. One over the
 * activities' sum, for a title or a recap; never fewer than 3 or more than
 * SLIDES_HARD_MAX. Without a plan, the older cap by length.
 */
export function slideBudget(bp: Pick<LessonBlueprint, "activities"> | undefined, minutes: number): number {
  if (!bp?.activities.length) return Math.min(SLIDES_HARD_MAX, slidesMax(minutes));
  const sum = bp.activities.reduce((n, a) => n + activitySlides(a).max, 0);
  return Math.max(3, Math.min(SLIDES_HARD_MAX, sum + 1));
}

/** The guide per activity, as the model reads it. */
function describeBudget(bp: LessonBlueprint): string {
  const lines = bp.activities.map((a) => {
    const { min, max } = activitySlides(a);
    return `- ${a.id} ${a.title} (${a.minutes} min): ${min === max ? max : `${min} to ${max}`}`;
  });
  return `Slides per activity (a guide, not a quota):\n${lines.join("\n")}`;
}

/**
 * How a check slide is played (F05 safeguard A), from the practice level of
 * its activity: picking out is still practice - hints and another go;
 * producing or using it is a check - an answer of their own first.
 */
export function checkMode(practice: BlueprintActivity["practice"] | undefined): LiveCheck["mode"] {
  return practice === "recall" || practice === "application" ? "check" : "practice";
}

/** Each failing slide is written again on its own, at most this many per build. */
const REPAIRS_MAX = 3;

/** The system prompt for the materials: what to write, for whom, in which voice. */
function materialsSystem(opts: { learners: Learner[]; blueprint?: LessonBlueprint; teaching?: Teaching; theme?: DeckTheme }): string {
  return withTeaching(
    withProgrammes(
      `${opts.blueprint ? MATERIALS_SYSTEM : MATERIALS_SYSTEM_PLAIN}\n\n${voiceFor(opts.learners, opts.theme)}\n\n${MAKE_IT_THEIRS}` +
        (opts.learners.length > 1 ? MIXED_LEVELS : ONE_CHILD),
      opts.learners,
    ),
    opts.teaching,
    "lesson",
  );
}

/**
 * The materials for one card, written from its blueprint. When rebuilding,
 * `keep` holds the slides the tutor changed by hand: they stay exactly where
 * they are, and only the others are written again. How many slides the
 * lesson has is the activities' choice (slideBudget).
 *
 * A slide whose component came back unusable is written again on its own
 * (up to REPAIRS_MAX, side by side); one that still is not usable becomes a
 * plain slide. The lesson is never lost for one bad slide.
 */
export async function buildMaterials(opts: {
  learners: Learner[];
  minutes: number;
  card: Pick<PlanCard, "topic" | "words" | "goal" | "reviewSkipped">;
  /**
   * The design the slides are written from. Absent only when the design step
   * failed on a first build (plans.ts): the slides are then planned here,
   * the way lessons were made before designs existed.
   */
  blueprint?: LessonBlueprint;
  /** This build only: never stored as a default. */
  wish?: string;
  keep?: { index: number; slide: Slide }[];
  current?: Slide[];
  /** The slides before this build: their check ids carry over (carryChecks). */
  previous?: Slide[];
  teaching?: Teaching;
  /** What the tutor set for this lesson only. */
  brief?: LessonBrief;
  /** The tutor's attached resources, quoted as data (F09, resourceGrounding.ts). */
  resources?: { prompt: string };
  /** The look the tutor chose; absent: from the learners' ages. */
  theme?: DeckTheme;
}): Promise<BuiltMaterials> {
  const bp = opts.blueprint;
  const max = slideBudget(bp, opts.minutes);
  const keep = (opts.keep ?? []).filter((k) => k.index < max);
  const room = Math.max(1, max - keep.length);
  const topic = opts.card.topic.trim();

  const user = [
    describeLearners(opts.learners),
    `Lesson: ${opts.minutes} minutes. At most ${room} slides to write - fewer when the activities need fewer.`,
    topic ? `Topic: ${topic}` : "Topic: not chosen - pick one that suits these learners.",
    opts.card.words.length ? `Words to learn: ${opts.card.words.join(", ")}` : "",
    opts.card.goal ? `Goal: ${opts.card.goal}` : "",
    bp ? describeBlueprint(bp) : describeBrief(opts.brief),
    bp ? describeBudget(bp) : "",
    opts.current?.length
      ? `The slides as they are now:\n${opts.current
          .map((s, i) => `${i + 1}. [${s.part}${s.layout ? `, ${s.layout}` : ""}${s.activityId ? `, ${s.activityId}` : ""}] ${s.title}${s.text ? ` - ${s.text}` : ""}`)
          .join("\n")}`
      : "",
    keep.length
      ? `The tutor changed these slides by hand. They stay exactly where they are; do not write them again:\n${keep
          .map((k) => `slide ${k.index + 1}: [${k.slide.part}] ${k.slide.title}`)
          .join("\n")}\nWrite the other slides, in order, to fit around them.`
      : "",
    describeTeaching(opts.teaching, "lesson"),
    opts.resources?.prompt ?? "",
    opts.wish ? `The tutor asks: ${opts.wish}` : "",
  ]
    .filter(Boolean)
    .join("\n\n");

  const parsed = await complete({
    system: materialsSystem({ learners: opts.learners, blueprint: bp, teaching: opts.teaching, theme: opts.theme }),
    user,
    schema: MaterialsSchema,
    schemaName: "LessonMaterials",
    // 12000 cut the slides off on production (14-15 Dec: 4 attempts at
    // exactly 12000 out, from about 9500 in), each costing a retry and then
    // the slow fallback, which sometimes timed out too and failed the build.
    // Answers that fit ran to 10400. Only the tokens used are paid for.
    maxTokens: 24000,
    effort: "low",
    timeoutMs: 110_000,
    ...WRITING,
  });
  const lessonTopic = topic || parsed.topic.trim();

  const activities = new Map(bp?.activities.map((a) => [a.id, a]) ?? []);
  const written = parsed.slides.slice(0, room).map((raw) => {
    // A slide is tied only to an activity the design has.
    const activity = activities.get(raw.activity.trim());
    const ctx: CleanContext = { topic: lessonTopic, activity, strict: true };
    return { raw, activity, ctx, ...cleanSlideReport(fromModel(raw), ctx) };
  });

  // The ones that came back unusable, written again one by one.
  const failing = written.filter((w) => w.problem).slice(0, REPAIRS_MAX);
  const recovery: Recovery = { repaired: 0, fellBack: 0, dropped: 0 };
  if (failing.length) {
    const lesson = written.map((w) => ({ part: w.raw.part, title: w.slide?.title || w.raw.title }));
    await Promise.allSettled(
      failing.map(async (w) => {
        const again = await writeOneSlide({
          learners: opts.learners,
          card: { ...opts.card, topic: lessonTopic },
          lesson,
          index: written.indexOf(w),
          now: w.raw,
          wish: `This slide came back incomplete (${w.problem}). Write it again as a ${w.raw.layout} slide with every field that component needs, or as a focus slide if that suits the activity better.`,
          teaching: opts.teaching,
          blueprint: bp,
          activity: w.activity,
          theme: opts.theme,
          ctx: w.ctx,
        });
        if (again.slide && !again.problem) {
          w.slide = again.slide;
          w.problem = undefined;
          recovery.repaired++;
        }
      }),
    );
  }
  const kept = written.filter((w) => w.slide);
  recovery.dropped = written.length - kept.length;
  const fellBack = kept.flatMap((w, i) => (w.problem ? [i] : []));
  recovery.fellBack = fellBack.length;

  let drafts = kept.map((w) => ({ ...w.slide!, ...(w.activity && { activityId: w.activity.id }) }));
  if (!drafts.length) {
    // Nothing usable came back: the plan's own activities, one plain slide
    // each, rather than no lesson at all.
    if (!bp) throw new Error("The lesson came back without slides. Try again.");
    drafts = bp.activities
      .filter((a) => !a.optional)
      .map((a) => ({ part: "activity" as const, title: cut(a.title, L.title), notes: cut(a.instructions, 500), activityId: a.id }));
    recovery.fellBack = drafts.length;
  }
  const slides = carryChecks(mergeKept(drafts, keep, drafts.length + keep.length), opts.previous);
  // Where the plain ones ended up, counted among the slides written now.
  const keptIds = new Set(keep.map((k) => k.slide.id));
  const freshAt = slides.flatMap((s, i) => (keptIds.has(s.id) ? [] : [i]));
  recovery.note = recoveryNote(
    kept.length ? fellBack.map((i) => freshAt[i]) : freshAt,
    recovery.dropped,
    !kept.length,
  );

  const words = opts.card.words.length ? opts.card.words : cleanWords(parsed.words);
  return {
    topic: lessonTopic,
    words,
    goal: opts.card.goal || parsed.goal.trim(),
    // From the design's review objectives, which exist only when the record was sent.
    review: bp ? cleanReview(reviewLines(bp), opts.card.reviewSkipped ?? []) : [],
    slides,
    videos: cleanVideos(parsed.videos),
    sheets: makeSheets(lessonTopic, words, parsed.worksheet, parsed.coloring, parsed),
    recovery,
  };
}

/** What the tutor is told when part of a lesson could not be written as asked. */
export function recoveryNote(plain: number[], dropped: number, fromPlan = false): string | undefined {
  const parts: string[] = [];
  if (fromPlan) {
    parts.push("The slides came back unusable, so each activity of the plan has one plain slide with its instructions. Rewrite them, or the whole lesson, when you can.");
  } else if (plain.length) {
    const which = plain.map((i) => i + 1);
    const list = which.length === 1 ? `Slide ${which[0]}` : `Slides ${which.slice(0, -1).join(", ")} and ${which[which.length - 1]}`;
    parts.push(
      `${list} came back incomplete and could not be written again, so ${which.length === 1 ? "it is a plain slide" : "they are plain slides"} now. Use "Rewrite" on ${which.length === 1 ? "it" : "them"}, or change ${which.length === 1 ? "it" : "them"} by hand.`,
    );
  }
  if (dropped) parts.push(`${dropped === 1 ? "One slide" : `${dropped} slides`} came back empty and ${dropped === 1 ? "was" : "were"} left out.`);
  return parts.length ? parts.join(" ") : undefined;
}

const EXTRA_SYSTEM = `You write two printed sheets for an English lesson that
already exists: a match-the-word-to-the-picture list (each word with one emoji
that shows it plainly) and a tiny text to read with 3 questions answered from it.

${RULES}`;

/**
 * Match and reading for a card built before those sheets existed, so a tutor
 * who ticks them does not have to rebuild the whole lesson.
 */
export async function buildExtraSheets(opts: {
  learners: Learner[];
  card: Pick<PlanCard, "topic" | "words" | "goal">;
  teaching?: Teaching;
}): Promise<Sheet[]> {
  const parsed = await complete({
    system: withTeaching(withProgrammes(EXTRA_SYSTEM, opts.learners), opts.teaching, "sheets"),
    user: [
      describeLearners(opts.learners),
      `Topic: ${opts.card.topic}. Words: ${opts.card.words.join(", ")}. Goal: ${opts.card.goal}`,
      describeTeaching(opts.teaching, "sheets"),
    ]
      .filter(Boolean)
      .join("\n\n"),
    schema: ExtraSheetsSchema,
    schemaName: "ExtraSheets",
    maxTokens: 2000,
    effort: "low",
    timeoutMs: 60_000,
    ...WRITING,
  });
  return extraSheets(opts.card.topic, parsed);
}

/** The kept slides back at their places, the new ones around them in order. */
export function mergeKept(
  written: SlideDraft[],
  keep: { index: number; slide: Slide }[],
  total: number,
): Slide[] {
  const out: Slide[] = [];
  const fresh = [...written];
  const kept = new Map(keep.map((k) => [k.index, k.slide]));
  const length = Math.max(total, ...keep.map((k) => k.index + 1));
  for (let i = 0; i < length; i++) {
    const own = kept.get(i);
    if (own) out.push(own);
    else if (fresh.length) out.push({ id: randomUUID(), ...fresh.shift()! });
  }
  // Whatever did not fit before the last kept slide goes on the end.
  for (const s of fresh) out.push({ id: randomUUID(), ...s });
  return out;
}

/**
 * Check ids kept across a rebuild (F04, F06 PE-08). A check written afresh
 * for the same activity and the same kind of task as one the lesson had
 * takes over that one's id, one version up when the task changed, so
 * answers given to the earlier version still point at it and say which
 * version they answered. A check already on the slides (a kept slide) keeps
 * its own, and no id is handed out twice.
 */
export function carryChecks(slides: Slide[], previous: Slide[] | undefined): Slide[] {
  if (!previous?.length) return slides;
  const had = new Set(previous.flatMap((p) => (p.check ? [p.check.id] : [])));
  const taken = new Set(slides.flatMap((s) => (s.check && had.has(s.check.id) ? [s.check.id] : [])));
  const pool = previous.filter((p) => p.check && p.activityId && !taken.has(p.check.id));
  return slides.map((s) => {
    if (!s.check || !s.activityId || had.has(s.check.id)) return s;
    const at = pool.findIndex((p) => p.activityId === s.activityId && p.check!.exercise.kind === s.check!.exercise.kind);
    if (at < 0) return s;
    const before = pool.splice(at, 1)[0].check!;
    const same = JSON.stringify(before.exercise) === JSON.stringify(s.check.exercise);
    return { ...s, check: { ...s.check, id: before.id, version: before.version + (same ? 0 : 1) } };
  });
}

const ONE_SLIDE_SYSTEM = `You rewrite one slide of a live English lesson, as the
tutor asks. Keep it in its part of the lesson and in the lesson's topic, and
keep its component unless the tutor asks for another or another suits the
activity clearly better.

${COMPONENTS}

${RULES}`;

/**
 * One slide written on its own: the tutor's "Rewrite", or a slide that came
 * back unusable in a build (buildMaterials). One model call. The check's id
 * stays (ctx.old); the result is cleaned exactly like a whole lesson's.
 */
async function writeOneSlide(opts: {
  learners: Learner[];
  card: Pick<PlanCard, "topic" | "words" | "goal">;
  /** The lesson's slides, for context: part and title. */
  lesson: { part: string; title: string }[];
  index: number;
  /** The slide as it is now, as the model writes slides. */
  now: unknown;
  wish: string;
  teaching?: Teaching;
  blueprint?: LessonBlueprint;
  activity?: BlueprintActivity;
  theme?: DeckTheme;
  ctx: CleanContext;
}): Promise<{ slide: SlideDraft | null; problem?: string }> {
  const a = opts.activity;
  const user = [
    describeLearners(opts.learners),
    `Topic: ${opts.card.topic}. Words: ${opts.card.words.join(", ")}. Goal: ${opts.card.goal}`,
    a
      ? `The slide is for this activity - keep it in it: ${a.title} (${a.type}${a.practice ? `, ${a.practice}` : ""}). Tutor: ${a.instructions}${a.check ? ` Check: ${a.check}` : ""}`
      : "",
    `The lesson:\n${opts.lesson.map((s, i) => `${i + 1}. [${s.part}] ${s.title}`).join("\n")}`,
    `Slide ${opts.index + 1} now: ${JSON.stringify(opts.now)}`,
    describeTeaching(opts.teaching, "lesson"),
    `The tutor asks: ${opts.wish}`,
  ]
    .filter(Boolean)
    .join("\n\n");
  const parsed = await complete({
    system: withTeaching(
      withProgrammes(
        `${ONE_SLIDE_SYSTEM}\n\n${voiceFor(opts.learners, opts.theme)}` + (opts.learners.length > 1 ? MIXED_LEVELS : ONE_CHILD),
        opts.learners,
      ),
      opts.teaching,
      "lesson",
    ),
    user,
    schema: SlideSchema,
    schemaName: "Slide",
    maxTokens: 3000,
    effort: "low",
    timeoutMs: 60_000,
    ...WRITING,
  });
  return cleanSlideReport(fromModel(parsed), opts.ctx);
}

/** A stored slide as the model writes slides: what a rewrite starts from. */
function modelView(s: Slide): Record<string, unknown> {
  const ex = s.check?.exercise;
  return {
    layout: s.layout ?? "focus",
    part: s.part,
    title: s.title,
    text: s.text ?? "",
    say: s.say ?? "",
    notes: s.notes ?? "",
    ...(s.points && { points: s.points }),
    ...(s.terms && { terms: s.terms }),
    ...(s.passage && { passage: s.passage }),
    ...(s.lines && { lines: s.lines }),
    ...(s.table && { table: s.table }),
    ...(ex && { check: { kind: ex.kind, title: ex.title, ...(ex.kind === "catch" && { rule: ex.rule }), [ex.kind]: ex.rounds } }),
    ...(s.answers && { answers: s.answers }),
    harder: s.harder ?? null,
  };
}

/** One slide again, as the tutor asks. Its check keeps its id; a changed task is one version up. */
export async function rebuildSlide(opts: {
  learners: Learner[];
  card: Pick<PlanCard, "topic" | "words" | "goal">;
  slides: Slide[];
  index: number;
  /** This rewrite only: never stored as a default. */
  wish: string;
  teaching?: Teaching;
  /** The card's design: the slide stays within its activity. */
  blueprint?: LessonBlueprint;
  theme?: DeckTheme;
}): Promise<Slide> {
  const old = opts.slides[opts.index];
  const activity = opts.blueprint?.activities.find((a) => a.id === old.activityId);
  const { slide } = await writeOneSlide({
    learners: opts.learners,
    card: opts.card,
    lesson: opts.slides,
    index: opts.index,
    now: modelView(old),
    wish: opts.wish,
    teaching: opts.teaching,
    blueprint: opts.blueprint,
    activity,
    theme: opts.theme,
    ctx: { topic: opts.card.topic, activity, old: old.check, strict: true },
  });
  if (!slide) throw new Error("The slide came back empty. Try again.");
  // The part is the tutor's lesson's, not the rewrite's.
  return { id: old.id, ...slide, part: old.part, ...(old.activityId && { activityId: old.activityId }) };
}

function clip(text: string | undefined, max: number): string | undefined {
  const t = (text ?? "").trim().replace(/[ \t]+/g, " ");
  if (!t) return undefined;
  return t.length > max ? `${t.slice(0, max - 1).trimEnd()}…` : t;
}

/**
 * A slide as it comes in: from the model (fromModel) or from the tutor's
 * editor. A check slide's task comes in as `exercise`: the stored one as
 * edited, or the one the model wrote (exerciseOfModel).
 */
export type SlideInput = {
  part: string;
  layout?: string;
  title?: string;
  text?: string;
  say?: string;
  emoji?: string;
  picture?: string;
  notes?: string;
  harder?: { title?: string; text?: string; say?: string } | null;
  points?: (string | null | undefined)[];
  terms?: (Partial<SlideTerm> | null | undefined)[];
  passage?: string;
  lines?: ({ who?: string; line?: string } | null | undefined)[];
  table?: { head?: (string | null)[]; rows?: ((string | null)[] | null)[] } | null;
  answers?: (string | null | undefined)[];
  exercise?: unknown;
  /** The composition the tutor chose (types.ts SLIDE_VARIANTS); the deck picks one otherwise. */
  variant?: string;
  /** A name from the bundled icon set (icons.ts); anything else is dropped. */
  icon?: string;
};

export type CleanContext = {
  /** The lesson's topic: an exercise's own `topic`. */
  topic?: string;
  /** The plan's activity the slide is for: a check's objectives and mode. */
  activity?: Pick<BlueprintActivity, "objectives" | "practice">;
  /** The check this slide had: its id stays, its version goes up when the task changed. */
  old?: LiveCheck;
  /**
   * Written by the model: a round that is not right is left out and the
   * options are shuffled; a component missing what it needs fails. Typed by
   * the tutor (not strict): kept as typed, and the lesson checks say what is
   * wrong - a tutor's edit is never silently thrown away.
   */
  strict?: boolean;
};

/** The model's slide as it comes in: its task made into one Exercise. */
function fromModel(raw: RawSlide): SlideInput {
  const { check, activity: _activity, ...rest } = raw;
  void _activity;
  return { ...rest, ...(check && { exercise: exerciseOfModel(check) }) };
}

/** The model's task (its rounds under the kind's own name) as one exercise to clean. */
export function exerciseOfModel(c: RawCheckT): Record<string, unknown> {
  const rounds = ((c[c.kind] ?? []) as unknown[]).filter(Boolean);
  return { kind: c.kind, title: c.title, ...(c.kind === "catch" && { rule: c.rule ?? "" }), rounds };
}

const str = (v: unknown, max: number) => (typeof v === "string" ? cut(v, max) : "");
const strs = (v: unknown, n: number, max: number) => (Array.isArray(v) ? v.slice(0, n).map((x) => str(x, max)) : []);
const int = (v: unknown) => (typeof v === "number" && Number.isInteger(v) ? v : typeof v === "string" && /^\d+$/.test(v.trim()) ? Number(v) : -1);
const distinct = (xs: string[]) => new Set(xs.map((x) => x.toLowerCase())).size === xs.length;

/** Three options and the right one's index, shuffled so the right one is not always first. */
function shuffled<T extends { options: string[]; answer: number }>(r: T): T {
  const s = shuffleOptions({ sentence: "___", options: r.options, answer: r.answer, why: "" });
  return { ...r, options: s.options, answer: s.answer };
}

/**
 * A check slide's exercise in the homework's own shape (F04 safeguard A):
 * one of LIVE_KINDS, every round in the shape the marking code reads. Strict
 * (the model's): rounds validated against the homework's round schemas
 * (exercises.ts), a round that is not right left out, options shuffled, and
 * an exercise with problems left (exerciseProblems) refused. Not strict (the
 * tutor's): the shape only - what is wrong is shown by the lesson checks.
 */
export function cleanExercise(raw: unknown, topic: string, strict: boolean): Exercise | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const kind = r.kind as LiveKind;
  if (!LIVE_KINDS.includes(kind)) return null;
  const title = str(r.title, L.check.title) || EXERCISE_LABEL[kind];
  const head = { title, topic: str(r.topic, 60) || cut(topic, 60) || title };
  const list = (Array.isArray(r.rounds) ? r.rounds : [])
    .slice(0, L.check.rounds)
    .filter((x): x is Record<string, unknown> => Boolean(x) && typeof x === "object");
  // A tutor's round without a "why" says the right answer instead.
  const why = (v: unknown, right: string | undefined) => str(v, 200) || (strict ? "" : (right ?? ""));
  let ex: Exercise;
  if (kind === "choose") {
    let rounds = list.map((x) => {
      const options = strs(x.options, 4, 30);
      const answer = int(x.answer);
      return { sentence: str(x.sentence, 160).replace(/_{2,}/g, "___"), options, answer, why: why(x.why, options[answer]) };
    });
    if (strict) rounds = rounds.filter((x) => Choose.safeParse(x).success && x.sentence.split("___").length === 2 && distinct(x.options)).map(shuffled);
    ex = { kind, ...head, rounds };
  } else if (kind === "words") {
    let rounds = list.map((x) => {
      const options = strs(x.options, 4, 30);
      const answer = int(x.answer);
      return { meaning: str(x.meaning, 160), options, answer, why: why(x.why, options[answer]) };
    });
    if (strict) rounds = rounds.filter((x) => Words.safeParse(x).success && distinct(x.options)).map(shuffled);
    ex = { kind, ...head, rounds };
  } else if (kind === "questions") {
    let rounds = list.map((x) => {
      const options = strs(x.options, 4, 40);
      const answer = int(x.answer);
      return { question: str(x.question, 160), options, answer, why: why(x.why, options[answer]) };
    });
    if (strict) rounds = rounds.filter((x) => Question.safeParse(x).success && distinct(x.options)).map(shuffled);
    ex = { kind, ...head, rounds };
  } else if (kind === "build") {
    let rounds = list.map((x) => {
      const answer = strs(x.answer, 8, 24);
      return { answer, why: why(x.why, answer.join(" ")) };
    });
    if (strict) rounds = rounds.filter((x) => Build.safeParse(x).success && x.answer.every(Boolean));
    ex = { kind, ...head, rounds };
  } else if (kind === "catch") {
    let rounds = list.map((x) => ({ word: str(x.word, 24), keep: x.keep === true }));
    if (strict) {
      const seen = new Set<string>();
      rounds = rounds.filter((x) => Catch.safeParse(x).success && !seen.has(x.word.toLowerCase()) && Boolean(seen.add(x.word.toLowerCase())));
    }
    ex = { kind, ...head, rule: str(r.rule, 70), rounds };
  } else {
    let rounds = list.map((x) => {
      const events = strs(x.events, 6, 90);
      return { events, why: why(x.why, events.join(" → ")) };
    });
    if (strict) rounds = rounds.filter((x) => Order.safeParse(x).success && distinct(x.events));
    ex = { kind: "order", ...head, rounds };
  }
  if (!ex.rounds.length) return null;
  if (strict && exerciseProblems(ex).length) return null;
  return ex;
}

/** The live check a slide carries: the stable id and version, the mode and objectives from the plan. */
function liveCheckOf(exercise: Exercise, ctx: CleanContext): LiveCheck {
  const old = ctx.old;
  const changed = !old || JSON.stringify(old.exercise) !== JSON.stringify(exercise);
  const objectiveIds = ctx.activity?.objectives.length ? ctx.activity.objectives : old?.objectiveIds;
  return {
    id: old?.id ?? randomUUID(),
    version: old ? old.version + (changed ? 1 : 0) : 1,
    exercise,
    mode: ctx.activity ? checkMode(ctx.activity.practice) : (old?.mode ?? "practice"),
    ...(objectiveIds?.length && { objectiveIds: [...objectiveIds] }),
  };
}

/** Non-empty lines, each cut to length, at most `n`. */
function items(v: (string | null | undefined)[] | undefined, n: number, max: number): string[] {
  return (v ?? []).map((x) => (typeof x === "string" ? cut(x, max) : "")).filter(Boolean).slice(0, n);
}

type Component = { fields: Partial<SlideDraft> } | { problem: string };

/**
 * The fields of one component, cleaned and cut to COMPONENT_LIMITS, or what
 * is missing from it in plain words. The model's must be complete; the
 * tutor's need only something to show.
 */
function componentOf(layout: SlideLayout, raw: SlideInput, ctx: CleanContext): Component {
  const least = ctx.strict ? 2 : 1;
  const points = items(raw.points, L.points.count, L.points.length);
  switch (layout) {
    case "focus":
      return { fields: {} };
    case "concept":
    case "discussion":
    case "recap":
      return points.length
        ? { fields: { points } }
        : { problem: layout === "discussion" ? "the questions to talk about were missing" : layout === "recap" ? "the recap was empty" : "the explanation was empty" };
    case "vocab": {
      const seen = new Set<string>();
      const terms: SlideTerm[] = [];
      for (const t of raw.terms ?? []) {
        const word = str(t?.word, L.terms.word);
        if (!word || seen.has(word.toLowerCase())) continue;
        seen.add(word.toLowerCase());
        const meaning = str(t?.meaning, L.terms.meaning);
        const emoji = str(t?.emoji, 16);
        const say = str(t?.say, 80);
        terms.push({ word, ...(meaning && { meaning }), ...(emoji && { emoji }), ...(say && { say }) });
      }
      return terms.length >= least ? { fields: { terms: terms.slice(0, L.terms.count) } } : { problem: "the word list was empty" };
    }
    case "reading": {
      const passage = str(raw.passage, L.passage);
      return passage.length >= (ctx.strict ? 20 : 1)
        ? { fields: { passage, ...(points.length && { points }) } }
        : { problem: "the text to read was missing" };
    }
    case "dialogue": {
      const lines = (raw.lines ?? [])
        .map((l) => ({ who: str(l?.who, L.lines.who), line: str(l?.line, L.lines.line) }))
        .filter((l) => l.line)
        .slice(0, L.lines.count);
      return lines.length >= least ? { fields: { lines } } : { problem: "the dialogue had fewer than two lines" };
    }
    case "compare": {
      const head = (raw.table?.head ?? []).slice(0, L.table.cols).map((c) => str(c, L.table.cell));
      const width = head.length;
      const rows = (raw.table?.rows ?? [])
        .map((row) => Array.from({ length: width }, (_, i) => str(row?.[i], L.table.cell)))
        .filter((row) => row.some(Boolean))
        .slice(0, L.table.rows);
      return width >= 2 && head.some(Boolean) && rows.length
        ? { fields: { table: { head, rows } } }
        : { problem: "the table was incomplete" };
    }
    case "check": {
      const exercise = cleanExercise(raw.exercise, ctx.topic ?? "", Boolean(ctx.strict));
      return exercise ? { fields: { check: liveCheckOf(exercise, ctx) } } : { problem: "the quiz had no usable questions" };
    }
  }
}

/** Something to show on a plain slide made from a component that did not work. */
function firstWords(raw: SlideInput): string | undefined {
  const ex = raw.exercise as { title?: unknown } | undefined;
  const candidates = [
    raw.points?.find((p) => typeof p === "string" && p.trim()),
    raw.terms?.find((t) => t?.word?.trim())?.word,
    raw.passage?.split(/(?<=[.!?])\s/)[0],
    raw.lines?.find((l) => l?.line?.trim())?.line,
    typeof ex?.title === "string" ? ex.title : undefined,
  ];
  return candidates.find((c): c is string => typeof c === "string" && Boolean(c.trim()));
}

/**
 * A slide as it may be shown (F04 PG-08), and what was wrong with it. Its
 * component is cleaned and held to COMPONENT_LIMITS; a component that is not
 * usable makes it a plain one-idea slide, with `problem` saying why. Null
 * only when nothing at all can be shown.
 */
export function cleanSlideReport(raw: SlideInput, ctx: CleanContext = {}): { slide: SlideDraft | null; problem?: string } {
  const asked: SlideLayout = SLIDE_LAYOUTS.includes(raw.layout as SlideLayout) ? (raw.layout as SlideLayout) : "focus";
  const component = componentOf(asked, raw, ctx);
  const problem = "problem" in component ? component.problem : undefined;
  const layout: SlideLayout = problem ? "focus" : asked;
  const fields = "fields" in component ? component.fields : {};
  let title = clip(raw.title, L.title);
  const text = clip(raw.text, L.text);
  if (problem && !title) {
    title = clip(firstWords(raw), L.title);
  } else if (!title && fields.check) {
    title = clip(fields.check.exercise.title, L.title);
  }
  const shows = Boolean(title || text || (layout !== "focus" && Object.keys(fields).length));
  if (!shows) return { slide: null, ...(problem && { problem }) };
  const say = clip(raw.say, 80);
  const harder = cleanStep(raw.harder);
  const answers = items(raw.answers, L.answers.count, L.answers.length);
  // Only a composition of this slide's own layout; anything else is the deck's to choose.
  const variant = typeof raw.variant === "string" && SLIDE_VARIANTS[layout].includes(raw.variant) ? raw.variant : undefined;
  const slide: SlideDraft = {
    part: (SLIDE_PARTS as readonly string[]).includes(raw.part) ? (raw.part as SlidePart) : "activity",
    ...(layout !== "focus" && { layout }),
    title: title ?? "",
    ...(text && { text }),
    ...(say && say.split(" ").length <= 8 && { say }),
    ...(clip(raw.emoji, 16) && { emoji: clip(raw.emoji, 16) }),
    ...(clip(raw.picture, 300) && { picture: clip(raw.picture, 300) }),
    ...(clip(raw.notes, 500) && { notes: clip(raw.notes, 500) }),
    ...fields,
    ...(answers.length && { answers }),
    ...(harder && { harder }),
    ...(variant && { variant }),
    ...(isIconName(raw.icon) && { icon: raw.icon }),
  };
  return { slide, ...(problem && { problem }) };
}

/** A slide as it may be shown: short, and never empty. Null when there is nothing to show. */
export function cleanSlide(raw: SlideInput, ctx: CleanContext = {}): SlideDraft | null {
  return cleanSlideReport(raw, ctx).slide;
}

/** The step up, if it says anything at all. */
function cleanStep(raw: { title?: string; text?: string; say?: string } | null | undefined): SlideStep | undefined {
  if (!raw) return undefined;
  const title = clip(raw.title, 60);
  const same = (a?: string, b?: string) => Boolean(a && b && a.replace(/\W/g, "").toLowerCase() === b.replace(/\W/g, "").toLowerCase());
  // A line that only repeats the title says nothing more.
  const text = same(clip(raw.text, 200), title) ? undefined : clip(raw.text, 200);
  if (!title && !text) return undefined;
  const say = clip(raw.say, 80);
  return { ...(title && { title }), ...(text && { text }), ...(say && say.split(" ").length <= 12 && { say }) };
}

function cleanVideos(videos: VideoIdea[]): VideoIdea[] {
  const out: VideoIdea[] = [];
  for (const v of videos) {
    const query = v.query.trim();
    if (!query || out.some((o) => o.platform === v.platform && o.query === query)) continue;
    out.push({ platform: v.platform, query, what: v.what.trim() });
  }
  return out.slice(0, 4);
}

/**
 * The printed pages. Word cards are the lesson's words, made here. A
 * worksheet line counts only with exactly one gap and an answer that fits
 * it; a colouring page always has its word, with or without a drawing.
 */
export function makeSheets(
  topic: string,
  words: string[],
  worksheet: { line: string; answer: string }[],
  coloring: { word: string; picture: string },
  extra?: ExtraSheets,
): Sheet[] {
  const sheets: Sheet[] = [];
  if (words.length) sheets.push({ id: randomUUID(), kind: "wordcards", title: `${topic}: word cards`, items: words });
  const lines = worksheet
    .map((w) => ({ line: w.line.trim().replace(/_{2,}/g, "___"), answer: w.answer.trim() }))
    .filter((w) => w.line.split("___").length === 2 && w.answer && w.answer.split(" ").length <= 3)
    .slice(0, 6);
  if (lines.length >= 3) {
    sheets.push({
      id: randomUUID(),
      kind: "worksheet",
      title: `${topic}: fill the gaps`,
      items: lines.map((l) => l.line),
      answers: lines.map((l) => l.answer),
    });
  }
  sheets.push({
    id: randomUUID(),
    kind: "coloring",
    title: `${topic}: colour it in`,
    items: [coloring.word.trim() || words[0] || topic],
    picture: coloring.picture.trim(),
  });
  const search = wordSearch(topic, words);
  if (search) sheets.push(search);
  if (extra) sheets.push(...extraSheets(topic, extra));
  return sheets;
}

/** Match and reading, only where there is enough of each to be a page. */
function extraSheets(topic: string, extra: ExtraSheets): Sheet[] {
  const out: Sheet[] = [];
  const pairs = extra.match
    .map((p) => ({ word: p.word.trim(), emoji: p.emoji.trim() }))
    .filter((p, i, all) => p.word && p.emoji && all.findIndex((q) => q.word.toLowerCase() === p.word.toLowerCase()) === i)
    .slice(0, 6);
  if (pairs.length >= 3) {
    out.push({ id: randomUUID(), kind: "match", title: `${topic}: match the word and the picture`, items: pairs.map((p) => p.word), pairs });
  }
  const reading = extra.reading;
  const qs = (reading?.questions ?? []).filter((q) => q.question.trim() && q.answer.trim()).slice(0, 4);
  if (reading && reading.text.trim() && qs.length >= 2) {
    out.push({
      id: randomUUID(),
      kind: "reading",
      title: `${topic}: read and answer`,
      text: reading.text.trim(),
      items: qs.map((q) => q.question.trim()),
      answers: qs.map((q) => q.answer.trim()),
    });
  }
  return out;
}

/**
 * A word search made here from the lesson's words, never by the model: left
 * to right and top to bottom only, which a six-year-old can find. The same
 * words always give the same grid.
 */
export function wordSearch(topic: string, words: string[]): Sheet | null {
  const wanted = words
    .map((w) => w.toUpperCase().replace(/[^A-Z]/g, ""))
    .filter((w, i, all) => w.length >= 2 && w.length <= 10 && all.indexOf(w) === i);
  if (wanted.length < 2) return null;
  const size = Math.min(12, Math.max(8, ...wanted.map((w) => w.length + 2)));
  let seed = 2166136261;
  for (const ch of wanted.join("|")) seed = Math.imul(seed ^ ch.charCodeAt(0), 16777619) >>> 0;
  const rand = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 2 ** 32;
  };
  const grid: string[][] = Array.from({ length: size }, () => Array<string>(size).fill(""));
  const placed: string[] = [];
  for (const word of [...wanted].sort((a, b) => b.length - a.length)) {
    for (let attempt = 0; attempt < 200; attempt++) {
      const down = rand() < 0.5;
      const r = Math.floor(rand() * (down ? size - word.length + 1 : size));
      const c = Math.floor(rand() * (down ? size : size - word.length + 1));
      const cells = [...word].map((_, k) => (down ? [r + k, c] : [r, c + k]));
      if (cells.every(([y, x], k) => grid[y][x] === "" || grid[y][x] === word[k])) {
        cells.forEach(([y, x], k) => (grid[y][x] = word[k]));
        placed.push(word);
        break;
      }
    }
  }
  if (placed.length < 2) return null;
  const ABC = "ABCDEFGHIJKLMNOPRSTUVWY";
  const rows = grid.map((row) => row.map((ch) => ch || ABC[Math.floor(rand() * ABC.length)]).join(""));
  // In the order the lesson taught them, not the order they were placed.
  const items = wanted.filter((w) => placed.includes(w));
  return { id: randomUUID(), kind: "wordsearch", title: `${topic}: find the words`, items, grid: rows };
}

/** Materials as stored on a card. */
export function asMaterials(built: BuiltMaterials, wish?: string, blueprint?: LessonBlueprint): LessonMaterials {
  return {
    slides: built.slides,
    sheets: built.sheets,
    videos: built.videos,
    builtAt: new Date().toISOString(),
    ...(wish && { wish }),
    // Which outline they follow: the checks see when the outline moved on.
    ...(blueprint && { blueprintVersion: blueprint.version }),
  };
}

// ---------------------------------------------------------------------------
// One part again (F03-T05, LD-07): an activity, or the slides of one
// ---------------------------------------------------------------------------

const ACTIVITY_SYSTEM = `You redesign ONE activity of a live English lesson that
is already designed. Every other activity and every objective stay exactly as
they are: you write only this one, to fit between them.

Give it in the same shape as the design's activities: type, title, minutes,
the ids of the objectives it serves, instructions for the tutor, materials,
differentiation, a check, the practice level, whether it is an extension and
what to do if time runs short. Keep it serving the objectives it served and
about the same minutes, unless the tutor asks otherwise. Keep its id.

${RULES}`;

/**
 * One activity designed again, the rest of the outline as context and left
 * alone. One model call, in the request. The caller puts it in place with
 * replaceActivity (blueprint.ts), which keeps every other part as it was.
 */
export async function rebuildActivity(opts: {
  learners: Learner[];
  blueprint: LessonBlueprint;
  activityId: string;
  card: Pick<PlanCard, "topic" | "words" | "goal">;
  wish?: string;
  teaching?: Teaching;
}): Promise<RawActivityT> {
  const bp = opts.blueprint;
  const activity = bp.activities.find((a) => a.id === opts.activityId);
  if (!activity) throw new Error("No such activity in the plan.");
  const refs = opts.learners.length > 1 && bp.learners?.length === opts.learners.length ? bp.learners : undefined;
  const user = [
    describeLearners(opts.learners),
    stageLine(opts.learners),
    refs ? describeGroupLearners(opts.learners, refs, { memory: false }) : "",
    `Topic: ${opts.card.topic}. Words: ${opts.card.words.join(", ")}. Goal: ${opts.card.goal}`,
    describeBlueprint(bp),
    `The activity to redesign: ${activity.id} - ${activity.title} (${activity.minutes} min).`,
    describeTeaching(opts.teaching, "lesson"),
    opts.wish ? `The tutor asks: ${opts.wish}` : "The tutor asks for a different way to do this activity, for these learners.",
  ]
    .filter(Boolean)
    .join("\n\n");
  return complete({
    system: withTeaching(
      withProgrammes(ACTIVITY_SYSTEM + (opts.learners.length > 1 ? GROUP_DESIGN + (refs ? SUPPORT_RULES : "") : ""), opts.learners),
      opts.teaching,
      "lesson",
    ),
    user,
    schema: RawActivity,
    schemaName: "LessonActivity",
    maxTokens: 3000,
    effort: "low",
    timeoutMs: 60_000,
    ...WRITING,
  });
}

const ActivitySlidesSchema = z.object({ slides: z.array(SlideSchema).min(1).max(8) });

/**
 * The slides of one activity written again from the outline as it is now:
 * the other slides stay exactly as they are. One model call, in the request;
 * spliceActivitySlides (blueprint.ts) puts them in place.
 */
export async function writeActivitySlides(opts: {
  learners: Learner[];
  blueprint: LessonBlueprint;
  activityId: string;
  card: Pick<PlanCard, "topic" | "words" | "goal">;
  slides: Slide[];
  teaching?: Teaching;
  theme?: DeckTheme;
}): Promise<Slide[]> {
  const bp = opts.blueprint;
  const activity = bp.activities.find((a) => a.id === opts.activityId);
  if (!activity) throw new Error("No such activity in the plan.");
  const { min, max } = activitySlides(activity);
  const user = [
    describeLearners(opts.learners),
    `Topic: ${opts.card.topic}. Words: ${opts.card.words.join(", ")}. Goal: ${opts.card.goal}`,
    describeBlueprint(bp),
    `The slides as they are now:\n${opts.slides
      .map((s, i) => `${i + 1}. [${s.part}${s.layout ? `, ${s.layout}` : ""}${s.activityId ? `, ${s.activityId}` : ""}] ${s.title}`)
      .join("\n")}`,
    `Write the slides for activity ${activity.id} (${activity.title}) only, ${Math.max(1, min)} to ${max} of them, each with activity "${activity.id}". The other slides stay as they are.`,
    describeTeaching(opts.teaching, "lesson"),
  ]
    .filter(Boolean)
    .join("\n\n");
  const parsed = await complete({
    system: materialsSystem({ learners: opts.learners, blueprint: bp, teaching: opts.teaching, theme: opts.theme }),
    user,
    schema: ActivitySlidesSchema,
    schemaName: "ActivitySlides",
    maxTokens: 5000,
    effort: "low",
    timeoutMs: 90_000,
    ...WRITING,
  });
  // In the request, so no repair round: a slide that came back unusable is
  // a plain one, and the tutor can rewrite it.
  const ctx: CleanContext = { topic: opts.card.topic, activity, strict: true };
  const fresh = parsed.slides
    .map((raw) => cleanSlide(fromModel(raw), ctx))
    .filter((s): s is SlideDraft => s !== null)
    .slice(0, Math.max(1, max))
    .map((s) => ({ id: randomUUID(), ...s, activityId: activity.id }));
  if (!fresh.length) throw new Error("The slides came back empty. Try again.");
  // The activity's checks keep their ids; the others are not touched.
  return carryChecks(fresh, opts.slides.filter((s) => s.activityId === activity.id && !s.editedAt));
}

// ---------------------------------------------------------------------------
// The optional language and level read (F03-T05, LD-08)
// ---------------------------------------------------------------------------

const REVIEW_SYSTEM = `You check a finished English lesson for a tutor before
it is taught. Look only for:
- language mistakes in what the learners see or hear: grammar, spelling,
  unnatural English on the slides, the harder steps and the sheets;
- language or tasks that do not fit the learners' age and level given;
- a sheet answer that does not fit its question or gap.
List each real problem with where it is ("slide 4", "fill the gaps, line 2"),
what is wrong, and a short fix. Do not rewrite the lesson, do not judge the
teaching approach, do not list matters of taste. No problems: ok true and an
empty list.`;

const ReviewSchema = z.object({
  ok: z.boolean(),
  items: z
    .array(z.object({ where: z.string().max(60), problem: z.string().max(200), fix: z.string().max(200) }))
    .max(10)
    .catch([]),
});

/**
 * One low-cost model read of the lesson's language and level, only when the
 * tutor asks for it (one call to the fast model; nothing runs on its own).
 * It reads what the learners see - no tutor notes, no names - and what it
 * finds is shown to the tutor, never applied by itself.
 */
export async function reviewLanguage(opts: {
  learners: Learner[];
  card: Pick<PlanCard, "topic" | "words" | "goal" | "blueprint" | "materials">;
}): Promise<LanguageReview> {
  const m = opts.card.materials;
  if (!m?.slides.length) throw new Error("There are no slides to check yet.");
  const slides = m.slides.map((s, i) =>
    [
      `slide ${i + 1}: ${s.title}`,
      s.text && `  line: ${s.text}`,
      s.say && `  listen: ${s.say}`,
      ...studentLines(s, true).map((l) => `  ${l}`),
      s.harder && `  harder: ${[s.harder.title, s.harder.text].filter(Boolean).join(" - ")}`,
    ]
      .filter(Boolean)
      .join("\n"),
  );
  const sheets = m.sheets
    .filter((s) => s.kind === "worksheet" || s.kind === "reading")
    .map((s) =>
      [
        `${s.title}:`,
        s.text ? `  text: ${s.text}` : "",
        ...s.items.map((item, i) => `  ${i + 1}. ${item}${s.answers?.[i] ? ` (answer: ${s.answers[i]})` : ""}`),
      ]
        .filter(Boolean)
        .join("\n"),
    );
  const user = [
    describeLearners(opts.learners),
    stageLine(opts.learners),
    `Topic: ${opts.card.topic}. Words: ${opts.card.words.join(", ")}. Goal: ${opts.card.goal}`,
    opts.card.blueprint ? `Objectives:\n${opts.card.blueprint.objectives.map((o) => `- ${o.text}`).join("\n")}` : "",
    `Slides:\n${slides.join("\n")}`,
    sheets.length ? `Sheets:\n${sheets.join("\n")}` : "",
  ]
    .filter(Boolean)
    .join("\n\n");
  const parsed = await complete({
    system: REVIEW_SYSTEM,
    user,
    schema: ReviewSchema,
    schemaName: "LanguageReview",
    model: MODEL_FAST,
    maxTokens: 3000,
    effort: "low",
    timeoutMs: 60_000,
  });
  const items = parsed.items
    .map((i) => ({ where: i.where.trim(), problem: i.problem.trim(), fix: i.fix.trim() }))
    .filter((i) => i.problem);
  return {
    at: new Date().toISOString(),
    ...(opts.card.blueprint && { blueprintVersion: opts.card.blueprint.version }),
    builtAt: m.builtAt,
    // What it read, so a later change to the words shows it out of date and a new picture does not.
    read: teachingVersion(m),
    // A model that says "ok" and lists problems is read by its list.
    ok: items.length === 0,
    items,
  };
}
