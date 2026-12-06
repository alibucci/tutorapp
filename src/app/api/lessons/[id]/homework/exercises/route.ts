import { NextResponse } from "next/server";
import { lessonFor } from "@/lib/access";
import { StoryNotBuilt, buildStoryHomework, cardById } from "@/lib/christianity";
import { buildGamesOnce } from "@/lib/autoHomework";
import { ExerciseEditIn, applyExerciseEdit, editBlocked } from "@/lib/exerciseEdit";
import { LIMIT, readJson } from "@/lib/http";
import { homeworkDone } from "@/lib/homework";
import { getLesson, getStudent, updateLesson } from "@/lib/store";
import { buildReviewGames } from "@/lib/review";
import type { Lesson, Student } from "@/lib/types";
import { withUsage } from "@/lib/usage";

type Params = { params: Promise<{ id: string }> };

/**
 * Build this lesson's practice games again ("Build different ones").
 *
 * The first build happens by itself (see autoHomework). A tutor who taps
 * twice, or returns while it is still thinking, joins the one running.
 */
export async function POST(_request: Request, { params }: Params) {
  const { id } = await params;
  const found = await lessonFor(id);
  if (!found) {
    return NextResponse.json({ error: "No such lesson." }, { status: 404 });
  }
  // Extra homework is built from the tutor's request, not a summary.
  if (!found.lesson.summary && found.lesson.kind !== "practice") {
    return NextResponse.json(
      { error: "The games are built from the summary - write that first." },
      { status: 400 },
    );
  }
  if (homeworkDone(found.lesson.homework)) {
    return NextResponse.json(
      { error: "The homework has already been answered." },
      { status: 409 },
    );
  }
  // Sent games are rebuilt only until the child starts: what they are in the
  // middle of stays as it is.
  if (found.lesson.homework?.results?.length || found.lesson.homework?.answers) {
    return NextResponse.json(
      { error: "The child has started this homework, so its games stay as they are." },
      { status: 409 },
    );
  }

  // Games already there: the tutor is paying for a second set. None yet: the
  // first build failed by itself and this is it again.
  const usage = {
    purpose: found.lesson.homework?.exercises?.length
      ? "regeneration"
      : found.lesson.kind === "practice"
        ? "extra_homework"
        : "lesson_homework",
    lessonId: id,
    studentId: found.student.id,
    tutorId: found.student.tutorId,
  } as const;

  // A programme homework is rebuilt from the same story card: text, checks
  // and all. The story stays the one the system picked.
  if (found.lesson.module) return withUsage(usage, () => rebuildStory(id, found.lesson, found.student));

  // A Smart Review is rebuilt from the learner's memory, at its own length,
  // without using up their "practise these next time" list.
  if (found.lesson.review) {
    const review = found.lesson.review;
    const fresh = (await getStudent(found.student.id)) ?? found.student;
    const ok = await withUsage(usage, () => buildReviewGames(id, fresh, review.minutes));
    if (!ok) return NextResponse.json({ error: "Could not build it again. Try once more." }, { status: 502 });
    return NextResponse.json((await getLesson(id))?.homework);
  }

  const result = await withUsage(usage, () => buildGamesOnce(id, found.lesson, found.student));
  if (!result.ok) {
    return NextResponse.json({ error: result.error }, { status: result.status });
  }
  return NextResponse.json(result.value);
}

async function rebuildStory(id: string, lesson: Lesson, student: Student): Promise<Response> {
  const card = cardById(lesson.module?.storyId);
  if (!card) return NextResponse.json({ error: "That story is no longer in the programme." }, { status: 410 });
  if (lesson.homework?.sentAt) {
    return NextResponse.json({ error: "It has been sent. Take it back first to write it again." }, { status: 409 });
  }
  try {
    const built = await buildStoryHomework(student, card, cardById(lesson.module?.reviewOf));
    const updated = await updateLesson(id, (current) => {
      if (current.homework?.sentAt || current.studentId !== student.id) return null;
      return {
        homework: { ...current.homework, ...built.homework },
        parentMessage: current.parentMessage?.editedAt ? current.parentMessage : built.parentMessage,
      };
    });
    return NextResponse.json(updated?.homework);
  } catch (e) {
    console.error("[christianity] rebuild", e);
    const message = e instanceof StoryNotBuilt ? e.message : "Could not build it. Try again.";
    return NextResponse.json({ error: message }, { status: 502 });
  }
}

/**
 * Change one game's words and answers by hand (F11-T04): before the child
 * starts it, sent or not. Decided again under the lesson's lock, so a child
 * who starts in the meantime keeps the game they started.
 */
export async function PUT(request: Request, { params }: Params) {
  const { id } = await params;
  const found = await lessonFor(id);
  if (!found) {
    return NextResponse.json({ error: "No such lesson." }, { status: 404 });
  }
  const body = await readJson(request, LIMIT.medium);
  if (body instanceof Response) return body;
  const parsed = ExerciseEditIn.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "That change is not complete." }, { status: 400 });
  }
  const edit = parsed.data;

  let problem: { error: string; status: number } | null = null;
  const updated = await updateLesson(id, (current) => {
    const blocked = editBlocked(current);
    if (blocked) {
      problem = { error: blocked, status: 409 };
      return null;
    }
    const exercises = current.homework!.exercises!;
    const game = exercises[edit.index];
    if (!game) {
      problem = { error: "That game is no longer there.", status: 409 };
      return null;
    }
    const result = applyExerciseEdit(game, edit, new Date().toISOString());
    if ("error" in result) {
      problem = { error: result.error, status: 400 };
      return null;
    }
    const next = exercises.map((e, i) => (i === edit.index ? result.exercise : e));
    return { homework: { ...current.homework!, exercises: next } };
  });
  if (problem) {
    const { error, status } = problem;
    return NextResponse.json({ error }, { status });
  }
  return NextResponse.json(updated?.homework);
}
