import { contrast, readablePalette, type GameStyle } from "./gameStyles";
import { ADULT_AGE, PLAIN_FROM_AGE } from "./profile";
import { DECK_THEMES, type DeckTheme, type PlanCard } from "./types";

/**
 * Which look a lesson's slides are drawn in (F04 PG-03), and the colours
 * that look needs beyond the game palette.
 *
 * The looks are directions for the renderer (deck.ts), not fixed templates:
 * - young (under 8): big pictures, very little text, large Listen buttons;
 * - primary (8-13): stories and challenges, clear structure, friendly;
 * - teen (14-17): contemporary and editorial, never childish;
 * - adult (18+): mature, plain and professional.
 * No look at all is the one decks always had. The ages are the app's own
 * (profile.ts PLAIN_FROM_AGE, ADULT_AGE), so the look, the planner's voice
 * (lessonPlan.ts voiceFor) and the homework's plain style all turn at the
 * same birthday.
 */

/** The look for one age. */
export function bandOf(age: number): DeckTheme {
  if (age < 8) return "young";
  if (age < PLAIN_FROM_AGE) return "primary";
  if (age < ADULT_AGE) return "teen";
  return "adult";
}

/**
 * The look for the ages a lesson was written for.
 *
 * One child, or everyone in one band: that band. A mixed group: the
 * youngest band when the bands are next to each other (a 7- and an 8-year-
 * old get "young", 12 and 13 get "primary") - a slide made for the youngest
 * still works for the next band up, while the other way round loses the
 * youngest child. Bands further apart (a 6-year-old with a 15-year-old, a
 * child with their parent) have no look that suits everyone, so none is
 * picked and the tutor chooses. No ages known: no look, as before.
 */
export function themeForAges(ages: readonly number[]): DeckTheme | undefined {
  const known = ages.filter((a) => Number.isFinite(a) && a >= 2 && a <= 120);
  if (!known.length) return undefined;
  const bands = [...new Set(known.map(bandOf))].map((b) => DECK_THEMES.indexOf(b)).sort((a, b) => a - b);
  if (bands[bands.length - 1] - bands[0] > 1) return undefined;
  return DECK_THEMES[bands[0]];
}

/**
 * The look for a card: the tutor's choice when they made one, otherwise from
 * who the lesson was written for. `ages` stands in for a card made before
 * cards kept their audience (the plan's learners as they are now).
 */
export function themeFor(card: Pick<PlanCard, "theme" | "audience">, ages?: readonly number[]): DeckTheme | undefined {
  if (isDeckTheme(card.theme)) return card.theme;
  return themeForAges(card.audience?.ages ?? ages ?? []);
}

export function isDeckTheme(v: unknown): v is DeckTheme {
  return typeof v === "string" && (DECK_THEMES as readonly string[]).includes(v);
}

/** Blend two #rrggbb colours: t = 0 is `a`, 1 is `b`. */
function blend(a: string, b: string, t: number): string {
  const ch = (hex: string, i: number) => parseInt(hex.slice(i, i + 2), 16);
  return `#${[1, 3, 5]
    .map((i) => Math.round(ch(a, i) * (1 - t) + ch(b, i) * t).toString(16).padStart(2, "0"))
    .join("")}`;
}

export type DeckPalette = GameStyle["palette"] & {
  /** A tint of the accent on the panel, for cards and table rows: ink reads on it at 4.5:1. */
  soft: string;
  /** Rules and borders only, never behind text. */
  line: string;
};

/**
 * The readable palette (4.5:1 for text on the panel and on the accent) and
 * the two tints the slide components need. The tint is checked too: when the
 * ink would not read on it, cards fall back to the panel itself.
 */
export function deckPalette(palette: GameStyle["palette"]): DeckPalette {
  const p = readablePalette(palette);
  const hex = (s: string) => /^#[0-9a-f]{6}$/i.test(s);
  let soft = p.panel;
  if (hex(p.panel) && hex(p.accent) && hex(p.ink)) {
    for (const t of [0.12, 0.08, 0.05]) {
      const tint = blend(p.panel, p.accent, t);
      if (contrast(p.ink, tint) >= 4.5) {
        soft = tint;
        break;
      }
    }
  }
  const line = hex(p.panel) && hex(p.ink) ? blend(p.panel, p.ink, 0.18) : p.ink;
  return { ...p, soft, line };
}
