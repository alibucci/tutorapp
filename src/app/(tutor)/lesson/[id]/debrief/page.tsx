import { notFound, redirect } from "next/navigation";
import { ChangeStudent } from "@/components/ChangeStudent";
import { DebriefRecorder } from "@/components/DebriefRecorder";
import { LessonCycle } from "@/components/LessonCycle";
import { lessonFor } from "@/lib/access";
import { hasDebrief } from "@/lib/debrief";
import { lessonCycle } from "@/lib/lessonCycle";
import { moveOptions } from "@/lib/moveLesson";
import { getStudent } from "@/lib/store";
import { groupPrompts, type Student } from "@/lib/types";

export const dynamic = "force-dynamic";

export default async function DebriefPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const found = await lessonFor(id);
  if (!found) notFound();
  const { lesson, student } = found;
  if (lesson.kind === "practice") redirect(`/lesson/${id}/review`);
  const isGroup = lesson.kind === "group";
  // Split already: each child's lesson has its answers, and a change here
  // would reach none of them.
  if (isGroup && lesson.groupLessonIds) redirect(`/lesson/${id}/group`);
  const reopened = hasDebrief(lesson);
  const students = isGroup
    ? (await Promise.all((lesson.groupStudentIds ?? []).map((id) => getStudent(id)))).filter(
        (s): s is Student => Boolean(s),
      )
    : [];

  return (
    <div className="stack-lg">
      {lesson.kind !== "intro" && !isGroup && <LessonCycle stages={lessonCycle(lesson, "debrief")} />}
      <header>
        {lesson.kind !== "intro" && (
          <p className="t-small t-muted">
            {isGroup ? "Group lesson" : student.name}
            {lesson.recordedMs ? ` · ${Math.max(1, Math.round(lesson.recordedMs / 60000))} minutes` : ""}
          </p>
        )}
        <h1 className="t-display">
          {lesson.kind === "intro" ? "About this child" : reopened ? "Correct the debrief" : "Debrief"}
        </h1>
        <p className="t-body t-muted mt-2">
          {reopened
            ? `${lesson.title} · your saved answers. Change what is wrong and save.`
            : lesson.kind === "intro"
            ? "Five short questions. Everything else is built from this."
            : isGroup
              ? `${lesson.title} · three short questions on each child and one on the group, then you're done.`
              : `${lesson.title} · five short prompts, then you're done.`}
        </p>
      </header>

      <DebriefRecorder lesson={lesson} prompts={isGroup ? groupPrompts(students) : undefined} />

      {/* UI/UX V2: a secondary action at the foot, with the same confirmation. */}
      {!isGroup && (
        <div className="flex justify-end">
          <ChangeStudent {...await moveOptions(lesson, student)} quiet />
        </div>
      )}
    </div>
  );
}
