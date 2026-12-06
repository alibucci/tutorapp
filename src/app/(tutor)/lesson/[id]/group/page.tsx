import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { GroupSplit } from "@/components/GroupSplit";
import { PlanCheckPanel } from "@/components/PlanCheckPanel";
import { PrivateNote } from "@/components/PrivateNote";
import { lessonDeliveryFor } from "@/lib/plans";
import { ChevronRight } from "@/components/ui";
import { lessonFor } from "@/lib/access";
import { getLesson, getStudent } from "@/lib/store";
import { GROUP_PROMPT, type Lesson, type Student } from "@/lib/types";

export const dynamic = "force-dynamic";

export const metadata = { title: "Who said what" };

export default async function GroupPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const found = await lessonFor(id);
  if (!found) notFound();
  const { lesson } = found;
  if (lesson.kind !== "group") redirect(`/lesson/${id}/review`);
  // Not at this step yet: back to where the lesson actually is.
  if (!lesson.endedAt) redirect(`/lesson/${id}`);
  if (lesson.debrief.length === 0) redirect(`/lesson/${id}/debrief`);

  // What the tutor said about the group as a whole, and their private note:
  // both stay on this lesson and reach no child's own (F10-T03).
  const aboutGroup = lesson.debrief.find((a) => a.promptId === GROUP_PROMPT.id)?.text.trim();
  const keptHere = (
    <>
      {aboutGroup && (
        <section className="card card-pad space-y-1">
          <h2 className="t-subtitle">About the whole group</h2>
          <p className="t-caption t-muted">
            From your debrief. It stays with the group lesson: no child&apos;s
            summary, homework or parent message uses it.
          </p>
          <p className="t-small whitespace-pre-wrap">{aboutGroup}</p>
        </section>
      )}
      <PrivateNote lessonId={lesson.id} note={lesson.privateNote} />
    </>
  );

  const students = (
    await Promise.all((lesson.groupStudentIds ?? []).map((sid) => getStudent(sid)))
  ).filter((s): s is Student => Boolean(s));

  if (lesson.groupLessonIds) {
    const made = (
      await Promise.all(lesson.groupLessonIds.map((lid) => getLesson(lid)))
    ).filter((l): l is Lesson => Boolean(l));
    return (
      <div className="stack-lg">
        <header>
          <h1 className="t-display">{lesson.title}</h1>
          <p className="t-body t-muted mt-2">
            Group lesson. Each child has their own summary, games and parent
            message - check and send them one at a time.
          </p>
        </header>
        <ul className="card rows">
          {made.map((child) => (
            <li key={child.id}>
              <Link href={`/lesson/${child.id}/review`} className="row row-link py-3.5">
                <span className="min-w-0 flex-1 truncate font-semibold">
                  {students.find((s) => s.id === child.studentId)?.name ?? "Student"}
                </span>
                <span className="t-small t-muted">
                  {child.homework?.sentAt ? "Homework sent" : "To review"}
                </span>
                <span className="t-muted">
                  <ChevronRight />
                </span>
              </Link>
            </li>
          ))}
        </ul>
        {/* Still being written while any child's summary is: then shown, or left out if it failed. */}
        {lesson.planCard && (lesson.planCheck || made.some((l) => !l.summary)) && (
          <PlanCheckPanel
            lessonId={lesson.id}
            check={lesson.planCheck}
            planHref={`/plans/${lesson.planCard.planId}`}
            delivery={await lessonDeliveryFor(lesson)}
            deckHref={`/api/plans/${lesson.planCard.planId}/cards/${lesson.planCard.cardId}/deck`}
          />
        )}
        {keptHere}
      </div>
    );
  }

  return (
    <div className="stack-lg">
      <GroupSplit
        lessonId={lesson.id}
        title={lesson.title}
        students={students.map((s) => ({ id: s.id, name: s.name }))}
        transcript={lesson.transcript}
        hasTranscript={lesson.capture === "both"}
      />
      {keptHere}
    </div>
  );
}
