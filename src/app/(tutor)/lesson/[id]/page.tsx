import { notFound, redirect } from "next/navigation";
import { LessonMaterials, LessonRecorder } from "@/components/LessonRecorder";
import { LiveSessionPanel } from "@/components/LiveSessionPanel";
import { lessonFor } from "@/lib/access";
import { checksOf } from "@/lib/deckLive";
import { getPlan, getStudent } from "@/lib/store";
import { LIVE_KINDS, type Student } from "@/lib/types";

export const dynamic = "force-dynamic";

export default async function LessonPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ start?: string }>;
}) {
  const { id } = await params;
  // Pressed "Start lesson" on a plan card: the recording starts by itself.
  const autoStart = (await searchParams).start === "1";
  const found = await lessonFor(id);
  if (!found) notFound();
  const { lesson, student } = found;
  // A note about a child is five spoken answers, not a recorded lesson. An old
  // link here used to open the lesson recorder on it, with the browser's
  // recogniser and whatever language the note was made in.
  if (lesson.kind === "intro") redirect(`/lesson/${id}/debrief`);
  if (lesson.kind === "practice") redirect(`/lesson/${id}/review`);
  const who =
    lesson.kind === "group"
      ? (await Promise.all((lesson.groupStudentIds ?? []).map((sid) => getStudent(sid))))
          .map((s) => s?.name)
          .filter(Boolean)
          .join(", ")
      : student?.name;

  // A live session can only show this lesson's own plan checks (F05-T03).
  const plan = lesson.planCard ? await getPlan(lesson.planCard.planId) : null;
  const card = plan?.cards.find((c) => c.id === lesson.planCard?.cardId);
  const liveChecks = card
    ? [...checksOf(card.materials?.slides ?? []).values()]
        .filter((c) => (LIVE_KINDS as readonly string[]).includes(c.exercise.kind))
        .map((c) => ({ id: c.id, title: c.exercise.title }))
    : [];
  const participants =
    lesson.kind === "group"
      ? await Promise.all((lesson.groupStudentIds ?? []).map((sid) => getStudent(sid)))
      : [student];
  const livePeople = participants
    .filter((s): s is Student => Boolean(s))
    .map((s) => ({ name: s.name, studentId: s.id, linkKey: s.studentKey }));

  return (
    <div className="stack-lg">
      <header>
        <h1 className="t-display">{lesson.title}</h1>
        <p className="t-body t-muted mt-2">
          {who ?? "unknown student"} &middot;{" "}
          {lesson.mode === "classroom" ? "physical classroom" : "online lesson"}
        </p>
      </header>

      {!lesson.endedAt && liveChecks.length > 0 && (
        <LiveSessionPanel lessonId={lesson.id} checks={liveChecks} people={livePeople} />
      )}

      {lesson.planCard && !lesson.endedAt && (
        <LessonMaterials planId={lesson.planCard.planId} cardId={lesson.planCard.cardId} />
      )}

      <LessonRecorder lesson={lesson} autoStart={autoStart} />
    </div>
  );
}
