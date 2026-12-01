import type { ChildMemory } from "./planMemory";
import { ADULT_AGE, GOALS, LEVELS, PLAIN_FROM_AGE, preferenceLines } from "./profile";
import type { EnglishLevel, LearningGoal, StudentProfile } from "./types";

/**
 * What a model is told about a learner, decided in one place.
 *
 * Before this, every generator put its own picture of the learner together:
 * the lesson planner never heard the learner's goal and wrote A1-A2 English
 * for everyone, homework assumed a child of 9 where the planner assumed 7.
 * Now the facts are read here, once, and each kind of writing takes the part
 * it needs:
 *
 * - a lesson (lessonPlan.ts): age, level, goal, short tasks, interests,
 *   background, the programme and the practice record - never a name, since
 *   cards are reused;
 * - homework, extra practice, Smart Review, the theme (exercises.ts,
 *   themeGen.ts): the learner by name, with the tutor's note, level and goal.
 *
 * The tutor's private notes are for the tutor alone: they never go to a
 * model (founders' decision, 1 Dec 2026), so nothing a model writes can
 * leak them to the family.
 *
 * The programme's own order still holds: mandatory lines first, topics to
 * avoid the strongest of them, then preferences (PREFERENCE_RULES in
 * profile.ts). Pure, so the tests run it as it is.
 */

/** One answer everywhere when nobody gave an age. */
export const AGE_UNKNOWN = 8;

/** Who the learner is, as far as the tutor has said. Unknown stays unknown. */
export type LearnerFacts = {
  age?: number;
  level?: EnglishLevel;
  goal?: LearningGoal;
  /** The tutor's own line about them. */
  about?: string;
  /** Their interests, as the tutor keeps them on the profile. */
  interests?: string;
  /** What they said they like, from the intro lesson notes. */
  likes?: string;
  nativeLanguage?: string;
  /** School, earlier English, exams. */
  background?: string;
  shortTasks: boolean;
  /** The learning programme as lines, hard limits marked (preferenceLines). */
  programme: string[];
};

export function learnerFacts(profile: StudentProfile | undefined, likes = ""): LearnerFacts {
  const p = profile ?? {};
  return {
    ...(p.age && { age: p.age }),
    ...(p.level && { level: p.level }),
    ...(p.goal && { goal: p.goal }),
    ...(p.about?.trim() && { about: p.about.trim() }),
    ...(p.interests?.trim() && { interests: p.interests.trim() }),
    ...(likes.trim() && { likes: likes.trim() }),
    ...(p.nativeLanguage?.trim() && { nativeLanguage: p.nativeLanguage.trim() }),
    ...(p.background?.trim() && { background: p.background.trim() }),
    shortTasks: Boolean(p.shortTasks),
    programme: preferenceLines(profile),
  };
}

export type AgeGroup = "child" | "teen" | "adult";

export function ageGroup(age: number | undefined): AgeGroup {
  const a = age ?? AGE_UNKNOWN;
  return a >= ADULT_AGE ? "adult" : a >= PLAIN_FROM_AGE ? "teen" : "child";
}

const AGE_WORD: Record<AgeGroup, string> = { child: "child", teen: "teenage", adult: "adult" };

// ---------------------------------------------------------------------------
// Level and goal, in words a model can write to
// ---------------------------------------------------------------------------

/**
 * The English a learner at each level can take. With no level given it is
 * A1-A2, which is what every lesson was written at before levels were read.
 */
const LANGUAGE: Record<EnglishLevel, string> = {
  beginner: "A1: very common words, sentences of three to six words",
  elementary: "A2: common everyday words, short simple sentences",
  intermediate: "B1: everyday and topic words, sentences up to about twelve words, linked with because, so, when",
  upper: "B2: a wide everyday range, natural longer sentences, some idioms",
  advanced: "C1: natural, idiomatic English at full length",
};
const LANGUAGE_UNKNOWN = "A1-A2: short sentences, common words";

/** The weakest level given, or none. */
export function weakestLevel(levels: (EnglishLevel | undefined)[]): EnglishLevel | undefined {
  const known = levels.map((l) => LEVELS.findIndex((x) => x.id === l)).filter((i) => i >= 0);
  return known.length ? LEVELS[Math.min(...known)].id : undefined;
}

/** The strongest level given, or none. */
export function strongestLevel(levels: (EnglishLevel | undefined)[]): EnglishLevel | undefined {
  const known = levels.map((l) => LEVELS.findIndex((x) => x.id === l)).filter((i) => i >= 0);
  return known.length ? LEVELS[Math.max(...known)].id : undefined;
}

/**
 * The level a group's shared lesson is pitched at (F03 LD-06): the middle of
 * the levels given, not the weakest. With an even count it is between the two
 * middle ones, rounded down: A1 and B1 meet at A2; A1 and A2 at A1, where
 * both can work and the A2 learner gets the stretch. Learners without a
 * level are left out, never guessed; none given is none.
 */
export function typicalLevel(levels: (EnglishLevel | undefined)[]): EnglishLevel | undefined {
  const known = levels
    .map((l) => LEVELS.findIndex((x) => x.id === l))
    .filter((i) => i >= 0)
    .sort((a, b) => a - b);
  if (!known.length) return undefined;
  const mid = known.length / 2;
  const at = known.length % 2 ? known[Math.floor(mid)] : Math.floor((known[mid - 1] + known[mid]) / 2);
  return LEVELS[at].id;
}

/** "Intermediate (B1)", or how an unknown level is read. */
export function levelLabel(level: EnglishLevel | undefined): string {
  return LEVELS.find((l) => l.id === level)?.label ?? "not given (assume A1-A2)";
}

export function languageFor(level: EnglishLevel | undefined): string {
  return level ? LANGUAGE[level] : LANGUAGE_UNKNOWN;
}

/** What each goal asks of a lesson. "Something else" says nothing: the programme does. */
const GOAL_FOCUS: Record<LearningGoal, string> = {
  school: "school English - the words and grammar a school course expects, with some reading and writing",
  speaking: "speaking - most of the time on talking: questions, role-play, telling; little writing",
  accent: "accent - pronunciation: listening and repeating, sounds, word stress and linking",
  other: "",
};

export function goalFocus(goal: LearningGoal | undefined): string {
  return goal ? GOAL_FOCUS[goal] : "";
}

/** Said with every private note, so it holds wherever the note goes. */

// ---------------------------------------------------------------------------
// One learner, by name: homework, practice, theme
// ---------------------------------------------------------------------------

/** The learner, in a few lines for a model to write for. */
export function describeOneLearner(name: string, facts: LearnerFacts): string {
  const level = LEVELS.find((l) => l.id === facts.level)?.label;
  const goal = GOALS.find((g) => g.id === facts.goal)?.label;
  return [
    `Learner: ${name}`,
    facts.age ? `Age: ${facts.age}` : `Age: not given (assume a child of about ${AGE_UNKNOWN})`,
    level ? `English level: ${level}` : "",
    goal ? `Goal: ${goal}` : "",
    facts.nativeLanguage ? `First language: ${facts.nativeLanguage}` : "",
    facts.background ? `Background: ${facts.background}` : "",
    facts.about ? `The tutor about them: ${facts.about}` : "",
    facts.interests ? `Interests: ${facts.interests}` : "",
    facts.likes ? `From the intro lesson notes, they like: ${facts.likes}` : "",
    facts.shortTasks ? "Keep everything short: few rounds, short sentences." : "",
  ]
    .filter(Boolean)
    .join("\n");
}

/**
 * The learner by name, straight from their profile, with what they said they
 * like in the intro lesson where the caller has it.
 */
export function describeLearner(
  name: string,
  profile: StudentProfile | undefined,
  likes = "",
): string {
  return describeOneLearner(name, learnerFacts(profile, likes));
}

// ---------------------------------------------------------------------------
// One learner or a group, without names: the lesson planner
// ---------------------------------------------------------------------------

/** A learner as the planner sees them. Never a name. */
export type Learner = Omit<LearnerFacts, "about" | "interests" | "likes" | "programme"> & {
  /** Their interests, the tutor's line about them and what they said they like. */
  interests: string;
  /**
   * Their learning programme as lines (preferenceLines in profile.ts), or
   * empty. Optional so a Learner made before it existed still describes.
   */
  preferences?: string;
  /**
   * What their practice shows (planMemory.ts): weak points, what is coming along,
   * what is solid. Topics only, no names. Absent for a child with no record.
   */
  memory?: ChildMemory;
};

export function plannerLearner(facts: LearnerFacts, memory?: ChildMemory): Learner {
  const { about, interests, likes, programme, ...rest } = facts;
  return {
    ...rest,
    interests: [interests, about, likes && `from the intro lesson: ${likes}`].filter(Boolean).join("; "),
    preferences: programme.join("\n"),
    ...(memory && { memory }),
  };
}

/**
 * The children's programmes, without names. One child, or a group whose
 * families all chose the same, gets it once. Different ones are listed child
 * by child: what any family wants avoided is avoided for the whole group -
 * a shared lesson cannot leave it out for one child only.
 */
export function describeProgrammes(learners: Learner[]): string {
  const each = learners.map((l) => (l.preferences ?? "").trim());
  const set = [...new Set(each.filter(Boolean))];
  if (!set.length) return "";
  if (learners.length === 1) return `The learning programme the family chose:\n${set[0]}`;
  if (set.length === 1 && each.every(Boolean)) {
    return `The learning programme the families chose (the same for every child):\n${set[0]}`;
  }
  const indent = (lines: string) => lines.replace(/^/gm, "  ");
  return [
    "The families' learning programmes, child by child. A topic any family wants avoided is avoided for the whole group; the other mandatory lines are kept to as far as a shared lesson can; the rest is worked in where it suits the group:",
    ...set.map((p) => `One child:\n${indent(p)}`),
  ].join("\n");
}

function whoLine(learners: Learner[]): string {
  const groups = [...new Set(learners.map((l) => ageGroup(l.age)))];
  if (learners.length === 1) {
    const g = groups[0];
    return g === "child" ? "One child." : `One ${AGE_WORD[g]} learner.`;
  }
  const word = groups.length === 1 && groups[0] === "child" ? "children" : "learners";
  return `A group of ${learners.length} ${word}, taught together.`;
}

function goalLines(learners: Learner[]): string[] {
  const focus = learners.map((l) => goalFocus(l.goal)).filter(Boolean);
  const set = [...new Set(focus)];
  if (!set.length) return [];
  if (learners.length === 1 || (set.length === 1 && focus.length === learners.length)) {
    return [`What the lessons are for: ${set[0]}. Shape the activities to it.`];
  }
  return [`What the lessons are for differs: ${set.join("; ")}. Keep a balance the whole group can use.`];
}

/**
 * The English on screen for a group whose given levels differ (F03 LD-06):
 * pitched at the group's typical level, with the learners below it
 * supported and the ones above it stretched inside the same activities - not
 * the whole lesson lowered to the weakest. A learner without a level is said
 * to be without one.
 */
function mixedLevelLines(levels: (EnglishLevel | undefined)[]): string[] {
  const typical = typicalLevel(levels);
  const unknown = levels.filter((l) => !l).length;
  const given = levels.flatMap((l) => LEVELS.find((x) => x.id === l)?.label ?? []);
  return [
    `English levels given: ${given.join(", ")}${
      unknown ? `; ${unknown === 1 ? "one learner's" : `${unknown} learners'`} level not given - do not guess it` : ""
    }.`,
    `Pitch the shared core on screen at the group's typical level, ${levelLabel(typical)}: ${languageFor(typical)}. Do not lower the whole lesson to the weakest learner.`,
    `Learners below it (down to ${levelLabel(weakestLevel(levels))}) get support inside the same activities - a sentence frame, a model answer first, fewer words to choose from. Learners above it (up to ${levelLabel(strongestLevel(levels))}) get a stretch, so they are not held back.`,
  ];
}

/**
 * The learners as the planner sees them: no names, the youngest first. One
 * learner, or a group at one level, is pitched at that level as always. A
 * group whose levels differ is pitched at its typical level, with support
 * and stretch around it (mixedLevelLines); its stronger children also get
 * the "harder" step on screen (lessonPlan.ts).
 */
export function describeLearners(learners: Learner[]): string {
  const ages = learners.map((l) => l.age).filter((a): a is number => typeof a === "number");
  const levels = learners.map((l) => l.level);
  const known = levels.filter(Boolean).length;
  const weakest = weakestLevel(levels);
  const mixed = new Set(levels.filter(Boolean)).size > 1;
  const lines = [
    whoLine(learners),
    ages.length
      ? `Ages: ${ages.join(", ")}. Build for the youngest (${Math.min(...ages)}).`
      : `Age: not given (assume about ${AGE_UNKNOWN}).`,
    ...(mixed
      ? mixedLevelLines(levels)
      : [
          `English level: ${levelLabel(weakest)}. Every word and sentence on screen fits ${languageFor(weakest)}${
            known > 1 ? ", for the weakest" : ""
          }.`,
        ]),
    ...goalLines(learners),
  ];
  if (learners.some((l) => l.shortTasks)) {
    lines.push("Short bursts: keep each activity short, change activity often, one instruction at a time.");
  }
  const interests = learners.map((l) => l.interests.trim()).filter(Boolean);
  lines.push(
    interests.length
      ? `What they are into:\n${interests.map((i) => `- ${i}`).join("\n")}${
          learners.length > 1 ? "\nUse what they share; if nothing is shared, pick a neutral theme." : ""
        }`
      : "What they are into: not recorded - pick a neutral, friendly theme.",
  );
  const background = learners
    .map((l) => [l.nativeLanguage && `first language ${l.nativeLanguage}`, l.background].filter(Boolean).join("; "))
    .filter(Boolean);
  if (background.length) lines.push(`Their background:\n${background.map((b) => `- ${b}`).join("\n")}`);
  const programmes = describeProgrammes(learners);
  if (programmes) lines.push(programmes);
  return lines.join("\n");
}
