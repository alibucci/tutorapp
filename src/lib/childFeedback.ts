import { homeworkDone } from "./homework";
import { analyseLearner, type SkillOutput } from "./learningOutputs";
import { forFamily, forFamilyLesson } from "./familyView";
import { setAside } from "./week";
import type { Lesson, Student } from "./types";

/**
 * What a child is told about how they are doing (F15-T03).
 *
 * Read straight from the learner's states (learningOutputs.analyseLearner),
 * run over the family's copies of the record (familyView.ts), so the tutor's
 * notes, removed results and their reasons are not there to leak. Out of that
 * only a topic's name and a short line reach the child: no mistakes, answers,
 * reasons, evidence ids, other children or the group.
 *
 * Three things are kept apart, because they are not the same:
 * - taught: met in a lesson or practised once, not yet shown;
 * - shown: done in practice or for the tutor, with or without help;
 * - kept: shown on their own, then shown again at least a week later.
 *
 * Rules of the wording:
 * - Nothing is a score, a rank, a streak or a level. A state is a plain
 *   sentence about one topic, never a number.
 * - "Can do" is said only for a demonstrated strength whose evidence is
 *   recent. An old strength is not claimed: it is something to try again.
 *   Help is said as help, never as doing it alone. Games at home never reach
 *   a strength by themselves (evidence.ts), so nothing here is made up.
 * - A topic with too little evidence is simply left out. "Not enough yet" is
 *   never shown as a weakness, and an empty result says it fills in with
 *   practice. "Needs practice" is the next thing to try, not a failing.
 * - Only what was taught or practised is named; nothing here judges beliefs,
 *   character or attitude.
 * - Wording follows the screen's style, which follows the child's age:
 *   `plain` for older learners, the friendlier game voice for younger ones.
 *   English only for now (the screen's language is an open product question).
 */
export type ChildFeedback = {
  /** Shown on their own and still there a week or more later. */
  kept: string[];
  /** Shown on their own, recently: they can do it. */
  canDo: string[];
  /** Under way: taught, or shown with help or only sometimes. */
  practising: { topic: string; line: string; stage: "taught" | "shown" }[];
  /**
   * Up to three topics worth trying next, each with the homework that
   * practises it when there is one: an open one first, else the newest
   * finished one to play again. Ones with practice to open come first, then
   * the most useful.
   */
  tryNext: { topic: string; lessonId: string | null; again: boolean }[];
  /** The line to show when there is nothing to say yet, else null. */
  empty: string | null;
};

const MAX_NEXT = 3;

type Line = "taught" | "helped" | "developing" | "needs_practice" | "stale";

const LINES: Record<"plain" | "game", Record<Line | "empty", string>> = {
  plain: {
    taught: "Just started",
    helped: "Done with some help",
    developing: "Getting there",
    needs_practice: "Worth another go",
    stale: "Been a while - worth a quick go",
    empty: "Nothing to show yet. This fills in as you practise.",
  },
  game: {
    taught: "Just started - nice!",
    helped: "Done with a little help!",
    developing: "Getting there!",
    needs_practice: "Try this one again soon",
    stale: "It's been a while - try it again!",
    empty: "Nothing here yet. It fills in as you practise!",
  },
};

/** Which line a skill gets, or null when it is a current strength or there is nothing to say. */
function lineOf(s: SkillOutput): Line | null {
  if (s.state === "insufficient_evidence") return null;
  if (s.state === "demonstrated_strength") return s.uncertain ? "stale" : null;
  if (s.state === "introduced") return "taught";
  if (s.state === "needs_practice") return "needs_practice";
  // Help is said as help; unknown help is not assumed either way.
  return s.helped ? "helped" : "developing";
}

/** Most useful to try first. Lower comes first. */
const PRIORITY: Record<Line, number> = { needs_practice: 0, stale: 1, developing: 2, helped: 3, taught: 4 };

export function forChild(
  student: Student,
  lessons: Lesson[],
  opts: { plain?: boolean; now?: string } = {},
): ChildFeedback {
  const words = LINES[opts.plain ? "plain" : "game"];
  const now = opts.now ?? new Date().toISOString();
  const own = lessons.map(forFamilyLesson);
  const a = analyseLearner(forFamily(student), own, { now });

  const kept: string[] = [];
  const canDo: string[] = [];
  const practising: ChildFeedback["practising"] = [];
  const next: { s: SkillOutput; line: Line }[] = [];

  for (const s of a.skills) {
    if (s.state === "demonstrated_strength" && !s.uncertain) {
      (s.retained ? kept : canDo).push(s.topic);
      continue;
    }
    const line = lineOf(s);
    if (!line) continue;
    practising.push({ topic: s.topic, line: words[line], stage: line === "taught" ? "taught" : "shown" });
    next.push({ s, line });
  }

  next.sort(
    (x, y) =>
      PRIORITY[x.line] - PRIORITY[y.line] || Number(y.s.due) - Number(x.s.due) || x.s.topic.localeCompare(y.s.topic),
  );
  // Something the child can open comes before something they cannot.
  const tryNext = next
    .map(({ s }) => ({ topic: s.topic, ...practiceFor(s.id, student.id, own) }))
    .sort((x, y) => Number(x.lessonId === null) - Number(y.lessonId === null))
    .slice(0, MAX_NEXT);

  return {
    kept: unique(kept),
    canDo: unique(canDo),
    practising,
    tryNext,
    empty: kept.length + canDo.length + practising.length === 0 ? words.empty : null,
  };
}

/**
 * The child's own homework that practises a skill: an open one first, else
 * the newest finished one to play again. Taken back or put away is never
 * offered; neither is a group's lesson.
 */
function practiceFor(
  skillId: string,
  studentId: string,
  lessons: Lesson[],
): { lessonId: string | null; again: boolean } {
  const fits = lessons
    .filter(
      (l) =>
        l.studentId === studentId &&
        l.kind !== "group" &&
        Boolean(l.homework?.sentAt) &&
        !setAside(l) &&
        Boolean(l.homework?.exercises?.some((e) => e.skillIds?.includes(skillId))),
    )
    .sort((x, y) => y.homework!.sentAt!.localeCompare(x.homework!.sentAt!));
  const open = fits.find((l) => !homeworkDone(l.homework));
  if (open) return { lessonId: open.id, again: false };
  return fits[0] ? { lessonId: fits[0].id, again: true } : { lessonId: null, again: false };
}

const unique = (xs: string[]) => [...new Set(xs)];
