import { forWeeklyNote } from "./learningOutputs";
import type { Lesson, Student } from "./types";

/**
 * What a child is told about how they are doing (F15-T03).
 *
 * A thin, child-safe slice of the same evidence the family's weekly note
 * reads (forWeeklyNote): the family's copies only, no mistakes, answers,
 * reasons or evidence ids, and nothing from other children or the group.
 *
 * Rules of the wording:
 * - Nothing is a score, a rank, a streak or a level. A state is a plain
 *   sentence about one topic, never a number.
 * - A topic with too little evidence is simply left out. "Not enough yet" is
 *   never shown as a weakness, and an empty result says it fills in with
 *   practice.
 * - "Needs practice" is shown as the next thing to try, not as a failing.
 * - Only what was taught or practised is named; nothing here judges beliefs,
 *   character or attitude.
 * - Language follows the screen's style: `plain` (older learners) or the
 *   friendlier game voice.
 */
export type ChildFeedback = {
  /** Things the child has shown they can do confidently. */
  canDo: string[];
  /** Topics under way, each with a short encouraging line. */
  practising: { topic: string; line: string }[];
  /** Up to three topics worth trying next, most useful first. */
  tryNext: string[];
  /** The line to show when there is nothing to say yet, else null. */
  empty: string | null;
};

const MAX_NEXT = 3;

const LINES = {
  plain: {
    introduced: "Just started",
    developing: "Getting there",
    needs_practice: "Worth another go",
    empty: "Nothing to show yet. This fills in as you practise.",
  },
  game: {
    introduced: "Just started - nice!",
    developing: "Getting there!",
    needs_practice: "Try this one again soon",
    empty: "Nothing here yet. It fills in as you practise!",
  },
} as const;

/** Map the family note's words (learningOutputs FAMILY_WORD) to a state key. */
const STATE_OF_WORD: Record<string, "introduced" | "developing" | "needs_practice"> = {
  "just started": "introduced",
  "getting there": "developing",
  "still working on this": "needs_practice",
};

export function forChild(
  student: Student,
  lessons: Lesson[],
  opts: { plain?: boolean; now?: string } = {},
): ChildFeedback {
  const words = LINES[opts.plain ? "plain" : "game"];
  const p = forWeeklyNote(student, lessons, { now: opts.now });
  const canDo = [...new Set(p.strengths)];
  const strong = new Set(canDo);
  const practising: ChildFeedback["practising"] = [];
  const tryNext: string[] = [];
  for (const x of p.progress) {
    if (strong.has(x.topic)) continue;
    const state = STATE_OF_WORD[x.word];
    if (!state) continue;
    practising.push({ topic: x.topic, line: words[state] });
    // A topic that needs another go is the best next step; then one in progress.
    if (state !== "introduced") tryNext.push(x.topic);
  }
  tryNext.sort((a, b) => rank(practising, a) - rank(practising, b));
  return {
    canDo,
    practising,
    tryNext: tryNext.slice(0, MAX_NEXT),
    empty: canDo.length === 0 && practising.length === 0 ? words.empty : null,
  };
}

function rank(items: ChildFeedback["practising"], topic: string): number {
  const line = items.find((i) => i.topic === topic)?.line ?? "";
  return /again|another/.test(line) ? 0 : 1;
}
