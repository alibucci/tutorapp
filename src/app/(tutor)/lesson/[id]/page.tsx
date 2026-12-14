import { notFound, redirect } from "next/navigation";
import { FaceIcon } from "@/components/ui";
import { faceOf } from "@/lib/avatarLook";
import { studentPhotosOpenTo } from "@/lib/tutorList";
import { LessonMaterials, LessonRecorder } from "@/components/LessonRecorder";
import { LessonCycle } from "@/components/LessonCycle";
import { AttendanceRoster } from "@/components/AttendanceRoster";
import { LessonOutline } from "@/components/LessonOutline";
import { LiveNote } from "@/components/LiveNote";
import { LiveSessionPanel } from "@/components/LiveSessionPanel";
import { lessonFor } from "@/lib/access";
import { checksOf } from "@/lib/deckLive";
import { groupLessonCycle, lessonCycle } from "@/lib/lessonCycle";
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

  // The plan's own outline, in teaching order, for the tutor while teaching.
  const outline = (card?.blueprint?.activities ?? []).map((a) => ({
    id: a.id,
    title: a.title,
    minutes: a.minutes,
    instructions: a.instructions,
    ...(a.optional && { optional: true }),
  }));

  // The slides are the main thing while a plan's lesson runs (prototype 07).
  const slides = lesson.planCard && !lesson.endedAt && card?.materials?.slides.length ? lesson.planCard : null;

  return (
    <div className="stack-lg">
      <LessonCycle
        stages={lesson.kind === "group" ? groupLessonCycle(lesson, [], "teach") : lessonCycle(lesson, "teach")}
      />
      <header className="v2-lesson-head">
        <FaceIcon
          face={lesson.kind === "group" ? { name: who ?? "" } : faceOf("student", student, await studentPhotosOpenTo(student.tutorId))}
          className="v2-who-avatar v2-lesson-avatar"
        />
        <div className="min-w-0">
          <h1 className="t-display">{who ?? "Unknown student"}</h1>
          <p className="t-body t-muted mt-1">
            {lesson.title} &middot; {lesson.kind === "group" || lesson.mode === "classroom" ? "in the room" : "online"}
          </p>
        </div>
      </header>

      <div className={`v2-live${slides ? " v2-live-split" : ""}`}>
        {slides && <LessonMaterials planId={slides.planId} cardId={slides.cardId} />}
        <div className="v2-live-side">
          <LessonRecorder lesson={lesson} autoStart={autoStart} />
          {!lesson.endedAt && outline.length > 0 && <LessonOutline lessonId={lesson.id} steps={outline} />}
          {!lesson.endedAt && liveChecks.length > 0 && (
            <LiveSessionPanel lessonId={lesson.id} checks={liveChecks} people={livePeople} />
          )}
          {!lesson.endedAt && lesson.kind === "group" && livePeople.length > 0 && (
            <AttendanceRoster
              lessonId={lesson.id}
              roster={livePeople.map((p) => ({ id: p.studentId, name: p.name }))}
              marks={lesson.attendance ?? {}}
            />
          )}
          {!lesson.endedAt && <LiveNote lessonId={lesson.id} note={lesson.privateNote} />}
        </div>
      </div>
    </div>
  );
}
