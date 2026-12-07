import { CHARACTER_CARDS } from "@/content/character/cards";
import { GENESIS } from "@/content/christianity/genesis";
import { forFamily, forFamilyLesson } from "./familyView";
import { attributionOf } from "./learningEvidence";
import { FAMILY_WORD, analyseLearner } from "./learningOutputs";
import { parentEvidence, type ParentEvidence } from "./parentEvidence";
import type { LearningState, Lesson, Student } from "./types";

/**
 * The parent's summary (F16-T02): what the tutor's records say about this one
 * child, in the words the family already reads.
 *
 * Three things, never one number:
 * - learning: the F02 descriptive states (evidence.ts), read through the same
 *   shared analytics the tutor's pages and the weekly note use. The family's
 *   wording is `learningOutputs.ts`'s, so a parent reads the state the tutor's
 *   records actually hold - not a second taxonomy, and never a score;
 * - coverage: what the lessons' own checks confirmed was covered - Bible story
 *   items and character-card topics. Taught is not learnt, so this is kept
 *   apart from English attainment and is never rated (D35);
 * - evidence: the counts and plain limits of slice 1 (parentEvidence.ts).
 *
 * A skill with too little evidence is left unsaid and the page says
 * "not enough yet". Missing evidence is never shown as failure or weakness.
 *
 * Child isolation: a summary is made for exactly one child. Lessons handed in
 * are filtered to that child's own and to group lessons they were in, and the
 * tutor-only plan check is read here, never handed on - what leaves this
 * module is plain states, titles and counts.
 */

/** A skill's F02 state, said the way the family's weekly note says it. */
export type ParentSkillState = {
  topic: string;
  /** evidence.ts's state, exactly as the tutor's records give it. */
  state: LearningState;
  /** The same state in the family's words (learningOutputs.ts). */
  word: string;
};

export type ParentLearning = {
  /** Demonstrated strength: shown unaided, and not contradicted since. */
  strengths: ParentSkillState[];
  /** Developing: getting there, including with help. */
  developing: ParentSkillState[];
  needsPractice: ParentSkillState[];
  /** Introduced: met, not enough shown yet to say more. */
  started: ParentSkillState[];
  /** Every state the evidence can speak about, once. */
  said: ParentSkillState[];
  /** Nothing has enough evidence yet. Said plainly; never a weakness. */
  thin: boolean;
};

/** One story the lesson checks confirmed was covered, with its confirmed items. */
export type CoveredStory = { title: string; items: number };

export type ParentCoverage = {
  /** Bible stories confirmed covered, each with how many facts were confirmed. */
  stories: CoveredStory[];
  /** Confirmed story items over all those stories, counted once each. */
  storyItems: number;
  /** Character-card topics confirmed covered. Titles only, never a rating. */
  topics: string[];
  /** At least one story or topic was confirmed covered. */
  confirmed: boolean;
};

export type ParentSummary = {
  learning: ParentLearning;
  coverage: ParentCoverage;
  evidence: ParentEvidence;
};

/** The plain sentence for a child with too little evidence. Never a judgement. */
export const NOT_ENOUGH_LEARNING =
  "There is not enough evidence yet to say what is going well or what needs practice.";

/** The same, for a page with no confirmed story or character coverage. */
export const NOT_ENOUGH_COVERAGE =
  "Not enough has been confirmed yet to say which books, stories or topics were covered.";

/** The F02 states, grouped as a parent reads them. */
function learningOf(student: Student, lessons: Lesson[], now: string): ParentLearning {
  // The shared analytics (learningOutputs.ts): the same states and evidence
  // the tutor's pages and the weekly note read. Nothing here decides a state.
  const analytics = analyseLearner(student, lessons, { now });
  const said: ParentSkillState[] = [];
  for (const s of analytics.skills) {
    // A contested state (D40) names no conclusion until the tutor confirms it.
    if (s.unresolved) continue;
    const word = FAMILY_WORD[s.state];
    if (word) said.push({ topic: s.topic, state: s.state, word });
  }
  const at = (state: LearningState) => said.filter((s) => s.state === state);
  return {
    strengths: at("demonstrated_strength"),
    developing: at("developing"),
    needsPractice: at("needs_practice"),
    started: at("introduced"),
    said,
    thin: said.length === 0,
  };
}

/**
 * What the lesson checks confirmed was covered (D35): story facts marked done
 * or partly done, and character cards whose planned work was reached. A
 * lesson with no check, or a story with no confirmed fact, is left out - it
 * waits for the tutor rather than being guessed. Missed and unclear points are
 * never counted, and no point is rated.
 *
 * Reads raw lessons because the confirmed check is the tutor's (familyView.ts
 * keeps it out of the family's copy). Only titles and counts leave here.
 */
function coverageOf(studentId: string, lessons: Lesson[], groupLessons: Lesson[]): ParentCoverage {
  const byId = new Map([...lessons, ...groupLessons].map((l) => [l.id, l]));
  const stories = new Map<string, { title: string; facts: Set<string> }>();
  const topics = new Map<string, string>();

  for (const lesson of lessons) {
    // This child's own lesson, or their copy of a group lesson they were in.
    // A group lesson nobody put this child in is the group's, not theirs.
    if (attributionOf(lesson, studentId) !== "individual") continue;
    const holder = (lesson.groupId ? byId.get(lesson.groupId) : undefined) ?? lesson;
    const card = holder.planCard;
    const check = holder.planCheck;
    // No card: nothing was planned. No check: not confirmed, so not counted.
    if (!card || !check) continue;
    const reached = new Set([...check.done, ...check.partial]);

    if (card.storyId) {
      const story = GENESIS.find((s) => s.id === card.storyId);
      if (!story) continue;
      const facts = story.facts.filter((f) => !f.frame).map((f) => f.say);
      const covered = facts.filter((f) => reached.has(f));
      if (!covered.length) continue;
      const seen = stories.get(story.id) ?? { title: story.title, facts: new Set<string>() };
      for (const fact of covered) seen.facts.add(fact);
      stories.set(story.id, seen);
    }

    if (card.characterId && reached.size > 0) {
      const title = CHARACTER_CARDS.find((c) => c.id === card.characterId)?.title;
      if (title) topics.set(card.characterId, title);
    }
  }

  const list = [...stories.values()].map((s) => ({ title: s.title, items: s.facts.size }));
  return {
    stories: list,
    storyItems: list.reduce((n, s) => n + s.items, 0),
    topics: [...topics.values()],
    confirmed: list.length > 0 || topics.size > 0,
  };
}

/**
 * The parent's summary for one child. `lessons` are the child's own lessons
 * and `groupLessons` the group lessons to look among; both are filtered by
 * the child here as well, so handing in a sibling's record cannot put it on
 * this child's page.
 */
export function parentSummary(
  student: Student,
  lessons: Lesson[],
  groupLessons: Lesson[] = [],
  now = new Date().toISOString(),
): ParentSummary {
  const own = lessons.filter((l) => l.studentId === student.id);
  const groups = groupLessons.filter((l) => (l.groupStudentIds ?? [l.studentId]).includes(student.id));
  const family = forFamily(student);
  const copies = own.map(forFamilyLesson);
  return {
    learning: learningOf(family, copies, now),
    coverage: coverageOf(student.id, own, groups),
    evidence: parentEvidence(copies, groups.map(forFamilyLesson)),
  };
}
