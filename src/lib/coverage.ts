import type { PlanCard, PlanCheck, Slide } from "./types";

/**
 * What a lesson taught from a plan card actually reached, in a form the
 * homework (and later Smart Review) can build on: covered, partly covered,
 * planned but not reached, and points nobody can say either way.
 *
 * Pure, so it can be tested and read anywhere. The store side - finding the
 * card and the check for a lesson - is lessonContext.ts.
 */

export type LessonContext = {
  /** Plan points the lesson did. */
  covered: string[];
  /** Plan points it did some of. */
  partly: string[];
  /** Plan points it did not get to: the learner has not met them. */
  notReached: string[];
  /** No evidence either way, or no check at all: needs the tutor's confirmation. */
  unsure: string[];
  /** The card's planned words. */
  words: string[];
  goal?: string;
  /** A few slides on what was covered, as "Title: line". Shown is not learnt. */
  slides: string[];
  /** The check was made on a group lesson, for every child at once. */
  group?: boolean;
};

/** How planPoints (lessonContext.ts) names a word to learn. */
export const wordPoint = (word: string) => `the word "${word}"`;

/** How a blueprint activity is named as a plan point. */
export const activityPoint = (title: string) => `the activity "${title}"`;

/**
 * An activity point is about this lesson only: whether it took place is kept
 * on the check (byRef), not carried to the next card or counted as a topic had.
 */
export const isActivityPoint = (text: string) => /^the activity ".*"$/.test(text);

/** One thing the plan asked for, with its blueprint id when it has one. */
export type PlanPoint = { text: string; ref?: string; kind: "goal" | "objective" | "activity" | "word" | "carried" | "story" };

/**
 * What a card asked for, as points to tick, without the store. A card with a
 * blueprint is checked by its objectives and core activities, each with its
 * stable id, so what was planned and what was taught meet on the same
 * reference; its one-line goal is left out, since the objectives say it in
 * full. A card without one gives exactly the points it always gave. Bible
 * story facts come in from the caller (lessonContext.ts), who reads them.
 */
export function cardPoints(
  card: Pick<PlanCard, "goal" | "words" | "carried" | "blueprint">,
  story?: { facts: string[] },
): PlanPoint[] {
  if (story) {
    return [
      ...story.facts.filter(Boolean).map((text) => ({ text, kind: "story" as const })),
      ...(card.goal ? [{ text: card.goal, kind: "goal" as const }] : []),
    ];
  }
  const words = card.words.map((w) => ({ text: wordPoint(w), kind: "word" as const }));
  const carried = (card.carried ?? []).map((text) => ({ text, kind: "carried" as const }));
  const bp = card.blueprint;
  if (!bp?.objectives.length) {
    return [...(card.goal ? [{ text: card.goal, kind: "goal" as const }] : []), ...words, ...carried];
  }
  const points: PlanPoint[] = [
    ...bp.objectives.map((o) => ({ text: o.text, ref: o.id, kind: "objective" as const })),
    ...bp.activities
      .filter((a) => !a.optional)
      .map((a) => ({ text: activityPoint(a.title), ref: a.id, kind: "activity" as const })),
    ...words,
    ...carried,
  ];
  // The same words twice would be ticked twice: the first keeps its id.
  return points.filter((p, i) => points.findIndex((q) => q.text === p.text) === i);
}

/**
 * The check's verdicts by blueprint id. Built from the points the check was
 * asked about, so an id stands only for what was in the plan.
 */
export function verdictsByRef(
  points: PlanPoint[],
  check: Pick<PlanCheck, "done" | "partial" | "missed" | "unclear">,
): NonNullable<PlanCheck["byRef"]> | undefined {
  const out: NonNullable<PlanCheck["byRef"]> = {};
  for (const p of points) {
    if (!p.ref) continue;
    out[p.ref] = check.done.includes(p.text)
      ? "done"
      : check.partial.includes(p.text)
        ? "partial"
        : check.missed.includes(p.text)
          ? "missed"
          : "unclear";
  }
  return Object.keys(out).length ? out : undefined;
}

/**
 * Sort the plan's points by what the check said. The check's own lists are
 * the record; a point it never mentions - no check yet, or a card edited
 * since - needs confirmation, not a guess. A check made before "unclear"
 * existed put no-evidence points under missed, and they stay there.
 */
export function sortPoints(
  points: string[],
  check: Pick<PlanCheck, "done" | "partial" | "missed" | "unclear"> | undefined,
): Pick<LessonContext, "covered" | "partly" | "notReached" | "unsure"> {
  const done = new Set(check?.done ?? []);
  const partial = new Set(check?.partial ?? []);
  const missed = new Set(check?.missed ?? []);
  const out = { covered: [] as string[], partly: [] as string[], notReached: [] as string[], unsure: [] as string[] };
  for (const point of [...new Set(points)]) {
    if (done.has(point)) out.covered.push(point);
    else if (partial.has(point)) out.partly.push(point);
    else if (missed.has(point)) out.notReached.push(point);
    else out.unsure.push(point);
  }
  return out;
}

const SLIDES_MAX = 5;

function clip(text: string, max: number): string {
  const t = text.trim().replace(/\s+/g, " ");
  return t.length > max ? `${t.slice(0, max - 1).trimEnd()}…` : t;
}

function mentions(text: string, word: string): boolean {
  const escaped = word.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return Boolean(escaped) && new RegExp(`(^|[^\\p{L}])${escaped}($|[^\\p{L}])`, "iu").test(text);
}

/**
 * The slides on words the lesson reached, kept short: never one that also
 * teaches a word it did not reach, since homework built on it would bring in
 * that word too.
 */
export function slidesOnCovered(slides: Pick<Slide, "title" | "text" | "say">[], reached: string[], notReached: string[]): string[] {
  if (!reached.length) return [];
  const out: string[] = [];
  for (const slide of slides) {
    const text = [slide.title, slide.text ?? "", slide.say ?? ""].join(" ");
    if (!reached.some((w) => mentions(text, w)) || notReached.some((w) => mentions(text, w))) continue;
    const line = clip(slide.text ? `${slide.title}: ${slide.text}` : slide.title, 140);
    if (line && !out.includes(line)) out.push(line);
    if (out.length >= SLIDES_MAX) break;
  }
  return out;
}

/** The whole context, from the card's points, its check and its materials. */
export function contextOf(
  points: string[],
  check: PlanCheck | undefined,
  card: Pick<PlanCard, "words" | "goal" | "materials">,
  group = false,
): LessonContext {
  const sorted = sortPoints(points, check);
  const wordsIn = (list: string[]) => card.words.filter((w) => list.includes(wordPoint(w)));
  const reached = wordsIn([...sorted.covered, ...sorted.partly]);
  const goal = card.goal.trim();
  return {
    ...sorted,
    words: card.words,
    ...(goal && { goal }),
    slides: slidesOnCovered(card.materials?.slides ?? [], reached, wordsIn(sorted.notReached)),
    ...(group && { group }),
  };
}

const list = (items: string[]) => items.join("; ");

/**
 * The context as a block for the homework prompt. The summary and the
 * tutor's notes stay the source of truth; this only says which of the plan
 * the lesson reached, so the homework does not practise what was never
 * taught.
 */
export function describeLessonContext(ctx: LessonContext): string {
  const lines = [
    "TAUGHT FROM A LESSON PLAN. What of the plan the lesson reached, read from the recording and the tutor's notes:",
    ctx.covered.length ? `Covered in the lesson: ${list(ctx.covered)}` : "",
    ctx.partly.length ? `Partly covered: ${list(ctx.partly)}` : "",
    ctx.unsure.length ? `Needs confirmation (no evidence either way - use only if the summary shows it): ${list(ctx.unsure)}` : "",
    ctx.notReached.length ? `Planned but NOT reached - do not use: ${list(ctx.notReached)}` : "",
    ctx.goal ? `The lesson's planned goal: ${ctx.goal}` : "",
    ctx.words.length ? `The lesson's planned words: ${ctx.words.join(", ")}` : "",
    ctx.slides.length
      ? `Slides shown on what was covered (shown is not the same as learnt):\n${ctx.slides.map((s) => `- ${s}`).join("\n")}`
      : "",
    ctx.group
      ? "This was a group lesson: the plan check is for the whole group. What this learner did and got wrong is their own summary above."
      : "",
  ].filter(Boolean);
  return lines.join("\n");
}

/** How the model reads that block. In the system prompt, only for a plan lesson. */
export const LESSON_CONTEXT_RULES = `A LESSON TAUGHT FROM A PLAN (when the lesson below was):
- Build only on what the lesson covered or partly covered. A point planned but
  NOT reached is not used anywhere - not as an answer, an option or an
  example word: the learner has not met it yet.
- A point that needs confirmation is used only where the summary or the
  tutor's notes show it happened.
- The summary and the tutor's notes are the source of truth. A slide having
  been shown does not mean it was learnt: practise what the learner found
  hard, not every slide.`;
