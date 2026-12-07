import { z } from "zod";
import { optionKey } from "./exerciseQuality";
import { homeworkDone } from "./homework";
import { EXERCISE_KINDS, type EnglishKind, type Exercise, type Lesson } from "./types";

/**
 * A tutor changes one game's words and answers before the child starts it
 * (F11-T04 "edit", Alibi 6 Dec 2026: wording, options and the right answer;
 * no games written from scratch).
 *
 * The game keeps its kind and the skills it practises; only what it says
 * changes. Once the child has started, or for a story's tasks (checked
 * against a fixed card), nothing can be changed here.
 */

const text = (min: number, max: number) => z.string().trim().min(min).max(max);
// Three, as every game built by the model has, and as the games draw them.
const options = z.array(text(1, 40)).length(3);

/** One round of each kind, as a hand edit or the AI's version must give it. */
export const ROUND: Record<EnglishKind, z.ZodType> = {
  choose: z.object({ sentence: text(3, 160), options, answer: z.number().int().min(0), why: text(0, 200) }),
  words: z.object({ meaning: text(3, 160), options, answer: z.number().int().min(0), why: text(0, 200) }),
  build: z.object({ answer: z.array(text(1, 30)).min(2).max(12), why: text(0, 200) }),
  catch: z.object({ word: text(1, 30), keep: z.boolean() }),
  repeat: z.object({ sentence: text(2, 160), tip: text(0, 160) }),
  dialogue: z.object({ them: text(1, 160), you: text(1, 160) }),
  speak: z.object({ question: text(3, 160), example: text(0, 220) }),
};

/** What one edit sends: the game as the tutor left it. */
export const ExerciseEditIn = z.object({
  index: z.number().int().min(0).max(20),
  title: text(1, 120),
  rule: text(3, 160).optional(),
  setting: text(3, 160).optional(),
  rounds: z.array(z.unknown()).min(1).max(12),
});
export type ExerciseEdit = z.infer<typeof ExerciseEditIn>;

/** Why this lesson's games cannot be changed now, or null when they can. */
export function editBlocked(lesson: Pick<Lesson, "homework" | "module" | "planCard">): string | null {
  const homework = lesson.homework;
  if (!homework?.exercises?.length) return "There are no games to change yet.";
  if (lesson.module?.storyId || lesson.planCard?.storyId) {
    return "A story's tasks stay as they were checked against its card.";
  }
  if (homeworkDone(homework) || homework.results?.length || homework.answers) {
    return "The child has started this homework, so its games stay as they are.";
  }
  return null;
}

export function editableKind(kind: string): kind is EnglishKind {
  return (EXERCISE_KINDS as readonly string[]).includes(kind);
}

/**
 * The game after the edit, or why it was refused. Checks what a game needs
 * to be playable: a gap in a "pick the word" sentence, distinct options, a
 * right answer among them, at least one word to keep.
 */
export function applyExerciseEdit(
  current: Exercise,
  edit: ExerciseEdit,
  now: string,
): { exercise: Exercise } | { error: string } {
  if (!editableKind(current.kind)) return { error: "This kind of task cannot be changed by hand." };
  const schema = ROUND[current.kind];
  const rounds: unknown[] = [];
  for (const [i, raw] of edit.rounds.entries()) {
    const parsed = schema.safeParse(raw);
    if (!parsed.success) return { error: `Round ${i + 1} is not complete.` };
    const round = parsed.data as Record<string, unknown>;
    if ("options" in round) {
      const opts = round.options as string[];
      const answer = round.answer as number;
      // The same rule the built games get (exerciseQuality.optionKey): a
      // choice written differently is still the same answer, and one of the
      // two would be marked wrong.
      if (new Set(opts.map(optionKey)).size !== opts.length) {
        return { error: `Round ${i + 1} has the same option twice.` };
      }
      if (answer >= opts.length) return { error: `Round ${i + 1} has no right answer picked.` };
    }
    if (current.kind === "choose" && (round.sentence as string).split("___").length !== 2) {
      return { error: `Round ${i + 1} needs exactly one gap, written ___.` };
    }
    rounds.push(round);
  }
  if (current.kind === "catch" && !rounds.some((r) => (r as { keep: boolean }).keep)) {
    return { error: "Keep at least one word for the child to catch." };
  }
  const exercise = {
    ...current,
    title: edit.title,
    ...(current.kind === "catch" && edit.rule ? { rule: edit.rule } : {}),
    ...(current.kind === "dialogue" && edit.setting ? { setting: edit.setting } : {}),
    rounds,
    edited: now,
  } as Exercise;
  return { exercise };
}
