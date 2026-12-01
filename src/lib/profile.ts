import type {
  EnglishLevel,
  EnglishKind,
  LearningDifficulty,
  LearningGoal,
  LearningPrefs,
  Student,
  StudentProfile,
} from "./types";

/**
 * Who a learner is, and what follows from it: how the homework looks, which
 * kinds of task it holds and how long it runs. The tutor describes the learner
 * once; everything else is worked out here, so it can change whenever the
 * description does.
 *
 * Pure: the browser shows the tutor what a profile will lead to.
 */

export const LEVELS: { id: EnglishLevel; label: string }[] = [
  { id: "beginner", label: "Beginner (A1)" },
  { id: "elementary", label: "Elementary (A2)" },
  { id: "intermediate", label: "Intermediate (B1)" },
  { id: "upper", label: "Upper-intermediate (B2)" },
  { id: "advanced", label: "Advanced (C1+)" },
];

export const GOALS: { id: LearningGoal; label: string }[] = [
  { id: "school", label: "School English" },
  { id: "speaking", label: "Speaking" },
  { id: "accent", label: "Accent" },
  { id: "other", label: "Something else" },
];

/** From here on the homework drops the game: no points, no quests. */
export const PLAIN_FROM_AGE = 14;
/** From here on there is no parent to write to. */
export const ADULT_AGE = 18;

export const ABOUT_MAX = 400;
export const PARENT_WISH_MAX = 200;

/** The rest of the profile's free text. Short: each is a line, not an essay. */
export const PROFILE_MAX = {
  nativeLanguage: 60,
  interests: 300,
  background: 300,
  tutorNotes: 600,
} as const;
type ProfileText = keyof typeof PROFILE_MAX;
const PROFILE_TEXTS = Object.keys(PROFILE_MAX) as ProfileText[];

/**
 * Fields an older form does not know about. The profile form replaces the
 * profile whole, so these are kept unless the form sends them, empty or not.
 */
const KEPT_UNLESS_SENT = ["parentWish", ...PROFILE_TEXTS] as const;

export function lookFor(profile: StudentProfile | undefined): "game" | "plain" {
  if (profile?.look) return profile.look;
  return (profile?.age ?? 0) >= PLAIN_FROM_AGE ? "plain" : "game";
}

/** A grown-up learner has nobody to send a parent's message to. */
export function hasParent(student: Pick<Student, "profile">): boolean {
  return (student.profile?.age ?? 0) < ADULT_AGE;
}

/**
 * Which kinds of task fit the goal. School English keeps the three games a
 * child already knows; the spoken goals swap them for talking.
 */
export function formatsFor(profile: StudentProfile | undefined): EnglishKind[] {
  const all: Record<LearningGoal, EnglishKind[]> = {
    school: ["choose", "build", "catch"],
    speaking: ["dialogue", "speak", "words"],
    accent: ["repeat", "dialogue", "speak"],
    other: ["choose", "words", "speak"],
  };
  const formats = all[profile?.goal ?? "school"];
  // Short bursts: two things, not three.
  return profile?.shortTasks ? formats.slice(0, 2) : formats;
}

/** The profile as the tutor typed it, checked. Null when it does not fit. */
export function readProfile(input: unknown): StudentProfile | null {
  if (!input || typeof input !== "object" || Array.isArray(input)) return null;
  const raw = input as Record<string, unknown>;
  const profile: StudentProfile = {};
  if (raw.age !== undefined && raw.age !== null && raw.age !== "") {
    const age = Number(raw.age);
    if (!Number.isInteger(age) || age < 3 || age > 99) return null;
    profile.age = age;
  }
  if (raw.level !== undefined && raw.level !== "") {
    if (!LEVELS.some((l) => l.id === raw.level)) return null;
    profile.level = raw.level as EnglishLevel;
  }
  if (raw.goal !== undefined && raw.goal !== "") {
    if (!GOALS.some((g) => g.id === raw.goal)) return null;
    profile.goal = raw.goal as LearningGoal;
  }
  if (typeof raw.about === "string" && raw.about.trim()) {
    profile.about = raw.about.trim().slice(0, ABOUT_MAX);
  }
  if (raw.shortTasks === true) profile.shortTasks = true;
  if (raw.look === "game" || raw.look === "plain") profile.look = raw.look;
  if (typeof raw.parentWish === "string" && raw.parentWish.trim()) {
    profile.parentWish = raw.parentWish.trim().slice(0, PARENT_WISH_MAX);
  }
  // Left out when empty: an unknown first language stays unknown, never a default.
  for (const key of PROFILE_TEXTS) {
    const text = raw[key];
    if (typeof text === "string" && text.trim()) profile[key] = text.trim().slice(0, PROFILE_MAX[key]);
  }
  return profile;
}

/**
 * The profile a form saves, from what it sent and the record as it is now.
 * Fields the form did not send are kept (KEPT_UNLESS_SENT), and the
 * learning programme is never the profile form's to change.
 */
export function mergeProfileForm(
  form: StudentProfile,
  sent: Record<string, unknown>,
  current: StudentProfile | undefined,
): StudentProfile {
  const next: StudentProfile = { ...form };
  for (const key of KEPT_UNLESS_SENT) {
    const kept = current?.[key];
    if (kept && !(key in sent)) next[key] = kept;
  }
  if (current?.learning) next.learning = current.learning;
  return next;
}

/** The parents' requirement as the programme form sends it: trimmed, or none. */
export function readParentWish(input: unknown): string | undefined {
  return typeof input === "string" ? input.trim().slice(0, PARENT_WISH_MAX) || undefined : undefined;
}

/** Who saved the profile last, and when. The server's clock and session, never the form's. */
export function stampProfile(profile: StudentProfile, by: string, at = new Date().toISOString()): StudentProfile {
  return { ...profile, changed: { at, by } };
}

/**
 * The parents' wish typed on a lesson plan before the profile kept it. Read
 * only while no child on the plan has a parent requirement on their profile:
 * the profile is the one place it is kept now, and an old plan still reads.
 */
export function legacyPlanWishes(
  planWishes: string | undefined,
  profiles: (StudentProfile | undefined)[],
): string | undefined {
  if (profiles.some((p) => p?.parentWish?.trim())) return undefined;
  return planWishes?.trim() || undefined;
}

// ---------------------------------------------------------------------------
// The learning programme: what the family wants taught, set once
// ---------------------------------------------------------------------------

export const DIFFICULTIES: { id: LearningDifficulty; label: string }[] = [
  { id: "easier", label: "A step easier than their level" },
  { id: "level", label: "At their level" },
  { id: "stretch", label: "A step above their level (a stretch)" },
];

/** Long enough for a sentence or two each; the prompt stays short. */
export const LEARNING_MAX = {
  objectives: 300,
  curriculum: 200,
  include: 300,
  avoid: 300,
  requirements: 400,
  preferences: 300,
  instructions: 400,
  workload: 200,
} as const;

type LearningText = keyof typeof LEARNING_MAX;
const LEARNING_TEXTS = Object.keys(LEARNING_MAX) as LearningText[];

/**
 * What each part of the programme is, and whether it is mandatory: the one
 * list that says which is which. Mandatory lines hold in everything made for
 * the learner; the rest are preferences, worked in where they fit. Listed in
 * the order a model reads them, the mandatory first and strongest first
 * (PREFERENCE_RULES says how a clash is settled). The parents' requirement
 * is kept on the profile, the rest under `learning`.
 */
export const PROGRAMME: { key: LearningText | "parentWish"; label: string; mandatory: boolean }[] = [
  { key: "avoid", label: "Topics to AVOID (a hard limit)", mandatory: true },
  { key: "requirements", label: "Content requirements", mandatory: true },
  { key: "curriculum", label: "Curriculum", mandatory: true },
  { key: "parentWish", label: "What the parents require (confirmed by the tutor)", mandatory: true },
  { key: "objectives", label: "Objectives", mandatory: false },
  { key: "instructions", label: "The tutor's instructions for this learner", mandatory: false },
  { key: "include", label: "Topics to include", mandatory: false },
  { key: "preferences", label: "How they like to learn", mandatory: false },
  { key: "workload", label: "Workload agreed", mandatory: false },
];

/**
 * The programme as it is stored: trimmed, empty fields and the defaults left
 * out, so an untouched form stores nothing at all. Undefined when empty.
 */
export function cleanLearning(prefs: LearningPrefs | undefined): LearningPrefs | undefined {
  if (!prefs) return undefined;
  const out: LearningPrefs = {};
  for (const key of LEARNING_TEXTS) {
    const text = prefs[key]?.trim().replace(/\s+/g, " ");
    if (text) out[key] = text.slice(0, LEARNING_MAX[key]);
  }
  if (prefs.difficulty === "easier" || prefs.difficulty === "stretch") out.difficulty = prefs.difficulty;
  if (prefs.approval === true) out.approval = true;
  return Object.keys(out).length ? out : undefined;
}

const DIFFICULTY_LINE: Record<Exclude<LearningDifficulty, "level">, string> = {
  easier: "one step easier than their level - never more than one step",
  stretch: "one step above their level, as a stretch - never more than one step",
};

/**
 * The programme as lines for a model, without a heading: a group's plan puts
 * several children's lines together (lessonPlan.ts describeLearners). Each
 * line says whether it is mandatory, so the mark survives being put together
 * with other children's. Whether the tutor approves practice first is not
 * the model's business, so it is left out.
 */
export function preferenceLines(profile: StudentProfile | undefined): string[] {
  const p = profile?.learning ?? {};
  const difficulty = p.difficulty && p.difficulty !== "level" ? DIFFICULTY_LINE[p.difficulty] : "";
  const lines = PROGRAMME.map(({ key, label, mandatory }) => {
    const text = (key === "parentWish" ? profile?.parentWish : p[key])?.trim();
    return text ? `- ${mandatory ? "MANDATORY - " : ""}${label}: ${text}` : "";
  });
  return [...lines, difficulty ? `- Difficulty: ${difficulty}` : ""].filter(Boolean);
}

/**
 * The learner's programme as a short block for any prompt that writes
 * learning content. Empty when nothing is set, so a learner without one gets
 * exactly the prompt they always had. Smart Review and anything else that
 * writes content for a learner calls this too.
 */
export function describePreferences(profile: StudentProfile | undefined): string {
  const lines = preferenceLines(profile);
  return lines.length ? `The learning programme the family and tutor chose:\n${lines.join("\n")}` : "";
}

/**
 * How a model is to read that block. Added to the system prompt only when
 * there is a block to read.
 */
export const PREFERENCE_RULES = `THE LEARNING PROGRAMME (given with the learner):
- Lines marked MANDATORY hold in everything you write for this learner. The
  other lines are preferences: worked in where they fit, never in place of a
  mandatory line.
- Topics to avoid are hard limits. Never use them anywhere: not in a sentence,
  an option, an example, a name or a picture idea.
- The curriculum says what the content is about; the content requirements say
  what it may be built from; what the parents require was confirmed by the
  tutor. Where mandatory lines cannot all be met, topics to avoid win, then
  the content requirements, then the curriculum, then the parents.
- What this piece of work is for - the lesson it practises, or what the tutor
  asks for here - comes first, for this piece only. It never overrides topics
  to avoid or the content requirements, and the rest of the mandatory lines
  are kept to as far as it allows.
- Interests make examples and stories relevant. They never replace the
  curriculum, the objectives or the topic of the lesson, and are not forced
  in where they do not fit.
- Difficulty moves the level by one step at most, easier or harder.
- The game theme - the hero, the adventure, the look - is decoration only. It
  never replaces the learning content and never decides what is taught.
- A religious focus (Bible stories) is revision of what the lessons already
  told, never new teaching: use only the names, events and words the lessons
  gave, exactly as told. Never add to a story, retell one that was not taught,
  or write anything new about faith.`;

/** Who the homework talks to: a child, or someone who is not one. */
export function isChild(profile: StudentProfile | undefined): boolean {
  return lookFor(profile) === "game";
}
