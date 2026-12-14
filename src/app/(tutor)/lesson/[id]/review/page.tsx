import { ReviewActions } from "@/components/ReviewActions";
import { reviewOutdated } from "@/lib/review";
import { reviewWhyNow } from "@/lib/scheduleControls";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ChangeStudent } from "@/components/ChangeStudent";
import { DeleteLesson } from "@/components/DeleteLesson";
import { LessonCycle } from "@/components/LessonCycle";
import { lessonCycle } from "@/lib/lessonCycle";
import { HomeworkPanel } from "@/components/HomeworkPanel";
import { redoState } from "@/lib/redo";
import { ParentMessagePanel } from "@/components/ParentMessagePanel";
import { ParentWalk } from "@/components/ParentWalk";
import { PlanCheckPanel } from "@/components/PlanCheckPanel";
import { lessonDeliveryFor } from "@/lib/plans";
import { within } from "@/lib/planShared";
import { SkillReview } from "@/components/SkillReview";
import { SummaryPanel } from "@/components/SummaryPanel";
import { ChevronLeft } from "@/components/ui";
import { lessonFor } from "@/lib/access";
import { moveOptions } from "@/lib/moveLesson";
import { styleFor } from "@/lib/gameStyles";
import { hasParent } from "@/lib/profile";
import { canDrawPictures } from "@/lib/imageGen";
import { PROGRAMME, cardById, christianityOpenTo } from "@/lib/christianity";
import { storyStatus } from "@/lib/programmes";
import { StoryNext } from "@/components/StoryNext";
import { listReports, listStudents } from "@/lib/store";
import { copyBlocked } from "@/lib/homeworkCopy";
import { INTERRUPTION_LABEL, promptLabel } from "@/lib/types";
import { SOURCE_LABEL, hasDebrief } from "@/lib/debrief";
import { PrivateNote } from "@/components/PrivateNote";
import { HomeworkReadingPanel } from "@/components/resources/HomeworkReadingPanel";
import { offeredFor } from "@/lib/resources";
import { kindOf, stepViewsFor } from "@/lib/sourceSteps";
import { getPlan, listPlans } from "@/lib/store";
import { copilotOpenTo, learningCoreOpenTo, plansOpenTo, resourcesOpenTo } from "@/lib/tutorList";
import { CopilotLauncher } from "@/components/copilot/CopilotLauncher";
import { isOpenPlan, todayCard } from "@/lib/plans";
import { NextLessonCard } from "@/components/review/NextLessonCard";
import { HomeworkPreviewFrame } from "@/components/review/HomeworkPreviewFrame";
import { previewNote, previewVersion } from "@/lib/homeworkPreview";
import { WhyHomework } from "@/components/review/WhyHomework";

export const dynamic = "force-dynamic";

const DATE = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short" });

export default async function ReviewPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { id } = await params;
  // Came from the group's "one by one" (UI/UX V2 group results 5).
  const walking = (await searchParams).walk === "1";
  // Opened to look at the homework (FF-013): the homework itself leads.
  const homeworkView = (await searchParams).view === "homework";
  const found = await lessonFor(id);
  if (!found) notFound();
  const { lesson, student, session } = found;
  // The shared recording has no summary of its own: each child's lesson does.
  if (lesson.kind === "group") redirect(`/lesson/${id}/group`);
  // Extra homework has no lesson behind it: no summary, debrief or parent
  // message - only the games.
  const practice = lesson.kind === "practice";
  // A Bible story from the programme: the story the system picked.
  const story = cardById(lesson.module?.storyId);
  const recapOf = cardById(lesson.module?.reviewOf);

  // The end of a lesson is where the next Bible story is checked and sent.
  const bible =
    !practice && !student.archivedAt && (await christianityOpenTo(session)) ? await storyStatus(student) : null;

  const why = lesson.review ? reviewWhyNow(student.schedule, lesson) : null;
  const homeworkSent = Boolean(lesson.homework?.sentAt);
  const messageSent = Boolean(lesson.parentMessage?.copiedAt);
  // Green when done, amber on the first one still waiting.
  // An adult has no parent to write to: two steps, not three.
  const parent = hasParent(student);
  // Founder decision (14 Dec 2026): the parent message leads the consolidated
  // post-lesson screen, so its step comes first.
  const steps = [
    ...(parent
      ? [{ href: "#parent", label: "Parent message", done: messageSent, doneText: "copied", waitText: "not copied yet" }]
      : []),
    { href: "#summary", label: "Summary", done: Boolean(lesson.summary), doneText: "written", waitText: "not written yet" },
    { href: "#homework", label: "Homework", done: homeworkSent, doneText: "sent", waitText: "not sent yet" },
  ];
  const next = steps.findIndex((s) => !s.done);
  // The parent's page shows approved weekly notes and nothing else: before the
  // first one, a link would open an empty page. An archived child's links no
  // longer open at all.
  const parentLink =
    parent && !student.archivedAt
      ? {
          key: student.parentKey,
          ready: (await listReports(student.id)).some((r) => r.approvedAt),
        }
      : undefined;

  // The plan the next lesson comes from: this child's open plan, where plans are open to the tutor.
  const nextPlan =
    !practice && !story && (await plansOpenTo(student.tutorId))
      ? (await listPlans(student.tutorId)).find((p) => p.studentId === student.id && isOpenPlan(p))
      : undefined;
  const skillTopics = Object.fromEntries(student.skills.filter((k) => k.id).map((k) => [k.id!, k.topic]));


  // Something the child can open: games, a picture, or both (QuestPage).
  const previewable = Boolean(lesson.homework && (lesson.homework.imageFile || lesson.homework.exercises?.length));
  const head = (
      <header className="flex items-center gap-2 -ml-3">
        <Link
          href={student ? `/student/${student.id}` : "/"}
          aria-label={student ? `Back to ${student.name}` : "Back"}
          className="grid h-11 w-11 shrink-0 place-items-center rounded-[var(--radius)]"
        >
          <ChevronLeft />
        </Link>
        <span className="min-w-0">
          <h1 className="t-title truncate">
            {lesson.title}
            {student && <span className="font-normal t-muted"> · {student.name}</span>}
          </h1>
          <p className="t-small t-muted">
            {story ? `Christianity · ${story.reference}` : practice ? (lesson.review ? "Smart Review" : "Extra homework") : lesson.mode === "classroom" ? "In the room" : "Online"}
            {!practice && lesson.recordedMs
              ? ` · ${Math.max(1, Math.round(lesson.recordedMs / 60000))} min`
              : ""}
            {` · ${DATE.format(new Date(lesson.createdAt))}`}
          </p>
        </span>
      </header>
  );
  const info = story ? (
        <section className="card card-pad space-y-2">
          <p className="t-eyebrow">Christianity · story {story.order + 1} of {PROGRAMME.length}</p>
          <p className="font-semibold">
            {story.title} <span className="font-normal t-muted">· {story.reference}</span>
          </p>
          <p className="t-small">
            Today&rsquo;s rule: <span className="font-semibold">{story.value.rule}</span>
          </p>
          {recapOf && <p className="t-small t-muted">Starts with a short recap of &ldquo;{recapOf.title}&rdquo;, which was not passed.</p>}
          {!story.approved && (
            <p className="note note-warn">
              This story&rsquo;s card is not approved yet. You can preview it, but it cannot be sent.
            </p>
          )}
        </section>
      ) : practice && lesson.review ? (
        <section className="card card-pad space-y-2">
          <p className="t-eyebrow">
            Why this Smart Review · about {lesson.review.minutes} min · {lesson.review.by === "schedule" ? "made by the schedule" : "made by you"}
          </p>
          <ul className="list-disc pl-5 space-y-1 t-small">
            {lesson.review.reason.split(" · ").map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
          {lesson.review.comment && <p className="t-small t-muted">You asked: {lesson.review.comment}</p>}
          {why && (
            <p
              className={`t-small ${
                why.tone === "warn" ? "text-warn" : why.tone === "accent" ? "text-accent" : "t-muted"
              }`}
            >
              <b>Why now:</b> {why.text}
            </p>
          )}
          <p className="hint">New questions on these skills, from what the lessons covered. Nothing reaches the child until it is sent.</p>
          {!lesson.homework?.sentAt && reviewOutdated(lesson.review, student.skills) && (
            <p className="note note-warn t-small">
              New results came in after this was made. &ldquo;Build different ones&rdquo; makes it again from them.
            </p>
          )}
          <ReviewActions lessonId={lesson.id} state={lesson.review.state} />
        </section>
      ) : practice ? (
        <section className="card card-pad space-y-1">
          <p className="t-eyebrow">What you asked for</p>
          <p>{lesson.request}</p>
        </section>
      ) : null;
  const side = (
    <>
      {(lesson.summary || practice) && (
        <HomeworkPanel
          key={student.id}
          lesson={lesson}
          previewHref={homeworkView && previewable ? null : `/lesson/${lesson.id}/review?view=homework`}
          studentName={student?.name ?? "the student"}
          styleName={styleFor(student).name}
          canDraw={canDrawPictures()}
          redo={redoState(student, lesson.id)}
          skillTopics={skillTopics}
          sendOn={
            copyBlocked(lesson)
              ? []
              : (await listStudents(student.tutorId))
                  .filter((s) => s.id !== student.id)
                  .map((s) => ({ id: s.id, name: s.name }))
          }
        />
      )}

      {lesson.homework && !story && (
        <WhyHomework homework={lesson.homework} summaryFocus={lesson.summary?.homeworkFocus} skillTopics={skillTopics} />
      )}

      {/* Reading or watching with the homework (D34, F09-T06): for tutors with teaching resources open. */}
      {lesson.homework && session.role === "tutor" && student.tutorId === session.id && (await resourcesOpenTo(session.id)) && (
        <HomeworkReadingPanel
          key={`reading-${lesson.id}`}
          lessonId={lesson.id}
          initial={lesson.homework.reading}
          steps={await (async () => {
            const plan = lesson.planCard ? await getPlan(lesson.planCard.planId) : null;
            if (!plan || plan.tutorId !== session.id) return [];
            return (await stepViewsFor(plan))
              .filter((s) => s.basis)
              .map((s) => ({ value: s.id, label: `${s.n}. ${s.title}, ${s.part}${s.coverage === "covered" ? " (done)" : ""}` }));
          })()}
          resources={(await offeredFor({ tutorId: session.id, studentId: student.id })).map((r) => ({
            value: r.id,
            label: `${r.title} (${kindOf(r)})`,
          }))}
        />
      )}

      {bible && (
        <StoryNext studentId={student.id} studentName={student.name} status={bible} />
      )}
    </>
  );
  const parentBlock = parent && (!practice || story) && (
        <div id="parent" className="scroll-mt-20 stack-sm">
          {walking && lesson.groupId && <ParentWalk lesson={lesson} />}
          <ParentMessagePanel key={student.id} lesson={lesson} parentLink={parentLink} />
        </div>
      );
  const bottom = (
      <div className="flex flex-wrap items-center justify-between gap-3">
        {!practice && <ChangeStudent {...await moveOptions(lesson, student)} quiet />}
        <DeleteLesson lessonId={lesson.id} backHref={`/student/${student.id}`} />
      </div>
  );
  const copilot = !student.archivedAt && (await learningCoreOpenTo(student.tutorId)) && (await copilotOpenTo(session.id)) && (
        <CopilotLauncher studentId={student.id} name={student.name} />
      );

  // FF-013: the homework leads - the real game in the middle, what it is and
  // its controls on the right, the parent message below. The whole review
  // stays one link away.
  // Nothing to look at yet (not built): the ordinary review, at the homework.
  if (homeworkView && !previewable) redirect(`/lesson/${lesson.id}/review#homework`);
  if (homeworkView && previewable) {
    return (
      <div className="stack-lg">
        {head}
        {!practice && (
          <p className="t-small">
            <Link href={`/lesson/${lesson.id}/review`} className="text-accent font-semibold">
              The whole lesson review
            </Link>{" "}
            <span className="t-muted">- summary, skills and the transcript.</span>
          </p>
        )}
        <div className="v2-hw-layout">
          <HomeworkPreviewFrame
            lessonId={lesson.id}
            learner={student.name}
            version={previewVersion(lesson.homework!)}
            note={previewNote(lesson.homework!, student.name)}
          />
          <div className="stack-lg min-w-0">
            {info}
            {side}
          </div>
        </div>
        {parentBlock}
        {bottom}
        {copilot}
      </div>
    );
  }

  return (
    <div className="stack-lg">
      {!practice && <LessonCycle stages={lessonCycle(lesson, "assign")} />}
      {head}

      {/* Each part's own state, one line, not a second numbered strip: the
          lesson's five steps above are the only progress the page shows. */}
      {!practice && (
        <nav aria-label="This lesson's parts" className="v2-part-states">
          {steps.map((step, i) => (
            <a key={step.href} href={step.href} className={step.done ? "v2-part-done" : i === next ? "v2-part-next" : ""}>
              <span aria-hidden>{step.done ? "✓" : "•"}</span> {step.label}{" "}
              <span className="t-muted font-normal">{step.done ? step.doneText : step.waitText}</span>
            </a>
          ))}
        </nav>
      )}

      {!practice && lesson.debrief.length === 0 && (
        <section className="card card-pad flex flex-wrap items-center justify-between gap-3">
          {lesson.debriefSkipped ? (
            <span>
              <span className="block font-semibold">No debrief: you went on without one</span>
              <span className="block t-small t-muted">
                {lesson.transcript.length > 0
                  ? "The summary is written from the recording alone. Record the debrief to add what you think."
                  : "There is no recording either, so nothing was written. Record the debrief to make the summary and homework."}
              </span>
            </span>
          ) : (
          <span>
            <span className="block font-semibold">No debrief yet</span>
            <span className="block t-small t-muted">
              Sixty seconds of what you think. The summary is written from it.
            </span>
          </span>
          )}
          <Link href={`/lesson/${lesson.id}/debrief`} className="btn btn-primary">
            Record the debrief
          </Link>
        </section>
      )}

      {!practice && lesson.interruptions?.length > 0 && (
        <section className="note note-warn">
          <p className="font-semibold">The recording was interrupted</p>
          <ul className="mt-1 space-y-0.5">
            {lesson.interruptions.map((i, n) => (
              <li key={n}>
                {new Date(i.at).toLocaleTimeString()} &mdash;{" "}
                {INTERRUPTION_LABEL[i.kind]}
              </li>
            ))}
          </ul>
          <p className="mt-1">
            The transcript from these points on may be missing. Check it before
            trusting the summary.
          </p>
        </section>
      )}

      {/* Founder decision (14 Dec 2026): the parent message leads the
          consolidated post-lesson screen, ahead of the summary/homework pair. */}
      {parentBlock}

      {/* Phone: one column in step order. Desktop: what to read on the
          left, what to do on the right. */}
      <div className="grid gap-10 lg:grid-cols-[minmax(0,1fr)_26rem] lg:items-start">
      {info ?? (
      <div className="stack-lg min-w-0">
      <div id="summary" className="scroll-mt-20">
        {/* Keyed by student: after a move, each starts again from nothing. */}
        <SummaryPanel key={student.id} lesson={lesson} />
      </div>
      {/* A child's lesson from a group: the plan was checked once, on the group lesson. */}
      {lesson.planCard && !lesson.groupId && lesson.summary &&
        (lesson.planCheck || within(lesson.summary.generatedAt, 3 * 60_000)) && (
        <PlanCheckPanel
          lessonId={lesson.id}
          check={lesson.planCheck}
          planHref={`/plans/${lesson.planCard.planId}`}
          delivery={await lessonDeliveryFor(lesson)}
          deckHref={`/api/plans/${lesson.planCard.planId}/cards/${lesson.planCard.cardId}/deck`}
        />
      )}

      </div>
      )}

      <div className="stack-lg min-w-0">
      {side}

      </div>
      </div>

      {/* Below the pair: learning progress beside the next lesson. */}
      {!practice && !story && (
        <div className="grid gap-10 lg:grid-cols-[minmax(0,1fr)_26rem] lg:items-start">
          <div className="min-w-0">
            <SkillReview key={student.id} lesson={lesson} studentName={student?.name} />
          </div>
          <NextLessonCard
            studentId={student.id}
            plan={nextPlan && { id: nextPlan.id, next: todayCard(nextPlan) }}
          />
        </div>
      )}

      {!practice && <PrivateNote lessonId={lesson.id} note={lesson.privateNote} />}

      {(lesson.debrief.length > 0 || lesson.transcript.length > 0) && (
        <details className="card group">
          <summary className="flex cursor-pointer items-center justify-between gap-4 p-4 font-semibold">
            Debrief and transcript
            <span className="t-small t-muted font-normal group-open:hidden">Show</span>
          </summary>
          <div className="space-y-6 border-t border-line p-4">
      {lesson.debrief.length > 0 && (
        <section className="space-y-3">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="t-subtitle">Debrief</h2>
            {hasDebrief(lesson) && (
              <Link href={`/lesson/${lesson.id}/debrief`} className="t-small text-accent">
                Correct it
              </Link>
            )}
          </div>
          <dl className="divide-y divide-line rounded-[var(--radius)] border border-line">
            {lesson.debrief.map((answer) => (
              <div key={answer.promptId} className="px-4 py-3">
                <dt className="t-caption t-muted">
                  {promptLabel(answer.promptId)}
                  {answer.source && answer.text && <> · {SOURCE_LABEL[answer.source]}</>}
                </dt>
                <dd className="mt-1 t-small">{answer.text || "—"}</dd>
              </div>
            ))}
          </dl>
        </section>
      )}

      {lesson.transcript.length > 0 && (
        <section className="space-y-3">
          <h2 className="t-subtitle">
            {lesson.capture === "both" ? "Transcript" : "Tutor transcript"}{" "}
            <span className="font-normal text-muted">
              ({lesson.transcript.length} segments)
            </span>
          </h2>
          <div className="max-h-96 space-y-2 overflow-y-auto rounded-[var(--radius)] border border-line p-4 t-small">
            {lesson.transcript.map((s, i) => (
              <p key={i} className={s.speaker === "student" ? "pl-6" : ""}>
                <span className="mr-2 font-mono t-caption t-muted">
                  {formatMs(s.t)}
                </span>
                {lesson.capture === "both" && (
                  <span className="mr-2 t-caption t-muted">
                    {s.speaker === "student"
                      ? (student?.name ?? "student")
                      : s.speaker === "tutor"
                        ? "you"
                        : "?"}
                  </span>
                )}
                {s.text}
              </p>
            ))}
          </div>
        </section>
      )}

          </div>
        </details>
      )}

      {lesson.transcriptClearedAt && (
        <p className="t-small t-muted">
          The transcript was removed on {DATE.format(new Date(lesson.transcriptClearedAt))} under the retention
          rule. The summary and homework stay.
        </p>
      )}

      {bottom}
      {copilot}
    </div>
  );
}

function formatMs(ms: number): string {
  const total = Math.floor(ms / 1000);
  const m = String(Math.floor(total / 60)).padStart(2, "0");
  const s = String(total % 60).padStart(2, "0");
  return `${m}:${s}`;
}
