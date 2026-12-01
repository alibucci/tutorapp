import { answered, saidRight } from "./speaking";
import type { Exercise, Pronounced, RoundAnswer, RoundReply } from "./types";
import { VOICE_PASS, voiceSummary } from "./voice";

/** What a learner said or typed, kept to a sensible length. */
function spoken(reply: RoundReply): string | null {
  return typeof reply === "string" ? reply.trim().slice(0, 400) : null;
}

/**
 * Mark one round.
 *
 * Shared by every place an exercise is played (F05 LI-01): homework, a live
 * lesson, Smart Review. One definition of right, so a live answer and a
 * homework answer mean the same thing.
 *
 * The browser sends what the child answered and nothing else. The verdict is
 * worked out here, against the exercise the tutor approved, so a score is a
 * fact about the child rather than a number the page was trusted to report.
 */
export function markRound(
  exercise: Exercise,
  index: number,
  reply: RoundReply,
  voice?: Record<string, Pronounced>,
): RoundAnswer | null {
  if (exercise.kind === "choose") {
    const round = exercise.rounds[index];
    if (!round || typeof reply !== "number") return null;
    const picked = round.options[reply];
    return {
      asked: round.sentence,
      answered: picked ?? "(nothing)",
      right: reply === round.answer,
    };
  }
  if (exercise.kind === "build") {
    const round = exercise.rounds[index];
    if (!round || !Array.isArray(reply)) return null;
    const given = reply.map(String).join(" ");
    return {
      asked: round.answer.join(" "),
      answered: given,
      right: given === round.answer.join(" "),
    };
  }
  if (exercise.kind === "words") {
    const round = exercise.rounds[index];
    if (!round || typeof reply !== "number") return null;
    return {
      asked: round.meaning,
      answered: round.options[reply] ?? "(nothing)",
      right: reply === round.answer,
    };
  }
  if (exercise.kind === "repeat" || exercise.kind === "dialogue") {
    const target =
      exercise.kind === "repeat" ? exercise.rounds[index]?.sentence : exercise.rounds[index]?.you;
    if (!target) return null;
    // Scored by ear, on the server, when the learner asked for that: the
    // score is the answer.
    const scored = voice?.[`${exercise.kind}.${index}`];
    if (scored) {
      return { asked: target, answered: voiceSummary(scored), right: scored.overall >= VOICE_PASS };
    }
    const said = spoken(reply);
    if (said === null) return null;
    // Nothing heard is not a wrong answer: a skip, or the mic or the
    // recogniser failing. Kept for the tutor, never counted.
    if (!said) return { asked: target, answered: "(nothing heard)", right: false, skipped: true };
    return { asked: target, answered: said, right: saidRight(target, said) };
  }
  if (exercise.kind === "questions" || exercise.kind === "recall") {
    const round = exercise.rounds[index];
    if (!round || typeof reply !== "number") return null;
    return {
      asked: round.question,
      answered: round.options[reply] ?? "(nothing)",
      right: reply === round.answer,
    };
  }
  if (exercise.kind === "order") {
    const round = exercise.rounds[index];
    if (!round || !Array.isArray(reply)) return null;
    const given = reply.map(String);
    return {
      asked: round.events.join(" → "),
      answered: given.join(" → "),
      right: given.join("\n") === round.events.join("\n"),
    };
  }
  if (exercise.kind === "kindness") {
    // Every option is a kind one, so every answer is right. Which one, and
    // whether it was the kindest, is kept for the tutor - not as a score.
    const round = exercise.rounds[index];
    if (!round || typeof reply !== "number") return null;
    return {
      asked: round.situation,
      answered: round.options[reply] ?? "(nothing)",
      right: true,
      kindest: reply === round.best,
    };
  }
  if (exercise.kind === "speak") {
    const round = exercise.rounds[index];
    const said = spoken(reply);
    if (!round || said === null) return null;
    if (!said) return { asked: round.question, answered: "(nothing heard)", right: false, skipped: true };
    // No one right answer: a real attempt in English is what counts.
    return { asked: round.question, answered: said, right: answered(said) };
  }
  if (exercise.kind !== "catch") return null;
  const round = exercise.rounds[index];
  if (!round || typeof reply !== "boolean") return null;
  return {
    asked: round.word,
    answered: reply ? "kept it" : "sent it away",
    right: reply === round.keep,
  };
}
