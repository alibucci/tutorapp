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

/**
 * One named palette of a look (F04 v1.1 stage 0, DeckArt.palette). Every
 * pair that carries text is checked (scripts/deck.test.mjs, artPairs): ink
 * and muted on the panel and on the card tint, accentInk on the accent,
 * deepInk on the deep band, and the accent itself on the panel, since it is
 * used for labels and the large step numbers. `pop` is decoration only
 * (dots, corner shapes): no text is ever set in it or on it.
 */
export type ArtPalette = {
  /** A deeper shade of the panel, for large shapes text may sit on. */
  ground: string;
  /** The slide. */
  panel: string;
  /** Text. */
  ink: string;
  /** Secondary text: the line under a title, a meaning, a label. */
  muted: string;
  /** Buttons, numbers, labels, bands. */
  accent: string;
  /** Text on the accent. */
  accentInk: string;
  /** The card tint: ink and muted read on it. */
  soft: string;
  /** Rules and borders only. */
  line: string;
  /** Decoration only. */
  pop: string;
  /** A dark band: a statement slide, a rule, a table's head. */
  deep: string;
  /** Text on the deep band. */
  deepInk: string;
};

/**
 * Four palettes per look. Young: warm, saturated, sunny. Primary: bright but
 * structured. Teen: an editorial off-white with one strong colour. Adult:
 * quiet and professional, one restrained colour.
 */
export const ART_PALETTES: Record<DeckTheme, Record<string, ArtPalette>> = {
  young: {
    sunny: { ground: "#ffe9b8", panel: "#fffaf0", ink: "#2b2118", muted: "#6b4f37", accent: "#c2410c", accentInk: "#ffffff", soft: "#ffefcf", line: "#f0d3a4", pop: "#fbbf24", deep: "#7c2d12", deepInk: "#fff7ed" },
    ocean: { ground: "#cdeefc", panel: "#f4fbff", ink: "#0f2a3d", muted: "#3b5870", accent: "#0369a1", accentInk: "#ffffff", soft: "#e0f3fd", line: "#b9dff3", pop: "#38bdf8", deep: "#0c4a6e", deepInk: "#f0f9ff" },
    meadow: { ground: "#d7f0c8", panel: "#f7fdf3", ink: "#1a2e1a", muted: "#44603f", accent: "#15803d", accentInk: "#ffffff", soft: "#e5f6dc", line: "#c4e5b3", pop: "#a3e635", deep: "#14532d", deepInk: "#f0fdf4" },
    berry: { ground: "#fbd5e8", panel: "#fff7fb", ink: "#3b0d2c", muted: "#6d3a5c", accent: "#be185d", accentInk: "#ffffff", soft: "#fde4f0", line: "#f5c3dc", pop: "#f472b6", deep: "#6b1645", deepInk: "#fff1f7" },
  },
  primary: {
    adventure: { ground: "#cdebe6", panel: "#ffffff", ink: "#13312c", muted: "#47625d", accent: "#0f766e", accentInk: "#ffffff", soft: "#e3f3f0", line: "#c3e2dc", pop: "#fb923c", deep: "#134e4a", deepInk: "#f0fdfa" },
    comic: { ground: "#dcdafc", panel: "#fffef8", ink: "#1e1b4b", muted: "#4a4780", accent: "#4338ca", accentInk: "#ffffff", soft: "#eeedfd", line: "#d3d0f7", pop: "#facc15", deep: "#1e1b4b", deepInk: "#fefce8" },
    garden: { ground: "#fbd9d2", panel: "#fcfdf8", ink: "#1f2d16", muted: "#4f6142", accent: "#b42e22", accentInk: "#ffffff", soft: "#fcebe6", line: "#f1cfc6", pop: "#84cc16", deep: "#2f4a1e", deepInk: "#fbfdf7" },
    space: { ground: "#e1d8fb", panel: "#f8f7ff", ink: "#1a1740", muted: "#4a4770", accent: "#6d28d9", accentInk: "#ffffff", soft: "#ede7fd", line: "#d8cdf8", pop: "#f59e0b", deep: "#1e1548", deepInk: "#fef3c7" },
  },
  teen: {
    ink: { ground: "#e6e6e0", panel: "#fafaf7", ink: "#111111", muted: "#55555a", accent: "#2b3fe0", accentInk: "#ffffff", soft: "#eeeee9", line: "#d6d6d0", pop: "#c6f432", deep: "#121212", deepInk: "#f5f5f0" },
    coral: { ground: "#fbd6c8", panel: "#fff8f4", ink: "#1f1512", muted: "#664c43", accent: "#c0341b", accentInk: "#ffffff", soft: "#fde8df", line: "#f0d0c3", pop: "#ff8a65", deep: "#2a1611", deepInk: "#fff4ee" },
    cobalt: { ground: "#d5def8", panel: "#f6f8fc", ink: "#0b1533", muted: "#475371", accent: "#1f3fd1", accentInk: "#ffffff", soft: "#e4eafb", line: "#ccd6f2", pop: "#7dd3fc", deep: "#0b1533", deepInk: "#e8eeff" },
    forest: { ground: "#e4dfc8", panel: "#f8f5ec", ink: "#1c2419", muted: "#52594a", accent: "#2f6b3a", accentInk: "#ffffff", soft: "#ece8d6", line: "#dbd5bd", pop: "#e0a526", deep: "#1d3a24", deepInk: "#f8f5ec" },
  },
  adult: {
    slate: { ground: "#dde4ee", panel: "#ffffff", ink: "#1b2430", muted: "#566173", accent: "#2c4a72", accentInk: "#ffffff", soft: "#eff3f8", line: "#d9e0ea", pop: "#9db4d3", deep: "#1b2a3d", deepInk: "#f4f7fb" },
    sage: { ground: "#dfe4d6", panel: "#fbfaf6", ink: "#23291f", muted: "#596053", accent: "#46664a", accentInk: "#ffffff", soft: "#eef0e7", line: "#dadfcf", pop: "#b9c7a8", deep: "#2c3a2d", deepInk: "#f6f7f1" },
    claret: { ground: "#eedcd8", panel: "#fdfbf8", ink: "#2a1d1f", muted: "#685759", accent: "#8a2338", accentInk: "#ffffff", soft: "#f6eeeb", line: "#e8d9d5", pop: "#d9a7a0", deep: "#3a1a22", deepInk: "#fdf4f2" },
    graphite: { ground: "#d9e3e4", panel: "#f8f9f9", ink: "#1d2224", muted: "#566064", accent: "#0f6870", accentInk: "#ffffff", soft: "#e9eff0", line: "#d6dfe0", pop: "#8fc7c9", deep: "#1f2a2d", deepInk: "#eef6f6" },
  },
};

/** A look's named palette, or undefined for a name it does not have. */
export function artPalette(theme: DeckTheme, name: string): ArtPalette | undefined {
  const all = ART_PALETTES[theme];
  return all && Object.prototype.hasOwnProperty.call(all, name) ? all[name] : undefined;
}

/** The pairs of an art palette that carry text, with the contrast each needs. */
export function artPairs(p: ArtPalette): { name: string; fg: string; bg: string; min: number }[] {
  return [
    { name: "ink on panel", fg: p.ink, bg: p.panel, min: 4.5 },
    { name: "ink on soft", fg: p.ink, bg: p.soft, min: 4.5 },
    { name: "ink on ground", fg: p.ink, bg: p.ground, min: 4.5 },
    { name: "muted on panel", fg: p.muted, bg: p.panel, min: 4.5 },
    { name: "muted on soft", fg: p.muted, bg: p.soft, min: 4.5 },
    { name: "accent on panel", fg: p.accent, bg: p.panel, min: 4.5 },
    { name: "accent on soft (large numbers)", fg: p.accent, bg: p.soft, min: 3 },
    { name: "accentInk on accent", fg: p.accentInk, bg: p.accent, min: 4.5 },
    { name: "deepInk on deep", fg: p.deepInk, bg: p.deep, min: 4.5 },
  ];
}
