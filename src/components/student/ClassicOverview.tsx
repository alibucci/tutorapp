import Link from "next/link";
import { FirstSteps } from "./FirstSteps";
import { IntroNoteButton } from "@/components/IntroNoteButton";
import { lessonTimesText } from "@/lib/lessonTimes";
import { listReports } from "@/lib/store";
import { tabHref } from "@/lib/studentPage";
import type { Lesson, Student } from "@/lib/types";
import { GoalCard, HomeworkCard, WeeklyNoteCard } from "./OverviewCards";
import { LessonRows } from "./shared";

/** Lessons shown here; the rest are a tap away in Materials. */
const RECENT = 5;

/**
 * The Overview for the tutors continuous learning is not open to
 * (LEARNING_TUTORS): the newest lessons with what each waits for; beside
 * them the weekly note, the latest homework, the learning goal and when the
 * learner usually comes. None of the memory features - evidence,
 * corrections, suggestions, Smart Review - is shown; they stay behind the
 * same switch as before.
 */
export async function ClassicOverview({ student, lessons }: { student: Student; lessons: Lesson[] }) {
  const archived = Boolean(student.archivedAt);
  const reports = await listReports(student.id);
  const lastSummary = lessons.find((l) => l.summary && l.kind !== "practice");
  return (
    <div className="grid gap-10 lg:grid-cols-[minmax(0,1fr)_24rem] lg:items-start">
      <div className="stack-lg min-w-0">
        {/* A child with no lessons yet has nothing to build from. This is how
            they get a starting point without waiting for the first lesson. */}
        {lessons.length === 0 && !archived && <FirstSteps student={student} plans={false} />}
        {lessons.length === 0 && !archived && <IntroNoteButton studentId={student.id} studentName={student.name} />}

        <section aria-labelledby="recent-lessons" className="space-y-3">
          <div className="flex flex-wrap items-baseline justify-between gap-3">
            <h2 id="recent-lessons" className="t-title">
              Recent lessons
            </h2>
            {lessons.length > RECENT && (
              <Link href={tabHref(student.id, "materials")} className="t-small underline">
                All {lessons.length} in Materials
              </Link>
            )}
          </div>
          {lessons.length === 0 ? (
            <p className="empty">No lessons yet. Each lesson shows up here with what it still waits for.</p>
          ) : (
            <LessonRows lessons={lessons.slice(0, RECENT)} />
          )}
        </section>
      </div>

      <aside className="stack-lg min-w-0">
        <WeeklyNoteCard student={student} reports={reports} />
        <HomeworkCard student={student} lessons={lessons} />
        <GoalCard student={student} lastSummary={lastSummary} />
        <section className="card card-pad stack-sm" aria-labelledby="usual-lessons">
          <div className="flex items-baseline justify-between gap-3">
            <h2 id="usual-lessons" className="font-semibold">
              Lessons
            </h2>
            {!archived && (
              <Link href={`${tabHref(student.id, "settings")}#settings-schedule`} className="t-small underline">
                {student.lessonTimes ? "Change" : "Set"}
              </Link>
            )}
          </div>
          <p className="t-small t-muted">
            {student.lessonTimes ? lessonTimesText(student.lessonTimes) : "No usual lesson days and times yet."}
          </p>
        </section>
      </aside>
    </div>
  );
}
