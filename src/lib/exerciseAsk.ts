import { z } from "zod";
import { applyExerciseEdit, editableKind, ROUND, type ExerciseEdit } from "./exerciseEdit";
import { complete, WRITING } from "./llm";
import { isChild } from "./profile";
import { maskName, maskNameDeep, nameForms, unmaskNameDeep } from "./redact";
import type { EnglishKind, Exercise, Student } from "./types";

/**
 * The tutor asks the AI to change one game in their own words (F11-T04, D37:
 * "targeted AI-requested edits"): "make it about football", "easier words",
 * "only go/went and eat/ate".
 *
 * Nothing is saved here. The AI's version goes back into the tutor's edit
 * form, and only "Save the game" keeps it, through the same checks as a hand
 * edit (exerciseEdit.ts). So a game the AI got wrong is never sent, and the
 * tutor sees every word before the child does.
 *
 * Only this one game goes to the model: no lesson, no transcript, no notes,
 * and the learner's name is masked both ways.
 */

export const ExerciseAskIn = z.object({
  index: z.number().int().min(0).max(20),
  instruction: z.string().trim().min(3).max(300),
});

const text = (min: number, max: number) => z.string().trim().min(min).max(max);

/** The game the model returns: the same shape a hand edit sends. */
export function askSchema(kind: EnglishKind) {
  return z.object({
    title: text(1, 120),
    ...(kind === "catch" ? { rule: text(3, 160) } : {}),
    ...(kind === "dialogue" ? { setting: text(3, 160) } : {}),
    rounds: z.array(ROUND[kind]).min(1).max(12),
  });
}

const KIND: Record<EnglishKind, string> = {
  choose: `"sentence" has exactly one gap written ___; "options" are three different
words; "answer" is the index (0, 1 or 2) of the right one; "why" is one short
line shown after the tap.`,
  words: `"meaning" says what the word means, or is a sentence with it missing as ___;
"options" are three different words; "answer" is the index (0, 1 or 2) of the
right one; "why" is one short line.`,
  build: `"answer" is the sentence, one word per entry, in the right order (two to
twelve words; the game shuffles them); "why" is one short line about the order.`,
  catch: `"rule" says in one short sentence which words to keep; each round is one
"word" and "keep" (true when it follows the rule). Keep at least one word.`,
  repeat: `"sentence" is said aloud and repeated; "tip" is one short line on saying it.`,
  dialogue: `"setting" says where it happens and who they talk to; each round is what
the other person says ("them") and the learner's reply ("you").`,
  speak: `"question" is answered out loud; "example" is a short good answer.`,
};

export function askSystem(kind: EnglishKind, child: boolean): string {
  return `You change one homework game for a tutor, exactly as they ask. Return
the whole game, changed.

- Change what the tutor asks for. Keep everything else as it is.
- Keep practising exactly what the game practises now (given below): the same
  words or the same grammar, in every round. A new theme changes the story
  around them, not the words being practised - unless the tutor asks for
  other words.
- The game stays the same kind. Keep the number of rounds unless the tutor
  asks for more or fewer (at most twelve).
- Every round with a right answer must be unambiguously right or wrong.
- Real, ordinary English. No invented words. No real people.
- ${child ? `The player is a child playing alone: no grammar words anywhere they can see,
  short fun titles, and everything suitable for a child.` : `The player is not a young child: plain, friendly and direct, suitable for
  their age.`}
- The learner's name, if it appears, is written Learner; keep it that way.
- If the tutor asks for something that is not about this game, or not suitable
  for a learner, leave the game as it is.

This game's rounds: ${KIND[kind]}`;
}

export type GameDraft = Omit<ExerciseEdit, "index">;

/**
 * The AI's version of one game, or why there is none. The draft has already
 * passed the hand-edit checks, so saving it unchanged will work.
 */
export async function askForGame(
  game: Exercise,
  instruction: string,
  student: Pick<Student, "name" | "profile">,
): Promise<{ draft: GameDraft } | { error: string }> {
  if (!editableKind(game.kind)) return { error: "This kind of task cannot be changed here." };
  const kind = game.kind;
  const name = student.name;
  const current = maskNameDeep(
    {
      title: game.title,
      ...(kind === "catch" && "rule" in game ? { rule: game.rule } : {}),
      ...(kind === "dialogue" && "setting" in game ? { setting: game.setting } : {}),
      rounds: game.rounds,
    },
    name,
  );
  const raw = (await complete({
    system: askSystem(kind, isChild(student.profile)),
    user: [
      `What the game practises: ${maskName(game.topic, name)}`,
      `The game now:\n${JSON.stringify(current, null, 2)}`,
      `What the tutor wants changed:\n${maskName(instruction, name)}`,
    ].join("\n\n"),
    schema: askSchema(kind),
    schemaName: "Game",
    maxTokens: 3000,
    effort: "low",
    timeoutMs: 45_000,
    ...WRITING,
    outputLanguage: "English",
  })) as GameDraft;
  // The name back as the game wrote it ("Robin", not "Robin Lee"), else the
  // first name: a child's game calls them by it.
  const draft = unmaskNameDeep(raw, spokenName(JSON.stringify(game), name));
  // The same checks a hand edit gets: a draft that fails them is not offered.
  const checked = applyExerciseEdit(game, { index: 0, ...draft }, new Date().toISOString());
  if ("error" in checked) return { error: `The AI's version did not work (${checked.error}) Try other words.` };
  return { draft };
}

/** The form of the name a game already uses, else the first part of it. */
export function spokenName(gameText: string, name: string): string {
  const used = nameForms(name).find((form) => new RegExp(`(?<![\\p{L}\\p{N}])${form.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\p{L}\\p{N}])`, "u").test(gameText));
  return used ?? name.trim().split(/\s+/)[0] ?? name;
}
