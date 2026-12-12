import Link from "next/link";
import { ChristianityPanel } from "@/components/ChristianityPanel";
import { ExtraHomework } from "@/components/ExtraHomework";
import { ReportsPanel } from "@/components/ReportsPanel";
import { SmartReviewPanel } from "@/components/SmartReviewPanel";
import type { Session } from "@/lib/auth";
import { PROGRAMME, christianityOpenTo, moduleOf } from "@/lib/christianity";
import { withIds } from "@/lib/memory";
import { hasParent } from "@/lib/profile";
import { lessonsInWeek } from "@/lib/parentReport";
import { reportEvidence, reportIsStale } from "@/lib/reportApproval";
import { storyStatus } from "@/lib/programmes";
import { reviewState } from "@/lib/review";
import { scheduleView } from "@/lib/schedule";
import { whyNow } from "@/lib/scheduleControls";
import { getLearningPolicy, listReports } from "@/lib/store";
import { pageOf, tabHref } from "@/lib/studentPage";
import type { Lesson, Student } from "@/lib/types";
import { queuedReview } from "@/lib/week";
import { LessonRows } from "./shared";

/**
 * Materials (UI/UX V2, the former History): lessons, homework and Smart
 * Reviews, newest first, a page at a time, with the ways to add to it beside:
 * extra homework, a Smart Review (where continuous learning is open), the
 * programme, the weekly notes. The Smart Review schedule moved to the
 * settings, beside the lesson times.
 */
export async function MaterialsTab({
  student,
  session,
  lessons,
  page,
  learning,
}: {
  student: Student;
  session: Session;
  lessons: Lesson[];
  page: number;
  learning: boolean;
}) {
  const archived = Boolean(student.archivedAt);
  const [policy, reports, christianityOpen] = await Promise.all([
    getLearningPolicy(),
    listReports(student.id),
    christianityOpenTo(session),
  ]);
  const story = christianityOpen && !archived ? await storyStatus(student) : null;
  const christianity = moduleOf(student);
  const reviews = lessons.filter((l) => l.review).map(queuedReview);
  const { schedule } = scheduleView(student.schedule, undefined, policy, reviews, student.profile?.learning?.approval);
  const why = whyNow(schedule, lessons);
  const skills = withIds(student.skills);
  const shown = pageOf(lessons, page);
  // A note written from evidence that has moved since is stale: the tutor is
  // asked to revalidate it, and the parent is not shown it meanwhile (F16-T03).
  const staleReports = reports
    .filter((r) => reportIsStale(r, reportEvidence(lessonsInWeek(lessons, r.weekStart, r.weekEnd), student, r.weekEnd)))
    .map((r) => r.id);

  return (
    <div className="grid gap-10 lg:grid-cols-[minmax(0,1fr)_24rem] lg:items-start">
      <section aria-labelledby="history" className="min-w-0 space-y-3">
        <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
          <h2 id="history" className="t-title">
            Lessons and homework
          </h2>
          {shown.total > 0 && (
            <span className="t-small t-muted">
              {shown.first}-{shown.last} of {shown.total}
            </span>
          )}
        </div>
        {shown.total === 0 ? (
          <p className="empty">Nothing yet. Lessons, extra homework and Smart Reviews appear here, newest first.</p>
        ) : (
          <LessonRows lessons={shown.items} />
        )}
        {shown.pages > 1 && (
          <nav aria-label="History pages" className="flex items-center justify-between gap-3">
            {shown.page > 1 ? (
              <Link href={tabHref(student.id, "materials", { page: shown.page - 1 })} className="btn btn-quiet btn-sm">
                Newer
              </Link>
            ) : (
              <span />
            )}
            <span className="t-small t-muted">
              Page {shown.page} of {shown.pages}
            </span>
            {shown.page < shown.pages ? (
              <Link href={tabHref(student.id, "materials", { page: shown.page + 1 })} className="btn btn-quiet btn-sm">
                Older
              </Link>
            ) : (
              <span />
            )}
          </nav>
        )}
      </section>

      <div className="stack-lg min-w-0">
        {!archived && <ExtraHomework studentId={student.id} studentName={student.name} />}

        {learning && !archived && (
          <SmartReviewPanel
            studentId={student.id}
            studentName={student.name}
            skills={skills.map((s) => ({ id: s.id!, topic: s.topic }))}
            recent={lessons
              .filter((l) => l.review)
              .slice(0, 4)
              .map((l) => ({ id: l.id, title: l.title, ...reviewState(l) }))}
            whyNow={why}
          />
        )}

        {christianityOpen && !archived && (
          <ChristianityPanel
            studentId={student.id}
            studentName={student.name}
            enabled={Boolean(christianity?.enabled)}
            parentAskedAt={christianity?.parentAskedAt || undefined}
            passed={christianity?.passed.length ?? 0}
            total={PROGRAMME.length}
            studentKey={student.studentKey}
            story={story}
          />
        )}

        {hasParent(student) && <ReportsPanel student={student} reports={reports} staleReports={staleReports} />}
      </div>
    </div>
  );
}
