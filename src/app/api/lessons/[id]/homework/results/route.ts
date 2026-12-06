import { NextResponse } from "next/server";
import { homeworkFor, homeworkUnavailable } from "@/lib/access";
import { LIMIT, readJson } from "@/lib/http";
import { recordStoryResult } from "@/lib/christianity";
import { noticeHomeworkDone } from "@/lib/notices";
import { onHomeworkDone } from "@/lib/programmes";
import { applyMemoryWrite } from "@/lib/memoryPolicy";
import { correctFor } from "@/lib/redo";
import { updateLesson, updateStudent } from "@/lib/store";
import { resultForGame } from "@/lib/homework";
import { ALL_EXERCISE_KINDS, type RoundAnswer, type RoundReply } from "@/lib/types";
import { markRound } from "@/lib/marking";

type Params = { params: Promise<{ id: string }> };

const KINDS = ALL_EXERCISE_KINDS;

/**
 * One finished game. A replay replaces the earlier score rather than adding
 * to it, so the record is always the latest attempt.
 *
 * The game is named by its place in the homework (`index`), because two games
 * can share a kind. A request with a kind only - a page loaded before this
 * change - means the first game of that kind, as it always did.
 *
 * Saved or not is never left to guess (F15-T02): a homework taken back while
 * the child played answers 410 and says so, and nothing claims it was saved.
 */
const TAKEN_BACK = "Your tutor has taken this homework back for now, so this game was not saved.";
const CHANGED = "This homework changed while you played, so this game was not saved. Open it again.";
export async function POST(request: Request, { params }: Params) {
  const { id } = await params;
  const parsed = await readJson<{
    key?: string;
    kind?: string;
    index?: unknown;
    replies?: unknown;
  }>(request, LIMIT.medium);
  if (parsed instanceof Response) return parsed;

  const found = await homeworkFor(id, parsed.key ?? null);
  // Only the child plays: a parent's link used to be able to replay a
  // finished game and overwrite its latest score.
  if (!found || found.viewer !== "child" || !found.lesson.homework) {
    // The child's own homework, but taken back or set aside meanwhile: say so,
    // so the game does not keep trying. Anyone else learns nothing.
    if (!found && (await homeworkUnavailable(id, parsed.key ?? null))) {
      return NextResponse.json({ error: TAKEN_BACK }, { status: 410 });
    }
    return NextResponse.json({ error: "No such homework." }, { status: 404 });
  }

  const kind = KINDS.find((k) => k === parsed.kind);
  const games = found.lesson.homework.exercises ?? [];
  const index =
    typeof parsed.index === "number" && Number.isInteger(parsed.index)
      ? parsed.index
      : games.findIndex((e) => e.kind === kind);
  const exercise = games[index];
  if (!kind || !exercise || exercise.kind !== kind) {
    return NextResponse.json({ error: "No such game." }, { status: 400 });
  }
  if (!Array.isArray(parsed.replies)) {
    return NextResponse.json({ error: "No answers in request." }, { status: 400 });
  }

  // Never more rounds than the game has, whatever arrives.
  const replies = (parsed.replies as RoundReply[]).slice(0, exercise.rounds.length);
  const rounds = replies
    .map((reply, i) => markRound(exercise, i, reply, found.lesson.homework?.voice))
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
  let refused: string | null = null;
  const after = await updateLesson(id, (current) => {
    const homework = current.homework;
    // Taken back between opening the game and finishing it.
    if (!homework?.sentAt) {
      refused = TAKEN_BACK;
      return null;
    }
    // The games changed under the child (only possible before any result):
    // this answer belongs to a game that is no longer there.
    if (homework.exercises?.[index]?.kind !== kind) {
      refused = CHANGED;
      return null;
    }
    const previous = resultForGame(homework, index);
    firstPlay = !previous;
    const rest = (homework.results ?? []).filter((r) => r !== previous);
    return {
      homework: {
        ...homework,
        results: [
          ...rest,
          {
            kind,
            index,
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
  if (refused || !after) {
    return NextResponse.json({ error: refused ?? TAKEN_BACK }, { status: 410 });
  }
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
