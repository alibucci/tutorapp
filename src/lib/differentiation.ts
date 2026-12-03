import { z } from "zod";
import { levelLabel, typicalLevel, type Learner } from "./learnerContext";
import { LEVELS } from "./profile";
import {
  SUPPORT_KINDS,
  type BlueprintLearner,
  type EnglishLevel,
  type LearnerSupport,
  type LessonBlueprint,
  type LevelPlace,
  type SupportKind,
} from "./types";

/**
 * A group lesson with one shared objective set and one sequence, and support
 * for each learner inside it (F03 LD-06, F03-T04).
 *
 * The model never sees a name or a student id. Each learner is a letter -
 * "learner A" - and the letter is mapped to the student id here, in code,
 * and kept on the blueprint. Whatever is later assessed against an activity
 * can then be tied back to the right child without the model ever knowing
 * who that was.
 *
 * What is not known stays unknown: a learner without a level is "level not
 * given", never placed above or below anyone. Pure (no store, no model).
 */

const LETTERS = "ABCDEFGH";

const rank = (level: EnglishLevel | undefined) => LEVELS.findIndex((l) => l.id === level);

/** Where a learner's level sits against the level the shared core is pitched at. */
export function placeOf(level: EnglishLevel | undefined, pitch: EnglishLevel | undefined): LevelPlace {
  if (!level || !pitch) return "unknown";
  const d = rank(level) - rank(pitch);
  return d < 0 ? "below" : d > 0 ? "above" : "at";
}

/**
 * The learner letters for a group, in the order the students are given.
 * One learner gets none: there is nobody to tell apart, and a lesson for one
 * child is designed as it always was.
 */
export function learnerRefs(students: { id: string; level?: EnglishLevel }[]): BlueprintLearner[] | undefined {
  if (students.length < 2) return undefined;
  const pitch = typicalLevel(students.map((s) => s.level));
  return students.slice(0, LETTERS.length).map((s, i) => ({
    ref: LETTERS[i],
    studentId: s.id,
    ...(s.level && { level: s.level }),
    place: placeOf(s.level, pitch),
  }));
}

/** The level a lesson's shared core is pitched at, and how it was chosen. */
export function pitchOf(levels: (EnglishLevel | undefined)[]): NonNullable<LessonBlueprint["pitch"]> {
  const known = levels.filter(Boolean);
  const level = typicalLevel(levels);
  if (!level) return { basis: "unknown" };
  return { level, basis: levels.length > 1 && new Set(known).size > 1 ? "typical" : "single" };
}

const PLACE_LINE: Record<LevelPlace, string> = {
  below: "below the group's typical level: needs support to take part in the shared activity",
  at: "at the group's typical level",
  above: "above the group's typical level: needs a stretch so they are not held back",
  unknown: "level not given - do not guess it; plan an early check of what they can do",
};

const WEAK_PER_LEARNER = 3;

/**
 * The group, learner by learner, for the lesson design prompt: a letter,
 * age, level and where it sits, goal, and - when the practice record is
 * sent - their own weak points (topics only, already without names). Never
 * a name, never the tutor's private notes.
 */
export function describeGroupLearners(learners: Learner[], refs: BlueprintLearner[], opts: { memory: boolean }): string {
  const lines = refs.map((r, i) => {
    const l = learners[i];
    if (!l) return "";
    const weak = opts.memory ? (l.memory?.weak ?? []).slice(0, WEAK_PER_LEARNER).map((p) => p.topic) : [];
    const record = !opts.memory
      ? ""
      : weak.length
        ? `Their own weak points from practice: ${weak.join("; ")}.`
        : l.memory
          ? "No weak points on their record."
          : "No practice record yet - assume no particular weakness.";
    return [
      `- Learner ${r.ref}:`,
      typeof l.age === "number" ? `age ${l.age};` : "age not given;",
      l.level ? `level ${levelLabel(l.level)}, ${PLACE_LINE[r.place]}.` : `${PLACE_LINE.unknown}.`,
      l.shortTasks ? "Needs short tasks." : "",
      record,
    ]
      .filter(Boolean)
      .join(" ");
  });
  return [
    "The learners one by one, by letter. The letters are for the tutor's plan only: never put a letter, or anything that singles a learner out, on a slide, a sheet or anything said to the group.",
    ...lines.filter(Boolean),
  ].join("\n");
}

/** How the model is asked for per-learner support, for a group only. */
export const SUPPORT_RULES = `
Inside each activity, give "support": per-learner help by letter, where it
helps - not every learner in every activity, and never a separate lesson.
Kinds: scaffolding (help to take part: a sentence frame, a model first,
pictures to point at), difficulty (the same task made easier or harder for
them), extension (a step further for whoever is ready), focus (a point of
their own to watch or practise, from their record). Each may have a check of
its own when it differs from the activity's. A learner below the group's
level gets scaffolding or an easier version somewhere; a learner above it
gets an extension or a harder version somewhere. A learner whose level is not
given gets no guess: at most a check of what they can do. The core of every
activity stays shared.`;

// ---------------------------------------------------------------------------
// The model's answer, held to the letters that exist
// ---------------------------------------------------------------------------

export const RawSupport = z.object({
  learner: z.string().max(20).describe('The learner\'s letter: "A"'),
  kind: z.enum(SUPPORT_KINDS).describe("scaffolding, difficulty, extension or focus"),
  // Cut to fit rather than lose the learner's support (F04-T06).
  text: z.preprocess((v) => (typeof v === "string" && v.length > 240 ? `${v.slice(0, 239).replace(/\s+\S*$/, "")}…` : v), z.string().max(240)).describe("What the tutor does for this learner inside the shared activity"),
  check: z.string().max(160).catch("").describe("How the tutor sees this learner got it, or empty"),
});

/** "A", "learner a", "Learner A." -> "A"; anything else -> "". */
export function letterOf(raw: string): string {
  const m = raw.trim().match(/^(?:learner\s+)?([a-h])\.?$/i);
  return m ? m[1].toUpperCase() : "";
}

function clip(text: string | undefined, max: number): string {
  const t = (text ?? "").trim().replace(/\s+/g, " ");
  return t.length > max ? `${t.slice(0, max - 1).trimEnd()}…` : t;
}

const SUPPORT_MAX = 8;

/**
 * Per-learner support as it may be stored: only letters this lesson has,
 * known kinds, no empty or repeated lines. Without letters (one learner),
 * nothing - a one-child lesson has no use for it.
 */
export function cleanSupport(
  raw: { learner: string; kind: string; text: string; check?: string }[] | undefined,
  refs: BlueprintLearner[] | undefined,
): LearnerSupport[] {
  if (!refs?.length || !raw?.length) return [];
  const known = new Set(refs.map((r) => r.ref));
  const out: LearnerSupport[] = [];
  for (const s of raw) {
    const learner = letterOf(s.learner);
    const text = clip(s.text, 240);
    if (!known.has(learner) || !text || !(SUPPORT_KINDS as readonly string[]).includes(s.kind)) continue;
    if (out.some((o) => o.learner === learner && o.kind === s.kind && o.text === text)) continue;
    const check = clip(s.check, 160);
    out.push({ learner, kind: s.kind as SupportKind, text, ...(check && { check }) });
    if (out.length >= SUPPORT_MAX) break;
  }
  return out;
}

/** The kinds that help a learner below the level, and those that stretch one above it. */
export const SUPPORTS: SupportKind[] = ["scaffolding", "difficulty"];
export const STRETCHES: SupportKind[] = ["extension", "difficulty"];

/** "Learner A (scaffolding): ..." lines for the materials step and the tutor. */
export function supportLines(support: LearnerSupport[] | undefined): string[] {
  return (support ?? []).map((s) => `Learner ${s.learner} (${s.kind}): ${s.text}${s.check ? ` Check: ${s.check}` : ""}`);
}
