import Link from "next/link";
import { AttendanceRoster } from "@/components/AttendanceRoster";
import { notFound, redirect } from "next/navigation";
import { GroupSplit } from "@/components/GroupSplit";
import { LessonCycle } from "@/components/LessonCycle";
import { PlanCheckPanel } from "@/components/PlanCheckPanel";
import { PrivateNote } from "@/components/PrivateNote";
import { lessonDeliveryFor } from "@/lib/plans";
import { groupFor, lessonFor } from "@/lib/access";
import { homeworkDone } from "@/lib/homework";
import { groupLessonCycle } from "@/lib/lessonCycle";
import { debriefForChild } from "@/lib/groupLesson";
import { getLesson, getStudent } from "@/lib/store";
import { GROUP_PROMPT, type Lesson, type Student } from "@/lib/types";

export const dynamic = "force-dynamic";

export const metadata = { title: "Group lesson" };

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
    const nameOf = (child: Lesson) => students.find((s) => s.id === child.studentId)?.name ?? "Student";
    const count = (ok: (l: Lesson) => boolean) => made.filter(ok).length;
    const sent = count((l) => Boolean(l.homework?.sentAt));
    const finished = count((l) => homeworkDone(l.homework));
    const copied = count((l) => Boolean(l.parentMessage?.copiedAt));
    const group = lesson.studentGroupId ? (await groupFor(lesson.studentGroupId))?.group : null;
    return (
      <div className="stack-lg">
        <LessonCycle stages={groupLessonCycle(lesson, made, "assign")} />
        <header>
          <p className="t-small t-muted">
            Group lesson{lesson.endedAt ? ` · ${new Date(lesson.endedAt).toLocaleDateString("en-GB", { day: "numeric", month: "short" })}` : ""}
            {lesson.recordedMs ? ` · ${Math.max(1, Math.round(lesson.recordedMs / 60000))} minutes` : ""}
          </p>
          <h1 className="t-display">Group lesson results</h1>
          <p className="t-body t-muted mt-2">
            {lesson.title} · each child has their own lesson, homework and parent message. Open one to check it.
          </p>
        </header>

        <section className="grid gap-3 sm:grid-cols-3" aria-label="Where the group is">
          <ResultStat label="Homework sent" value={sent} of={made.length} />
          <ResultStat label="Homework finished" value={finished} of={made.length} />
          <ResultStat label="Parent messages copied" value={copied} of={made.length} note="Copying is not sending: you send it in WeChat." />
        </section>

        {made.some((l) => l.parentMessage) && (
          <section className="card card-pad flex flex-wrap items-center gap-3">
            <div className="min-w-0 mr-auto">
              <p className="t-subtitle">Parent messages</p>
              <p className="t-caption t-muted">
                One child at a time: check, edit and copy each message, then go on to the next.
              </p>
            </div>
            <Link
              href={`/lesson/${made.find((l) => l.parentMessage && !l.parentMessage.copiedAt)?.id ?? made.find((l) => l.parentMessage)!.id}/review?walk=1#parent`}
              className="btn btn-primary"
            >
              Review them one by one
            </Link>
          </section>
        )}

        <AttendanceRoster
          lessonId={lesson.id}
          roster={students.map((s) => ({ id: s.id, name: s.name }))}
          marks={lesson.attendance ?? {}}
          title="Attendance"
        />

        <ul className="v2-obs" aria-label="Each child">
          {made.map((child) => {
            const hw = child.homework;
            return (
              <li key={child.id} className="card card-pad space-y-3">
                <div className="flex items-start justify-between gap-3">
                  <p className="font-semibold">{nameOf(child)}</p>
                  <Link href={`/lesson/${child.id}/review`} className="btn btn-quiet btn-sm">
                    Open
                  </Link>
                </div>
                <dl className="v2-facts t-small">
                  <dt>Homework</dt>
                  <dd>
                    {homeworkDone(hw) ? (
                      <span className="v2-state v2-state-done">Finished</span>
                    ) : hw?.sentAt ? (
                      <span className="v2-state v2-state-info">Sent{hw.exercises?.length ? ` · ${hw.exercises.length} ${hw.exercises.length === 1 ? "game" : "games"}` : ""}</span>
                    ) : child.summary ? (
                      <span className="v2-state v2-state-warn">Not sent yet</span>
                    ) : (
                      <span className="v2-state v2-state-quiet">Being prepared</span>
                    )}
                  </dd>
                  <dt>Parent message</dt>
                  <dd>
                    {child.parentMessage?.copiedAt ? (
                      <span className="v2-state v2-state-done">Copied</span>
                    ) : child.parentMessage ? (
                      <span className="v2-state v2-state-warn">Draft to check</span>
                    ) : (
                      <span className="v2-state v2-state-quiet">None yet</span>
                    )}
                  </dd>
                </dl>
              </li>
            );
          })}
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

        {group && (
          <section className="card card-pad flex flex-wrap items-center gap-3">
            <div className="min-w-0 mr-auto">
              <p className="t-subtitle">Next lesson for {group.name}</p>
              <p className="t-caption t-muted">Starts from the group&apos;s plan, the library or your own materials.</p>
            </div>
            <Link href={`/groups/${group.id}`} className="btn btn-quiet btn-sm">
              The group
            </Link>
            <Link href={`/lesson/new?group=${group.id}`} className="btn btn-primary btn-sm">
              New lesson
            </Link>
          </section>
        )}
        {keptHere}
      </div>
    );
  }

  return (
    <div className="stack-lg">
      <LessonCycle stages={groupLessonCycle(lesson, [], "debrief")} />
      <GroupSplit
        lessonId={lesson.id}
        title={lesson.title}
        students={students.map((s) => ({ id: s.id, name: s.name }))}
        transcript={lesson.transcript}
        hasTranscript={lesson.capture === "both"}
        notes={Object.fromEntries(
          students.map((s) => [
            s.id,
            debriefForChild(lesson, s.id)
              .map((a) => a.text.trim())
              .filter(Boolean)
              .join("\n"),
          ]),
        )}
      />
      {keptHere}
    </div>
  );
}

/** A count out of the children in the lesson: a share of them, never a score. */
function ResultStat({ label, value, of, note }: { label: string; value: number; of: number; note?: string }) {
  return (
    <div className="card card-pad space-y-1">
      <p className="t-caption t-muted">{label}</p>
      <p className="text-2xl font-semibold tabular-nums">
        {value} <span className="t-body t-muted font-normal">of {of}</span>
      </p>
      {note && <p className="t-caption t-muted">{note}</p>}
    </div>
  );
}
