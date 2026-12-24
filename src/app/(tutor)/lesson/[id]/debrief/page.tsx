import { notFound, redirect } from "next/navigation";
import { ChangeStudent } from "@/components/ChangeStudent";
import { HelpLink } from "@/components/HelpLink";
import { DebriefModes } from "@/components/DebriefModes";
import { DebriefRecorder } from "@/components/DebriefRecorder";
import { LessonCycle } from "@/components/LessonCycle";
import { lessonFor } from "@/lib/access";
import { hasDebrief } from "@/lib/debrief";
import { groupLessonCycle, lessonCycle } from "@/lib/lessonCycle";
import { moveOptions } from "@/lib/moveLesson";
import { getStudent } from "@/lib/store";
import { QUICK_PROMPT, groupPrompts, legacyGroupPrompts, usesLegacyGroupPrompts, type Student } from "@/lib/types";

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
  // Quick or Guided is for one child's lesson; a group's and an intro's questions stay as they are.
  const single = !isGroup && lesson.kind !== "intro";
  const students = isGroup
    ? (await Promise.all((lesson.groupStudentIds ?? []).map((id) => getStudent(id)))).filter(
        (s): s is Student => Boolean(s),
      )
    : [];

  return (
    <div className="stack-lg">
      {lesson.kind !== "intro" && (
        <LessonCycle stages={isGroup ? groupLessonCycle(lesson, [], "debrief") : lessonCycle(lesson, "debrief")} />
      )}
      <header>
        {lesson.kind !== "intro" && (
          <p className="t-small t-muted">
            {isGroup ? "Group lesson" : student.name}
            {lesson.recordedMs ? ` · ${Math.max(1, Math.round(lesson.recordedMs / 60000))} minutes` : ""}
          </p>
        )}
        <div className="flex items-start justify-between gap-3">
          <h1 className="t-display">
            {lesson.kind === "intro" ? "About this child" : reopened ? "Correct the debrief" : "Debrief"}
          </h1>
          {lesson.kind !== "intro" && <HelpLink topicId="T3" />}
        </div>
        <p className="t-body t-muted mt-2">
          {reopened
            ? `${lesson.title} · your saved answers. Change what is wrong and save.`
            : lesson.kind === "intro"
            ? "Five short questions. Everything else is built from this."
            : isGroup
              ? usesLegacyGroupPrompts(lesson)
                ? `${lesson.title} · three short questions on each child and one on the group, then you're done.`
                : `${lesson.title} · the group first, then a few words on each child - say or type it.`
              : `${lesson.title} · say or type how it went, or answer five short questions.`}
        </p>
      </header>

      {single ? (
        <DebriefModes
          lesson={lesson}
          // A saved or begun debrief opens the way it was given; a new one opens Quick.
          initial={
            lesson.debrief.some((a) => a.promptId === QUICK_PROMPT.id) ||
            lesson.debriefTranscript.some((seg) => seg.tag === QUICK_PROMPT.id) ||
            (!reopened && lesson.debriefTranscript.length === 0)
              ? "quick"
              : "guided"
          }
          switchable={!reopened && lesson.debriefTranscript.length === 0}
        />
      ) : (
        <>
          {isGroup && (
            <p className="t-caption t-muted">
              What you say about the group stays with the group lesson. What you say about a child goes into that
              child&apos;s summary, homework and parent message only.
            </p>
          )}
          <DebriefRecorder
            lesson={lesson}
            prompts={
              isGroup
                ? // Begun or saved with three questions per child: it reopens as it was given.
                  usesLegacyGroupPrompts(lesson)
                  ? legacyGroupPrompts(students)
                  : groupPrompts(students)
                : undefined
            }
          />
        </>
      )}

      {/* UI/UX V2: a secondary action at the foot, with the same confirmation. */}
      {!isGroup && (
        <div className="flex justify-end">
          <ChangeStudent {...await moveOptions(lesson, student)} quiet />
        </div>
      )}
    </div>
  );
}
