import type { HomeworkWorkload, TeachingPrefs } from "./types";

/**
 * How the tutor usually teaches, and where it stands among everything else a
 * model is told.
 *
 * Three scopes, kept apart:
 * - the tutor's defaults (`Tutor.teaching`), set once in their account;
 * - a learner's own version of any of them (`Student.teaching`), which wins
 *   for that learner;
 * - this task's instruction (a rebuild's wish, an extra homework request),
 *   which wins for this task only and is never written back here.
 *
 * The order everything is weighed in (SI-04) is INSTRUCTION_ORDER below, the
 * one place it is written down; the prompt text is made from it. A tutor with
 * no defaults gets exactly the prompts they always had. Pure, so the tests
 * run it as it is.
 */

// ---------------------------------------------------------------------------
// The order of authority, highest first
// ---------------------------------------------------------------------------

export const INSTRUCTION_ORDER = [
  { id: "safety", text: "Safety, privacy and the platform's rules - every rule above that says never or always" },
  {
    id: "mandatory",
    text: "Mandatory constraints: topics to avoid, content requirements, the curriculum focus and what the parents require, from the learning programme",
  },
  {
    id: "task",
    text: 'This task\'s instruction: what the tutor asks for now ("The tutor asks", "What the tutor wants practised")',
  },
  {
    id: "needs",
    text: "The learner's needs and objectives: age, level, goal, short tasks, what their practice shows, the programme's objectives",
  },
  {
    id: "preferences",
    text: "The learner's preferences: interests, topics to include, what the parents asked for, and the tutor's teaching choices marked \"for this learner\"",
  },
  { id: "tutor", text: "The tutor's usual way of teaching (the tutor's teaching defaults)" },
  { id: "platform", text: "Your own defaults" },
] as const;

export type InstructionLevel = (typeof INSTRUCTION_ORDER)[number]["id"];

/** True when `a` comes before `b`: it wins where the two disagree. */
export function outranks(a: InstructionLevel, b: InstructionLevel): boolean {
  const at = (id: InstructionLevel) => INSTRUCTION_ORDER.findIndex((l) => l.id === id);
  return at(a) < at(b);
}

// ---------------------------------------------------------------------------
// The fields, and how they are stored
// ---------------------------------------------------------------------------

/** Long enough for a sentence or two each; the prompt stays short. */
export const TEACHING_MAX = {
  approach: 300,
  structure: 300,
  activities: 300,
  visuals: 200,
  explanationLanguage: 40,
  instructions: 500,
} as const;

export type TeachingText = keyof typeof TEACHING_MAX;
export const TEACHING_TEXTS = Object.keys(TEACHING_MAX) as TeachingText[];

export const TEACHING_LABELS: Record<TeachingText, string> = {
  approach: "Teaching approach",
  structure: "Lesson structure",
  activities: "Activities",
  visuals: "Visual style",
  explanationLanguage: "Language of your notes",
  instructions: "Anything else",
};

export const WORKLOADS: { id: HomeworkWorkload; label: string }[] = [
  { id: "light", label: "Light: fewer, shorter tasks" },
  { id: "usual", label: "Usual" },
  { id: "more", label: "More: the most rounds each task allows" },
];

/** A language's name, not a sentence: "Russian", "Chinese (Mandarin)". */
const LANGUAGE_NAME = /^[\p{L}][\p{L} ,()'-]*$/u;

/**
 * The defaults as the form sent them, checked. Trimmed, spaces collapsed,
 * cut to length, empty fields left out. Undefined when nothing is left - an
 * emptied form clears them. Null when something cannot be right.
 */
export function readTeaching(input: unknown): TeachingPrefs | undefined | null {
  if (input === null || input === undefined) return undefined;
  if (typeof input !== "object" || Array.isArray(input)) return null;
  const raw = input as Record<string, unknown>;
  const out: TeachingPrefs = {};
  for (const key of TEACHING_TEXTS) {
    const value = raw[key];
    if (value === undefined || value === null) continue;
    if (typeof value !== "string") return null;
    const text = value.trim().replace(/\s+/g, " ").slice(0, TEACHING_MAX[key]).trim();
    if (text) out[key] = text;
  }
  if (out.explanationLanguage && !LANGUAGE_NAME.test(out.explanationLanguage)) return null;
  if (raw.workload !== undefined && raw.workload !== null && raw.workload !== "") {
    if (!WORKLOADS.some((w) => w.id === raw.workload)) return null;
    out.workload = raw.workload as HomeworkWorkload;
  }
  return Object.keys(out).length ? out : undefined;
}

// ---------------------------------------------------------------------------
// What a generator gets: the defaults with the learners' own versions applied
// ---------------------------------------------------------------------------

/** One field, resolved, and whose it is: "group" when the children differ and the text says who. */
type Resolved<T> = { value: T; from: "learner" | "group" | "tutor" };

/** The teaching a generator works to. Empty when nobody set anything. */
export type Teaching = Partial<Record<TeachingText, Resolved<string>>> & {
  workload?: Resolved<HomeworkWorkload>;
};

/**
 * The tutor's defaults with each learner's own version applied, field by
 * field. One learner: theirs wins. A group whose children differ keeps every
 * version, without names, so the model can make room for each; a child with
 * none of their own keeps the tutor's. Nothing passed in is changed.
 */
export function teachingFor(
  tutor: TeachingPrefs | undefined,
  learners: (TeachingPrefs | undefined)[] = [],
): Teaching {
  const out: Teaching = {};
  for (const key of TEACHING_TEXTS) {
    const own = tutor?.[key]?.trim() ?? "";
    const each = learners.map((l) => l?.[key]?.trim() ?? "");
    const set = [...new Set(each.filter(Boolean))];
    if (!set.length) {
      if (own) out[key] = { value: own, from: "tutor" };
      continue;
    }
    if (set.length === 1 && each.every(Boolean)) {
      out[key] = learners.length === 1 ? { value: set[0], from: "learner" } : { value: `for every child: ${set[0]}`, from: "group" };
      continue;
    }
    const who = (n: number) => (n === 1 ? "for one child" : `for ${n} children`);
    const parts = set.map((t) => `${who(each.filter((e) => e === t).length)}: ${t}`);
    if (own && each.some((e) => !e)) parts.push(`for the others: ${own}`);
    out[key] = { value: parts.join("; "), from: "group" };
  }
  // Homework is for one learner at a time; a group's plan has none.
  const mine = learners.length === 1 ? learners[0]?.workload : undefined;
  if (mine) out.workload = { value: mine, from: "learner" };
  else if (tutor?.workload) out.workload = { value: tutor.workload, from: "tutor" };
  return out;
}

/**
 * What a learner's homework is cut to. Short tasks the learner needs always
 * hold; a "light" default cuts it too. "More" cannot lengthen it past what
 * each task allows, so it is guidance in the prompt only (describeTeaching).
 */
export function homeworkShort(shortTasks: boolean, teaching: Teaching): boolean {
  return shortTasks || teaching.workload?.value === "light";
}

// ---------------------------------------------------------------------------
// The prompt text
// ---------------------------------------------------------------------------

/** Which kind of writing reads the defaults. Each takes only what it can use. */
export type TeachingUse = "month" | "lesson" | "sheets" | "homework";

const USES: Record<TeachingUse, (TeachingText | "workload")[]> = {
  month: ["approach", "structure", "activities", "instructions"],
  lesson: ["approach", "structure", "activities", "visuals", "explanationLanguage", "instructions"],
  sheets: ["approach", "activities", "visuals", "instructions"],
  homework: ["approach", "activities", "workload", "instructions"],
};

function line(key: TeachingText, value: string, use: TeachingUse): string {
  if (key === "explanationLanguage") {
    return `- Language of the tutor's notes: ${value}. Write the tutor's notes on each slide in ${value}. Everything the learners see, and the words to learn, stay in English.`;
  }
  if (key === "visuals") return `- Visual style: ${value}. Use it for the picture ideas and emoji, as far as it suits the learners' age.`;
  if (key === "activities" && use === "homework") return `- Activities: ${value}. Only within the kinds of task given above.`;
  return `- ${TEACHING_LABELS[key]}: ${value}`;
}

function workloadLine(workload: HomeworkWorkload, shortTasks: boolean): string {
  if (workload === "more" && shortTasks) {
    // A learner's need outranks the tutor's usual amount: say so, not drop it quietly.
    return "- Homework size: the tutor usually gives fuller homework, but short tasks are needed here, and they come first.";
  }
  if (workload === "more") return "- Homework size: fuller - give the most rounds each task allows.";
  if (workload === "light") return "- Homework size: light - keep every task quick.";
  return "";
}

/**
 * The defaults as a block for the user prompt, or "" when there are none for
 * this kind of writing - the prompt is then exactly as it was.
 */
export function describeTeaching(teaching: Teaching | undefined, use: TeachingUse, opts: { shortTasks?: boolean } = {}): string {
  if (!teaching) return "";
  const lines = USES[use]
    .map((key) => {
      if (key === "workload") return teaching.workload ? workloadLine(teaching.workload.value, Boolean(opts.shortTasks)) : "";
      const field = teaching[key];
      if (!field) return "";
      return line(key, field.value, use) + (field.from === "learner" ? " (for this learner)" : "");
    })
    .filter(Boolean);
  if (!lines.length) return "";
  return `The tutor's teaching defaults - how they usually teach. They come below the learning programme, this task's instruction and the learner's needs:\n${lines.join("\n")}`;
}

/**
 * How a model is to weigh the defaults against everything else, written from
 * INSTRUCTION_ORDER. Only a lesson has a place to tell the tutor what gave
 * way (the slide notes); elsewhere the higher one simply wins.
 */
export function teachingRules(use: TeachingUse): string {
  const order = INSTRUCTION_ORDER.map((l, i) => `${i + 1}. ${l.text}.`).join("\n");
  return `HOW TO WEIGH WHAT YOU ARE GIVEN, highest first:
${order}
- Where two disagree, follow the higher one. The tutor's defaults never lift
  a rule above them: a topic to avoid stays avoided and a content requirement
  stays met, whatever the defaults say.
- This task's instruction replaces a default for this task only - a grammar
  check asked for where the tutor usually tells stories is a grammar check.
- A default this kind of task cannot follow is left out. Never invent
  something to satisfy it.
- The defaults are the tutor's own notes: never quote or mention them in
  anything a learner or family sees.${
    use === "lesson"
      ? `
- Where a default had to give way to something higher, say so in one short
  line of the tutor's notes on the slide it affects.`
      : ""
  }`;
}

/** The system prompt with the weighing rules, only when there are defaults to weigh. */
export function withTeaching(system: string, teaching: Teaching | undefined, use: TeachingUse): string {
  return describeTeaching(teaching, use) ? `${system}\n\n${teachingRules(use)}` : system;
}
