import { z } from "zod";
import { drawnLayout, hash, variantsFor } from "./deckCompose";
import type { DeckTheme, FittedSlides, LessonCheckItem, RenderedSlides, Slide, SlideLayout, SlideMeasure } from "./types";

/**
 * The checks on the finished slides (F04-T06 v1.1): what the learners will
 * actually see, not only what the model wrote. No model and no outside
 * service is asked; everything here is code.
 *
 * Two kinds of check:
 * - Read from the slides as stored, every time the tutor looks: a
 *   composition that shows only part of what the slide holds ("+ 2 more"),
 *   a slide meant as a component that is drawn plain because its content is
 *   missing, the same line twice on one slide.
 * - Measured in a real browser: the tutor's editor opens the deck out of
 *   sight, the deck's own page script fits every slide the way it does on a
 *   projector (deck.ts `quality()`), and the result comes back here
 *   (RenderedSlides). A slide whose text had to be turned down a long way,
 *   or that still scrolls, is too full to read across a room.
 *
 * A slide that is too full is shortened once by the fast model when it is
 * the model's own (never one the tutor changed, never a quiz, never a Bible
 * story or a Character Development card); what is still wrong afterwards is
 * shown to the tutor by slide number. Pure, so the tests run it as it is.
 */

/** Below this the deck's own fit turned the text down a long way (deck.ts tells the tutor the same). */
export const FULL_FIT = 0.8;

/** At most this many slides are shortened by the model for one version of a lesson. */
export const SHORTEN_MAX = 3;

/**
 * Which version of the slides a measurement belongs to: a hash of what is
 * stored. Any change to the slides - a rebuild, a rewrite, the tutor's own
 * edit - makes a new version, and the old measurement no longer counts.
 */
export function deckVersion(slides: readonly Slide[]): string {
  return hash(JSON.stringify(slides)).toString(36);
}

export function crowded(m: Pick<SlideMeasure, "fit" | "scrolls">): boolean {
  return m.scrolls || m.fit < FULL_FIT;
}

/** What the editor sends back: one entry per slide, ids and numbers only. */
export const MeasureIn = z.object({
  version: z.string().min(1).max(20),
  slides: z
    .array(
      z.object({
        id: z.string().max(60),
        fit: z.number().min(0).max(1),
        scrolls: z.boolean(),
      }),
    )
    .max(40),
});

/** The measurement, if it is for the slides as they are now. */
export function currentMeasure(rendered: RenderedSlides | undefined, slides: readonly Slide[]): SlideMeasure[] | undefined {
  return rendered && rendered.version === deckVersion(slides) ? rendered.slides : undefined;
}

// ---------------------------------------------------------------------------
// What a composition shows
// ---------------------------------------------------------------------------

type Shown = { items: number; columns?: number };

/**
 * How many items each composition draws before "+ N more" (deck.ts COMPOSE
 * for a deck with a look, DRAW for one without). Kept in step with the page
 * script by scripts/deckQuality.test.mjs, which draws every case and counts.
 */
export const SHOWS: Record<"composed" | "plain", Partial<Record<SlideLayout, Record<string, Shown>>>> = {
  composed: {
    concept: { list: { items: 8 }, steps: { items: 4 }, cards: { items: 4 }, rule: { items: 6 } },
    discussion: { list: { items: 6 }, cards: { items: 4 }, lead: { items: 2 } },
    recap: { list: { items: 7 }, checklist: { items: 7 }, cards: { items: 4 } },
    vocab: { grid: { items: 12 }, rows: { items: 8 }, spotlight: { items: 3 } },
    reading: { cols: { items: 5 }, page: { items: 5 } },
    dialogue: { chat: { items: 10 }, script: { items: 10 } },
    compare: { table: { items: 8, columns: 4 }, versus: { items: 4, columns: 2 } },
  },
  plain: {
    concept: { "": { items: 8 } },
    discussion: { "": { items: 6 } },
    recap: { "": { items: 7 } },
    vocab: { "": { items: 12 } },
    reading: { "": { items: 5 } },
    dialogue: { "": { items: 10 } },
    compare: { "": { items: 8, columns: 4 } },
  },
};

const ITEM_WORD: Partial<Record<SlideLayout, [string, string]>> = {
  concept: ["point", "points"],
  discussion: ["question", "questions"],
  recap: ["point", "points"],
  vocab: ["word", "words"],
  reading: ["question", "questions"],
  dialogue: ["line", "lines"],
  compare: ["row", "rows"],
};

const filled = (a: unknown): number =>
  Array.isArray(a) ? a.filter((x) => (typeof x === "string" ? x.trim() !== "" : Boolean(x))).length : 0;

/** How many items the slide holds, the way its layout counts them. */
function itemsOf(s: Slide, L: SlideLayout): number {
  switch (L) {
    case "vocab":
      return (s.terms ?? []).filter((t) => t && typeof t.word === "string" && t.word.trim()).length;
    case "dialogue":
      return (s.lines ?? []).filter((l) => l && typeof l.line === "string" && l.line.trim()).length;
    case "compare":
      return (s.table?.rows ?? []).filter(Array.isArray).length;
    case "concept":
    case "discussion":
    case "recap":
    case "reading":
      return filled(s.points);
    default:
      return 0;
  }
}

function columnsOf(s: Slide): number {
  const rows = (s.table?.rows ?? []).filter(Array.isArray);
  return Math.max(Array.isArray(s.table?.head) ? s.table.head.length : 0, ...rows.map((r) => r.length), 0);
}

/**
 * What a slide holds that its composition does not draw: items past the
 * composition's count, and table columns past its width (a versus has two).
 * `variant` is the composition the deck draws it in; "" for a deck without
 * a look.
 */
export function hiddenOn(s: Slide, variant: string, composed: boolean): { items: number; columns: number } {
  const L = drawnLayout(s);
  const shows = SHOWS[composed ? "composed" : "plain"][L]?.[composed ? variant : ""];
  if (!shows) return { items: 0, columns: 0 };
  const items = Math.max(0, itemsOf(s, L) - shows.items);
  const columns = L === "compare" && shows.columns ? Math.max(0, columnsOf(s) - shows.columns) : 0;
  return { items, columns };
}

// ---------------------------------------------------------------------------
// The checks, as the tutor reads them
// ---------------------------------------------------------------------------

const norm = (t: string | undefined) => (t ?? "").trim().toLowerCase().replace(/\s+/g, " ");

function slideList(indexes: number[]): string {
  const n = indexes.map((i) => i + 1);
  return n.length === 1 ? `slide ${n[0]}` : `slides ${n.slice(0, 6).join(", ")}${n.length > 6 ? "…" : ""}`;
}
const Cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** The same line twice on one slide: points, questions, words or dialogue lines. */
export function repeatsWithin(s: Slide): boolean {
  const lists = [
    (s.points ?? []).map(norm),
    (s.terms ?? []).map((t) => norm(t?.word)),
    (s.lines ?? []).map((l) => norm(l?.line)),
  ];
  return lists.some((l) => {
    const seen = l.filter(Boolean);
    return new Set(seen).size !== seen.length;
  });
}

export type SlideCheckContext = {
  /** The look the deck is drawn in; absent: the deck without a look. */
  theme?: DeckTheme;
  rendered?: RenderedSlides;
  fitted?: FittedSlides;
};

/**
 * The checks on the finished slides, in plain words, each point once with
 * the slides it is on. Nothing here changes the lesson.
 */
export function slideChecks(slides: Slide[], ctx: SlideCheckContext): LessonCheckItem[] {
  const out: LessonCheckItem[] = [];
  const add = (code: string, severity: LessonCheckItem["severity"], text: string) => out.push({ code, severity, text });
  const composed = Boolean(ctx.theme);
  const variants = composed ? variantsFor(slides, ctx.theme) : slides.map(() => "");

  // Measured: too full to read across a room.
  const measure = currentMeasure(ctx.rendered, slides);
  if (measure) {
    const byId = new Map(measure.map((m) => [m.id, m]));
    const full = slides.flatMap((s, i) => {
      const m = byId.get(s.id);
      return m && crowded(m) && s.layout !== "check" ? [i] : [];
    });
    if (full.length) {
      add(
        "slide-full",
        "check",
        `${Cap(slideList(full))} ${full.length === 1 ? "is" : "are"} too full for the screen: the text had to be made much smaller to fit. Shorten ${full.length === 1 ? "it" : "them"}, or rewrite with "shorter".`,
      );
    }
  }

  // Shortened by the app: the tutor should read them once.
  const shortened = slides.flatMap((s, i) => (ctx.fitted?.shortened.includes(s.id) && !s.editedAt ? [i] : []));
  if (shortened.length) {
    add(
      "slide-shortened",
      "note",
      `${Cap(slideList(shortened))} did not fit the screen and ${shortened.length === 1 ? "was" : "were"} written shorter by the app. Read ${shortened.length === 1 ? "it" : "them"} once before the lesson.`,
    );
  }

  // Composed so that part of it is not drawn.
  slides.forEach((s, i) => {
    const h = hiddenOn(s, variants[i], composed);
    const L = drawnLayout(s);
    const [one, many] = ITEM_WORD[L] ?? ["item", "items"];
    if (h.items) {
      add(
        "slide-hidden",
        "problem",
        `Slide ${i + 1} shows only part of what it holds: ${h.items} ${h.items === 1 ? one : many} ${h.items === 1 ? "is" : "are"} left out as "+ ${h.items} more". Choose a layout that shows all of it, or shorten the slide.`,
      );
    }
    if (h.columns) {
      add(
        "slide-hidden",
        "problem",
        `Slide ${i + 1}: this layout shows two columns and the table has ${2 + h.columns}. Choose "Table", or keep two columns.`,
      );
    }
  });

  // Meant as a component, drawn plain: its content is missing.
  const plain = slides.flatMap((s, i) => (s.layout && s.layout !== "focus" && drawnLayout(s) === "focus" ? [i] : []));
  if (plain.length) {
    add(
      "slide-plain",
      "check",
      `${Cap(slideList(plain))} ${plain.length === 1 ? "shows" : "show"} as a plain slide: what ${plain.length === 1 ? "its layout needs is" : "their layouts need is"} missing. Fill it in or rewrite ${plain.length === 1 ? "it" : "them"}.`,
    );
  }

  // The same line twice on one slide. (One title over several slides is
  // normal: an activity often runs over more than one.)
  const within = slides.flatMap((s, i) => (repeatsWithin(s) ? [i] : []));
  if (within.length) {
    add("slide-repeat", "check", `${Cap(slideList(within))} ${within.length === 1 ? "has" : "have"} the same line twice.`);
  }
  return out;
}

// ---------------------------------------------------------------------------
// Shortening what does not fit
// ---------------------------------------------------------------------------

/**
 * The slides to shorten now, by id: measured too full for the slides as they
 * are, written by the model (never the tutor's), not a quiz, not tried
 * before for this lesson. At most SHORTEN_MAX.
 */
export function toShorten(slides: readonly Slide[], rendered: RenderedSlides | undefined, fitted: FittedSlides | undefined): string[] {
  const measure = currentMeasure(rendered, slides);
  if (!measure) return [];
  const tried = new Set(fitted?.tried ?? []);
  const full = new Set(measure.filter(crowded).map((m) => m.id));
  return slides
    .filter((s) => full.has(s.id) && !s.editedAt && s.layout !== "check" && !tried.has(s.id))
    .map((s) => s.id)
    .slice(0, SHORTEN_MAX);
}

/** Everything a learner reads on a slide, as one string: to compare a slide with its shorter version. */
export function screenText(s: Slide): string {
  return [
    s.title,
    s.text,
    ...(s.points ?? []),
    ...(s.terms ?? []).flatMap((t) => [t?.word, t?.meaning]),
    s.passage,
    ...(s.lines ?? []).flatMap((l) => [l?.who, l?.line]),
    ...(s.table ? [...(s.table.head ?? []), ...(s.table.rows ?? []).flat()] : []),
    s.harder?.title,
    s.harder?.text,
  ]
    .filter((x): x is string => typeof x === "string" && x.trim() !== "")
    .join(" ");
}

/** A shorter version has at most this share of the text it replaces. */
const SHORTER_BY = 0.9;

/**
 * Whether a model's shorter version may replace the slide: the same layout,
 * every word to learn still on it, and really shorter. Otherwise the slide
 * stays as it was and the check tells the tutor.
 */
export function shorterEnough(before: Slide, after: Slide): string | undefined {
  if (drawnLayout(after) !== drawnLayout(before)) return "it came back in another layout";
  const words = (s: Slide) => new Set((s.terms ?? []).map((t) => norm(t?.word)).filter(Boolean));
  const kept = words(after);
  if ([...words(before)].some((w) => !kept.has(w))) return "a word to learn was left out";
  const a = screenText(after).length;
  const b = screenText(before).length;
  if (!a) return "it came back empty";
  if (a > b * SHORTER_BY) return "it was not shorter";
  return undefined;
}

/** What the model is asked when a slide does not fit the screen. */
export function shortenWish(s: Slide): string {
  const keep =
    drawnLayout(s) === "vocab"
      ? "every word on it"
      : drawnLayout(s) === "reading"
        ? "the same text, said in fewer words, and the same questions"
        : drawnLayout(s) === "dialogue"
          ? "the same speakers and what happens"
          : "the same idea";
  return `This slide is too full for the screen: its text had to be made much smaller to fit. Write the same slide shorter - about a third less to read. Keep the same layout and ${keep}; use fewer, shorter lines. Add nothing new and change nothing the lesson teaches.`;
}
