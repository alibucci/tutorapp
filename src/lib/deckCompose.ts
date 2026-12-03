import { ART_PALETTES } from "./deckTheme";
import { isIconName } from "./icons";
import { SLIDE_LAYOUTS, SLIDE_VARIANTS, type DeckArt, type DeckTheme, type PlanCard, type Slide, type SlideLayout } from "./types";

/**
 * How a deck is composed (F04 v1.1 stage 0): which composition each slide is
 * drawn in, and the art direction the whole lesson shares. Worked out here by
 * plain rules from what the slides hold - no model is asked, nothing is
 * random, and the same lesson always comes out the same.
 *
 * Variants: each slide gets the composition that suits its content (a few
 * short steps as numbered steps, one big question as a lead, a two-column
 * table as a versus), then two slides next to each other never share a
 * composition when another one fits as well. The tutor's own choice, when it
 * is one the layout has, always wins.
 *
 * Art: a palette, corners, a repeated decoration and a type pairing, all
 * from the look's own short lists, picked by a hash of the lesson. Two
 * lessons do not all look alike; one lesson looks the same every time it is
 * opened, printed or saved.
 */

/**
 * A small stable hash, the same in every runtime: FNV-1a, then mixed so its
 * low bits - the ones a choice among three or four reads - depend on every
 * character, not only on the last ones' low bits.
 */
export function hash(s: string): number {
  let h = 2166136261;
  for (let k = 0; k < s.length; k++) h = Math.imul(h ^ s.charCodeAt(k), 16777619) >>> 0;
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b) >>> 0;
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35) >>> 0;
  h ^= h >>> 16;
  return h >>> 0;
}

/** Only strings with something in them, whatever an older file put there. */
const strings = (v: unknown): string[] =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === "string" && x.trim() !== "") : [];
const str = (v: unknown): string => (typeof v === "string" ? v.trim() : "");
const longest = (a: string[]) => a.reduce((m, x) => Math.max(m, x.length), 0);

/**
 * The layout a slide is actually drawn as. The deck's page script does the
 * same check (deck.ts HAS): a layout without its content is a plain slide.
 */
export function drawnLayout(s: Slide): SlideLayout {
  const L = s.layout;
  if (!L || !(SLIDE_LAYOUTS as readonly string[]).includes(L)) return "focus";
  const points = strings(s.points).length > 0 || str(s.text) !== "";
  const ok: Record<SlideLayout, boolean> = {
    focus: true,
    concept: points,
    discussion: points,
    recap: points,
    vocab: Array.isArray(s.terms) && s.terms.some((t) => t && str(t.word) !== ""),
    reading: str(s.passage) !== "",
    dialogue: Array.isArray(s.lines) && s.lines.some((l) => l && str(l.line) !== ""),
    compare: Array.isArray(s.table?.rows) && s.table.rows.some(Array.isArray),
    check: Boolean(s.check && typeof s.check === "object" && s.check.exercise),
  };
  return ok[L] ? L : "focus";
}

// Words that start a step in a sequence: "First...", "Then...", "2. ...".
const SEQUENCE = /^(first(ly)?|second(ly)?|third(ly)?|then|next|after( that)?|afterwards|finally|last(ly)?|in the end|start|begin|step\s*\d+|\d+\s*[.):])\b/i;
// A first line that states a rule rather than giving an example.
const RULE = /^(use|add|put|remember|always|never|when|if|we use|you use|do not|don't|to make|to form|most|in english|the rule)\b|\b(is used|are used|we use|means|goes before|goes after|comes before|comes after)\b/i;
const EXAMPLE = /→|->|=>|=|\be\.g\.|\bfor example\b|["“”]/i;

/** Every composition of the slide's layout that fits what it holds, the best first. */
export function fittingVariants(s: Slide, L: SlideLayout, theme?: DeckTheme): string[] {
  const picture = Boolean(s.image || s.art);
  const icon = isIconName(s.icon);
  const emoji = str(s.emoji) !== "";
  const title = str(s.title);
  const text = str(s.text);
  const points = strings(s.points);
  const n = points.length;
  const long = longest(points);
  const fits: Record<string, boolean> = {};
  let best: string;

  switch (L) {
    case "focus": {
      fits.hero = true;
      fits.split = (picture || icon || emoji) && (title !== "" || text !== "");
      fits.statement = title !== "" && title.length <= 60 && !text && !picture;
      best = (picture || icon) && text && fits.split ? "split" : fits.statement && title.length <= 40 ? "statement" : "hero";
      break;
    }
    case "concept": {
      const sequential =
        (n >= 2 && points.filter((p) => SEQUENCE.test(p.trim())).length * 2 >= n) || /\b(steps?|how to|in order)\b/i.test(title);
      const rest = points.slice(1);
      fits.list = true;
      fits.steps = n >= 2 && n <= 4 && long <= 80 && sequential && !picture;
      fits.cards = n >= 2 && n <= 4 && long <= 70 && !picture;
      fits.rule =
        n >= 2 && n <= 5 && !picture && points[0].length <= 140 && RULE.test(points[0]) && !/→|->/.test(points[0]) &&
        rest.every((p) => p.length <= 70) && rest.some((p) => EXAMPLE.test(p) || p.length <= 40);
      best = fits.rule ? "rule" : fits.steps ? "steps" : fits.cards && n >= 3 ? "cards" : "list";
      break;
    }
    case "vocab": {
      const terms = (s.terms ?? []).filter((t) => t && str(t.word) !== "");
      const longMeaning = terms.some((t) => str(t.meaning).length > 38);
      fits.grid = true;
      fits.spotlight = terms.length <= 3;
      // A glossary of rows is a reading task; the youngest get pictures instead.
      fits.rows = terms.length <= 8 && theme !== "young";
      best = fits.spotlight ? "spotlight" : longMeaning && fits.rows ? "rows" : "grid";
      break;
    }
    case "reading": {
      const len = str(s.passage).length;
      fits.cols = true;
      fits.page = (n === 0 && len <= 900) || (len <= 480 && n <= 3 && long <= 60);
      best = n === 0 && fits.page ? "page" : "cols";
      break;
    }
    case "dialogue": {
      const lines = (s.lines ?? []).filter((l) => l && str(l.line) !== "");
      const speakers = new Set(lines.map((l) => str(l.who))).size;
      fits.chat = true;
      fits.script = true;
      best = speakers > 2 || theme === "teen" || theme === "adult" ? "script" : "chat";
      break;
    }
    case "compare": {
      const rows = (s.table?.rows ?? []).filter(Array.isArray);
      const cols = Math.max(Array.isArray(s.table?.head) ? s.table.head.length : 0, ...rows.map((r) => r.length));
      fits.table = true;
      fits.versus = cols === 2 && rows.length >= 1 && rows.length <= 4;
      best = fits.versus ? "versus" : "table";
      break;
    }
    case "discussion": {
      fits.list = true;
      fits.lead = n <= 2 && long <= 160 && (n > 0 || text !== "");
      fits.cards = n >= 2 && n <= 4 && long <= 100;
      best = fits.lead ? "lead" : fits.cards && n >= 3 ? "cards" : "list";
      break;
    }
    case "recap": {
      fits.list = true;
      fits.checklist = n >= 1 && n <= 7;
      fits.cards = n >= 2 && n <= 4 && long <= 70;
      best = fits.checklist ? "checklist" : "list";
      break;
    }
    default:
      fits.live = true;
      best = "live";
  }
  // The others in a fixed order per slide: a hash of the slide turns the
  // list, so a deck of similar slides does not fall back to one composition.
  const others = SLIDE_VARIANTS[L].filter((v) => v !== best && fits[v]);
  const turn = others.length ? hash(`${s.id}|${L}`) % others.length : 0;
  return [best, ...others.slice(turn), ...others.slice(0, turn)];
}

/** A tutor's choice that the slide's layout has; anything else is ignored. */
export function chosenVariant(s: Slide, L: SlideLayout): string | undefined {
  return typeof s.variant === "string" && SLIDE_VARIANTS[L].includes(s.variant) ? s.variant : undefined;
}

/**
 * The composition of every slide, in order. Without a look the deck is drawn
 * as it always was, so every slide keeps its layout's first composition
 * unless the tutor chose another.
 */
export function variantsFor(slides: readonly Slide[], theme?: DeckTheme): string[] {
  const layouts = slides.map(drawnLayout);
  const out: string[] = [];
  slides.forEach((s, k) => {
    const L = layouts[k];
    const own = chosenVariant(s, L);
    if (own) return void out.push(own);
    if (!theme) return void out.push(SLIDE_VARIANTS[L][0]);
    const ranked = fittingVariants(s, L, theme);
    const next = k + 1 < slides.length ? chosenVariant(slides[k + 1], layouts[k + 1]) : undefined;
    const clash = (v: string) =>
      (k > 0 && layouts[k - 1] === L && out[k - 1] === v) || (next !== undefined && layouts[k + 1] === L && next === v);
    out.push(ranked.find((v) => !clash(v)) ?? ranked[0]);
  });
  return out;
}

/**
 * What each look may be drawn with. Young is always round and friendly;
 * primary is playful but tidier; teens get editorial type and harder edges;
 * adults the quietest of each.
 */
export const ART_CHOICES: Record<DeckTheme, { shape: DeckArt["shape"][]; accent: DeckArt["accent"][]; type: DeckArt["type"][] }> = {
  young: { shape: ["round"], accent: ["dots", "corner", "band"], type: ["rounded"] },
  primary: { shape: ["round", "soft"], accent: ["band", "corner", "dots", "bar"], type: ["rounded", "sans"] },
  teen: { shape: ["sharp", "soft"], accent: ["bar", "band", "corner", "none"], type: ["condensed-head", "sans", "serif-head"] },
  adult: { shape: ["soft", "sharp"], accent: ["bar", "none", "band"], type: ["serif-head", "sans"] },
};

/**
 * The lesson's art direction: from the look, and a hash of the card's id and
 * topic. No look: undefined, the deck as it always was. Nothing about a
 * learner goes in.
 */
export function artFor(card: { id?: string; topic?: string }, theme?: DeckTheme): DeckArt | undefined {
  if (!theme || !ART_CHOICES[theme]) return undefined;
  const seed = `${typeof card.id === "string" ? card.id : ""}\u0000${typeof card.topic === "string" ? card.topic : ""}`;
  const pick = <T>(list: readonly T[], what: string): T => list[hash(`${what}|${seed}`) % list.length];
  const c = ART_CHOICES[theme];
  return {
    palette: pick(Object.keys(ART_PALETTES[theme]), "palette"),
    shape: pick(c.shape, "shape"),
    accent: pick(c.accent, "accent"),
    type: pick(c.type, "type"),
  };
}

/** A DeckArt that names only things the look has; anything else is dropped. */
export function validArt(a: unknown, theme?: DeckTheme): DeckArt | undefined {
  if (!theme || !a || typeof a !== "object") return undefined;
  const x = a as Record<string, unknown>;
  const c = ART_CHOICES[theme];
  const ok =
    typeof x.palette === "string" && Object.prototype.hasOwnProperty.call(ART_PALETTES[theme], x.palette) &&
    (["soft", "round", "sharp"] as unknown[]).includes(x.shape) &&
    (["band", "bar", "dots", "corner", "none"] as unknown[]).includes(x.accent) &&
    (["sans", "rounded", "serif-head", "condensed-head"] as unknown[]).includes(x.type);
  return ok && c ? { palette: x.palette as string, shape: x.shape as DeckArt["shape"], accent: x.accent as DeckArt["accent"], type: x.type as DeckArt["type"] } : undefined;
}

/** A deck's composition in one call: what renderDeck needs on top of the slides. */
export function composeDeck(
  slides: readonly Slide[],
  card: Partial<Pick<PlanCard, "id" | "topic">>,
  theme?: DeckTheme,
): { art?: DeckArt; variants: string[] } {
  return { art: artFor(card, theme), variants: variantsFor(slides, theme) };
}
