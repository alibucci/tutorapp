import { NextResponse } from "next/server";
import { homeworkFor } from "@/lib/access";
import { LIMIT, readJson } from "@/lib/http";
import { recordStoryResult } from "@/lib/christianity";
import { noticeHomeworkDone } from "@/lib/notices";
import { onHomeworkDone } from "@/lib/programmes";
import { applyMemoryWrite } from "@/lib/memoryPolicy";
import { correctFor } from "@/lib/redo";
import { updateLesson, updateStudent } from "@/lib/store";
import { answered, saidRight } from "@/lib/speaking";
import {
  ALL_EXERCISE_KINDS,
  type Exercise,
  type Pronounced,
  type RoundAnswer,
  type RoundReply,
} from "@/lib/types";
import { VOICE_PASS, voiceSummary } from "@/lib/voice";

type Params = { params: Promise<{ id: string }> };

const KINDS = ALL_EXERCISE_KINDS;

/** What a learner said or typed, kept to a sensible length. */
function spoken(reply: RoundReply): string | null {
  return typeof reply === "string" ? reply.trim().slice(0, 400) : null;
}

/**
 * Mark one round.
 *
 * The browser sends what the child answered and nothing else. The verdict is
 * worked out here, against the exercise the tutor approved, so a score is a
 * fact about the child rather than a number the page was trusted to report.
 */
function mark(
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

/**
 * One finished game. A replay replaces the earlier score rather than adding
 * to it, so the record is always the latest attempt.
 */
export async function POST(request: Request, { params }: Params) {
  const { id } = await params;
  const parsed = await readJson<{
    key?: string;
    kind?: string;
    replies?: unknown;
  }>(request, LIMIT.medium);
  if (parsed instanceof Response) return parsed;

  const found = await homeworkFor(id, parsed.key ?? null);
  // Only the child plays: a parent's link used to be able to replay a
  // finished game and overwrite its latest score.
  if (!found || found.viewer !== "child" || !found.lesson.homework) {
    return NextResponse.json({ error: "No such homework." }, { status: 404 });
  }

  const kind = KINDS.find((k) => k === parsed.kind);
  const exercise = found.lesson.homework.exercises?.find((e) => e.kind === kind);
  if (!kind || !exercise) {
    return NextResponse.json({ error: "No such game." }, { status: 400 });
  }
  if (!Array.isArray(parsed.replies)) {
    return NextResponse.json({ error: "No answers in request." }, { status: 400 });
  }

  // Never more rounds than the game has, whatever arrives.
  const replies = (parsed.replies as RoundReply[]).slice(0, exercise.rounds.length);
  const rounds = replies
    .map((reply, i) => mark(exercise, i, reply, found.lesson.homework?.voice))
    .filter((r): r is RoundAnswer => r !== null);
  // "What would you do?" is not a score: kept with a total of 0, so no sum
  // anywhere (notices, home rows, progress) counts it for or against the child.
  const unscored = kind === "kindness";
  // Only what was marked counts: a round with no answer, or with nothing
  // heard, is neither right nor wrong.
  const marked = rounds.filter((r) => !r.skipped);
  const right = unscored ? 0 : marked.filter((r) => r.right).length;
  const total = unscored ? 0 : marked.length;

  const before = found.lesson;
  let firstPlay = false;
  const after = await updateLesson(id, (current) => {
    const homework = current.homework;
    if (!homework?.sentAt) return null;
    const previous = (homework.results ?? []).find((r) => r.kind === kind);
    firstPlay = !previous;
    const rest = (homework.results ?? []).filter((r) => r.kind !== kind);
    return {
      homework: {
        ...homework,
        results: [
          ...rest,
          {
            kind,
            topic: exercise.topic,
            right,
            total,
            finishedAt: new Date().toISOString(),
            rounds,
            attempts: (previous?.attempts ?? 0) + 1,
            // Set once, on the first play, and carried through every replay.
            firstRight: previous?.firstRight ?? previous?.right ?? right,
            firstTotal: previous ? (previous.firstTotal ?? previous.total) : total,
          },
        ],
      },
    };
  });
  noticeHomeworkDone(before, after);
  // The learner's memory: the first play only - a replay from memory says
  // nothing new - and only rounds that were marked, so a skip is no mistake.
  // Recorded by itself (memoryPolicy.ts): a marked result, attributed to the
  // learner whose homework it is. The same result twice is recorded once.
  if (after && firstPlay && !unscored && total > 0) {
    await updateStudent(after.studentId, (student) =>
      applyMemoryWrite(
        student,
        {
          kind: "practice_result",
          lesson: after,
          skillIds: exercise.skillIds,
          topic: exercise.topic,
          practice: {
            at: new Date().toISOString(),
            lessonId: after.id,
            source: after.review ? "review" : "homework",
            right,
            total,
            kind,
            skipped: rounds.length - marked.length,
            mistakes: marked
              .filter((r) => !r.right)
              .map((r) => ({ asked: r.asked, answered: r.answered, ...(correctFor(exercise, r) && { correct: correctFor(exercise, r) }) })),
          },
        },
        { kind: "system", what: "homework" },
      ).patch,
    ).catch((e) => console.error("[memory] homework", e));
  }
  // A programme homework moves the learner's place, on the first play only.
  if (after && firstPlay) {
    await recordStoryResult(after, kind, right, total).catch((e) =>
      console.error("[christianity] progress", e),
    );
  }
  // A programme item finished: the next one is built and sent by itself.
  onHomeworkDone(before, after);

  return NextResponse.json({ right, total });
}
