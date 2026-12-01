import { randomUUID } from "crypto";
import { z } from "zod";
import { MODEL_FAST, complete } from "./llm";
import {
  BlueprintSchema,
  cleanBlueprint,
  describeBlueprint,
  describeConcepts,
  describePrevious,
  needsProduction,
  reviewLines,
  slidesMax,
  stageLine,
} from "./blueprint";
import { cleanReview, describeMemory } from "./planMemory";
import { describeLearners, type Learner } from "./learnerContext";
import { PREFERENCE_RULES } from "./profile";
import { describeTeaching, withTeaching, type Teaching } from "./teaching";
import {
  SLIDE_PARTS,
  type LessonBlueprint,
  type LessonMaterials,
  type PlanCard,
  type Sheet,
  type Slide,
  type SlidePart,
  type SlideStep,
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
function withProgrammes(system: string, learners: Learner[]): string {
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
- Nothing about any particular child: no names, no personal details.`;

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

export type MonthCard = Pick<PlanCard, "topic" | "words" | "goal" | "link">;

export async function suggestMonth(opts: {
  learners: Learner[];
  count: number;
  minutes: number;
  parentWishes?: string;
  /** Topics already taught or already on the board. */
  had: string[];
  teaching?: Teaching;
}): Promise<MonthCard[]> {
  const memory = memoryOf(opts.learners);
  const user = [
    describeLearners(opts.learners),
    memory,
    `Lessons: ${opts.count}, ${opts.minutes} minutes each.`,
    opts.parentWishes ? `The parents want (an older note on this plan - work it in where it fits): ${opts.parentWishes}` : "",
    opts.had.length ? `Already had (do not repeat):\n${opts.had.map((t) => `- ${t}`).join("\n")}` : "",
    describeTeaching(opts.teaching, "month"),
  ]
    .filter(Boolean)
    .join("\n\n");
  const parsed = await complete({
    system: withTeaching(withProgrammes(MONTH_SYSTEM + (memory ? MONTH_MEMORY : ""), opts.learners), opts.teaching, "month"),
    user,
    schema: MonthSchema,
    schemaName: "MonthPlan",
    maxTokens: 6000,
    effort: "low",
    timeoutMs: 110_000,
    fallbackModel: MODEL_FAST,
  });
  const seen = new Set(opts.had.map((t) => t.trim().toLowerCase()));
  const cards: MonthCard[] = [];
  for (const c of parsed.cards) {
    const key = c.topic.trim().toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    cards.push({ topic: c.topic.trim(), words: cleanWords(c.words), goal: c.goal.trim(), link: c.link.trim() || undefined });
    if (cards.length >= opts.count) break;
  }
  return cards;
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

const SlideSchema = z.object({
  activity: z.string().max(40).catch("").describe("The id of the activity in the lesson's design this slide is for"),
  part: z.enum(SLIDE_PARTS).describe("A label for what the slide does, not a place in a fixed order"),
  title: z.string().min(1).max(60).describe("Big words on the screen"),
  text: z.string().max(200).describe("A short line under the title, or empty"),
  say: z.string().max(80).describe("A word or phrase the Listen button reads aloud, or empty"),
  emoji: z.string().max(16).describe("One or two emoji that show the slide"),
  picture: z
    .string()
    .max(300)
    .describe("What a picture for this slide shows, for an image model; empty if none is needed"),
  notes: z.string().min(5).max(500).describe("For the tutor only: what to do and say on this slide"),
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
}): Promise<BlueprintResult> {
  const topic = opts.card.topic.trim();
  // The tutor said no review in this lesson: the record is not sent at all.
  const memory = opts.card.reviewOff ? "" : memoryOf(opts.learners);
  const skipped = opts.card.reviewSkipped ?? [];
  const group = opts.learners.length > 1;

  const user = [
    describeLearners(opts.learners),
    stageLine(opts.learners),
    memory,
    memory && skipped.length
      ? `The tutor took these review points out of this lesson. Do not work them in again:\n${skipped.map((r) => `- ${r}`).join("\n")}`
      : "",
    `Lesson: ${opts.minutes} minutes.`,
    topic ? `Topic: ${topic}` : "Topic: not chosen - pick one that suits these learners.",
    opts.card.words.length ? `Words to learn: ${opts.card.words.join(", ")}` : "",
    opts.card.goal ? `Goal: ${opts.card.goal}` : "",
    opts.card.carried?.length ? `Not reached last time, include it: ${opts.card.carried.join("; ")}` : "",
    opts.parentWishes ? `The parents want (an older note on this plan - work it in where it fits): ${opts.parentWishes}` : "",
    opts.had.length ? `Topics they already had: ${opts.had.join("; ")}` : "",
    describeConcepts(),
    opts.previous ? describePrevious(opts.previous) : "",
    describeTeaching(opts.teaching, "lesson"),
    opts.wish ? `The tutor asks: ${opts.wish}` : "",
  ]
    .filter(Boolean)
    .join("\n\n");

  const parsed = await complete({
    system: withTeaching(
      withProgrammes(
        BLUEPRINT_SYSTEM + (group ? GROUP_DESIGN : "") + (memory ? BLUEPRINT_MEMORY + (group ? BLUEPRINT_MEMORY_GROUP : "") : ""),
        opts.learners,
      ),
      opts.teaching,
      "lesson",
    ),
    user,
    schema: BlueprintSchema,
    schemaName: "LessonBlueprint",
    maxTokens: 6000,
    effort: "low",
    timeoutMs: 90_000,
    fallbackModel: MODEL_FAST,
  });

  const blueprint = cleanBlueprint(parsed, {
    minutes: opts.minutes,
    previous: opts.previous,
    needsProduction: Boolean(memory) && needsProduction(opts.learners),
    noRecord: !memory,
    wish: opts.wish,
  });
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

const MATERIALS_SYSTEM = `You write the materials for one live English lesson
that is already designed: the slides a tutor shows and talks through, printed
sheets, and ideas for short videos to look up. The lesson's design -
objectives and activities in order, with minutes - is given. Follow it: do
not add, drop or reorder activities.

Slides: write the slides each activity needs, in the activities' order, and
give on each the id of the activity it is for. Activities need different
numbers of slides: new words one or two per slide, a conversation or a
role-play one prompt slide, something done away from the screen none at
all. An extension gets a slide only if it needs one. Give each slide a label
for what it does (part): warmup, words, activity, speaking or wrapup. It is
a label, not a place in a fixed order. Use only as many slides as the
activities need.

A slide holds very little: a big title, at most one short line, a word or
phrase to listen to, an emoji. The tutor's notes say what to do and what to
ask, from the activity's instructions, with its check where it comes - that
is where the teaching goes, not on the slide.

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
close the lesson need none (null). Mention the step up in the notes.`;

const ONE_CHILD = `

This is one child: give "harder" as null on every slide.`;

export type SlideDraft = Omit<Slide, "id">;

export type BuiltMaterials = {
  topic: string;
  words: string[];
  goal: string;
  /** Review worked in from the children's practice, kept apart from the goal. */
  review: string[];
  slides: Slide[];
  videos: VideoIdea[];
  sheets: Sheet[];
};

/**
 * The materials for one card, written from its blueprint. When rebuilding,
 * `keep` holds the slides the tutor changed by hand: they stay exactly where
 * they are, and only the others are written again. How many slides the
 * lesson has is the activities' choice, up to slidesMax for its length.
 */
export async function buildMaterials(opts: {
  learners: Learner[];
  minutes: number;
  card: Pick<PlanCard, "topic" | "words" | "goal" | "reviewSkipped">;
  blueprint: LessonBlueprint;
  /** This build only: never stored as a default. */
  wish?: string;
  keep?: { index: number; slide: Slide }[];
  current?: Slide[];
  teaching?: Teaching;
}): Promise<BuiltMaterials> {
  const max = slidesMax(opts.minutes);
  const keep = (opts.keep ?? []).filter((k) => k.index < max);
  const room = Math.max(1, max - keep.length);
  const topic = opts.card.topic.trim();
  const bp = opts.blueprint;

  const user = [
    describeLearners(opts.learners),
    `Lesson: ${opts.minutes} minutes. At most ${room} slides to write - fewer when the activities need fewer.`,
    topic ? `Topic: ${topic}` : "Topic: not chosen - pick one that suits these children.",
    opts.card.words.length ? `Words to learn: ${opts.card.words.join(", ")}` : "",
    opts.card.goal ? `Goal: ${opts.card.goal}` : "",
    describeBlueprint(bp),
    opts.current?.length
      ? `The slides as they are now:\n${opts.current
          .map((s, i) => `${i + 1}. [${s.part}${s.activityId ? `, ${s.activityId}` : ""}] ${s.title}${s.text ? ` - ${s.text}` : ""}`)
          .join("\n")}`
      : "",
    keep.length
      ? `The tutor changed these slides by hand. They stay exactly where they are; do not write them again:\n${keep
          .map((k) => `slide ${k.index + 1}: [${k.slide.part}] ${k.slide.title}`)
          .join("\n")}\nWrite the other slides, in order, to fit around them.`
      : "",
    describeTeaching(opts.teaching, "lesson"),
    opts.wish ? `The tutor asks: ${opts.wish}` : "",
  ]
    .filter(Boolean)
    .join("\n\n");

  const parsed = await complete({
    system: withTeaching(
      withProgrammes(MATERIALS_SYSTEM + (opts.learners.length > 1 ? MIXED_LEVELS : ONE_CHILD), opts.learners),
      opts.teaching,
      "lesson",
    ),
    user,
    schema: MaterialsSchema,
    schemaName: "LessonMaterials",
    maxTokens: 8000,
    effort: "low",
    timeoutMs: 110_000,
    fallbackModel: MODEL_FAST,
  });

  const activities = new Set(bp.activities.map((a) => a.id));
  const written = parsed.slides
    .map((raw) => {
      const clean = cleanSlide(raw);
      const activityId = raw.activity.trim();
      // A slide is tied only to an activity the design has.
      return clean && activities.has(activityId) ? { ...clean, activityId } : clean;
    })
    .filter((s): s is SlideDraft => s !== null)
    .slice(0, room);
  if (!written.length) throw new Error("The lesson came back without slides. Try again.");
  const slides = mergeKept(written, keep, written.length + keep.length);
  const words = opts.card.words.length ? opts.card.words : cleanWords(parsed.words);
  return {
    topic: topic || parsed.topic.trim(),
    words,
    goal: opts.card.goal || parsed.goal.trim(),
    // From the design's review objectives, which exist only when the record was sent.
    review: cleanReview(reviewLines(bp), opts.card.reviewSkipped ?? []),
    slides,
    videos: cleanVideos(parsed.videos),
    sheets: makeSheets(topic || parsed.topic.trim(), words, parsed.worksheet, parsed.coloring, parsed),
  };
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
    fallbackModel: MODEL_FAST,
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

const ONE_SLIDE_SYSTEM = `You rewrite one slide of a live English lesson, as the
tutor asks. Keep it in its part of the lesson and in the lesson's topic.

${RULES}`;

/** One slide again, as the tutor asks. */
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
}): Promise<Slide> {
  const old = opts.slides[opts.index];
  const activity = opts.blueprint?.activities.find((a) => a.id === old.activityId);
  const user = [
    describeLearners(opts.learners),
    `Topic: ${opts.card.topic}. Words: ${opts.card.words.join(", ")}. Goal: ${opts.card.goal}`,
    activity ? `The slide is for this activity - keep it in it: ${activity.title} (${activity.type}). Tutor: ${activity.instructions}` : "",
    `The lesson:\n${opts.slides.map((s, i) => `${i + 1}. [${s.part}] ${s.title}`).join("\n")}`,
    `Slide ${opts.index + 1} now: ${JSON.stringify({ part: old.part, title: old.title, text: old.text, say: old.say, notes: old.notes, harder: old.harder ?? null })}`,
    describeTeaching(opts.teaching, "lesson"),
    `The tutor asks: ${opts.wish}`,
  ]
    .filter(Boolean)
    .join("\n\n");
  const parsed = await complete({
    system: withTeaching(
      withProgrammes(ONE_SLIDE_SYSTEM + (opts.learners.length > 1 ? MIXED_LEVELS : ONE_CHILD), opts.learners),
      opts.teaching,
      "lesson",
    ),
    user,
    schema: SlideSchema,
    schemaName: "Slide",
    maxTokens: 2000,
    effort: "low",
    timeoutMs: 60_000,
    fallbackModel: MODEL_FAST,
  });
  const clean = cleanSlide({ ...parsed, part: old.part });
  if (!clean) throw new Error("The slide came back empty. Try again.");
  return { id: old.id, ...clean, ...(old.activityId && { activityId: old.activityId }) };
}

function clip(text: string | undefined, max: number): string | undefined {
  const t = (text ?? "").trim().replace(/[ \t]+/g, " ");
  if (!t) return undefined;
  return t.length > max ? `${t.slice(0, max - 1).trimEnd()}…` : t;
}

/** A slide as it may be shown: short, and never empty. */
export function cleanSlide(raw: {
  part: SlidePart;
  title?: string;
  text?: string;
  say?: string;
  emoji?: string;
  picture?: string;
  notes?: string;
  harder?: { title?: string; text?: string; say?: string } | null;
}): SlideDraft | null {
  const title = clip(raw.title, 60);
  const text = clip(raw.text, 200);
  if (!title && !text) return null;
  const say = clip(raw.say, 80);
  const harder = cleanStep(raw.harder);
  return {
    part: SLIDE_PARTS.includes(raw.part) ? raw.part : "activity",
    title: title ?? "",
    ...(text && { text }),
    ...(say && say.split(" ").length <= 8 && { say }),
    ...(clip(raw.emoji, 16) && { emoji: clip(raw.emoji, 16) }),
    ...(clip(raw.picture, 300) && { picture: clip(raw.picture, 300) }),
    ...(clip(raw.notes, 500) && { notes: clip(raw.notes, 500) }),
    ...(harder && { harder }),
  };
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
export function asMaterials(built: BuiltMaterials, wish?: string): LessonMaterials {
  return {
    slides: built.slides,
    sheets: built.sheets,
    videos: built.videos,
    builtAt: new Date().toISOString(),
    ...(wish && { wish }),
  };
}
