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
import { getLearningPolicy, listPlans, listReports } from "@/lib/store";
import { isOpenPlan, studentsOf } from "@/lib/plans";
import type { ReuseTarget } from "@/lib/materialList";
import { plansOpenTo } from "@/lib/tutorList";
import { materialsOf } from "@/lib/materials";
import type { Lesson, Student } from "@/lib/types";
import { queuedReview } from "@/lib/week";
import { MaterialsBrowser } from "./MaterialsBrowser";

/**
 * Materials (UI/UX V2, the former History): every lesson, homework, Smart
 * Review, summary and weekly note made for the learner, to filter, search and
 * sort (materials.ts), with the ways to add to it beside:
 * extra homework, a Smart Review (where continuous learning is open), the
 * programme, the weekly notes. The Smart Review schedule moved to the
 * settings, beside the lesson times.
 */
export async function MaterialsTab({
  student,
  session,
  lessons,
  learning,
}: {
  student: Student;
  session: Session;
  lessons: Lesson[];
  learning: boolean;
}) {
  const archived = Boolean(student.archivedAt);
  const [policy, reports, christianityOpen, plansOpen] = await Promise.all([
    getLearningPolicy(),
    listReports(student.id),
    christianityOpenTo(session),
    plansOpenTo(session.id),
  ]);
  const story = christianityOpen && !archived ? await storyStatus(student) : null;
  // Where a lesson can be used again (UI/UX V2 Materials 9): the tutor's other
  // open plans, a child's or a group's, through the library's own copy.
  const reuseTargets: ReuseTarget[] =
    plansOpen && !archived
      ? await Promise.all(
          (await listPlans(session.id))
            .filter((p) => isOpenPlan(p) && p.studentId !== student.id)
            .map(async (p) => {
              const { students: kids, group } = await studentsOf(p);
              return { planId: p.id, name: group?.name ?? kids[0]?.name ?? "Plan" };
            }),
        ).then((rows) => rows.sort((a, b) => a.name.localeCompare(b.name)))
      : [];
  const christianity = moduleOf(student);
  const reviews = lessons.filter((l) => l.review).map(queuedReview);
  const { schedule } = scheduleView(student.schedule, undefined, policy, reviews, student.profile?.learning?.approval);
  const why = whyNow(schedule, lessons);
  const skills = withIds(student.skills);
  // A note written from evidence that has moved since is stale: the tutor is
  // asked to revalidate it, and the parent is not shown it meanwhile (F16-T03).
  const staleReports = reports
    .filter((r) => reportIsStale(r, reportEvidence(lessonsInWeek(lessons, r.weekStart, r.weekEnd), student, r.weekEnd)))
    .map((r) => r.id);

  return (
    <div className="grid gap-10 lg:grid-cols-[minmax(0,1fr)_24rem] lg:items-start">
      <section aria-labelledby="materials" className="min-w-0 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="materials" className="t-title">
            Materials
          </h2>
          {/* UI/UX V2 (prototype 04b): each way to add something for this
              learner, through the flow that already makes it. */}
          {!archived && (
            <details className="v2-create">
              <summary className="btn btn-primary btn-sm">+ Create</summary>
              <ul className="v2-create-menu">
                <li>
                  <a href={`/lesson/new?student=${encodeURIComponent(student.id)}`}>
                    <span className="font-medium">A lesson</span>
                    <span className="t-caption t-muted">Prepare the next lesson for {student.name}</span>
                  </a>
                </li>
                <li>
                  <a href="#extra-homework">
                    <span className="font-medium">Extra homework</span>
                    <span className="t-caption t-muted">Practice from your own words, sent straight away</span>
                  </a>
                </li>
                {learning && (
                  <li>
                    <a href="#smart-review">
                      <span className="font-medium">A Smart Review</span>
                      <span className="t-caption t-muted">Going over what is worth going over</span>
                    </a>
                  </li>
                )}
                {plansOpen && (
                  <li>
                    <a href="/library">
                      <span className="font-medium">From the library</span>
                      <span className="t-caption t-muted">A lesson you or others made before</span>
                    </a>
                  </li>
                )}
              </ul>
            </details>
          )}
        </div>
        <MaterialsBrowser
          items={materialsOf({ lessons, reports, studentKey: student.studentKey })}
          name={student.name}
          {...(!archived && { studentId: student.id })}
          reuseTargets={reuseTargets}
        />
      </section>

      <div className="stack-lg min-w-0">
        {!archived && (
          <div id="extra-homework" className="scroll-mt-6">
            <ExtraHomework studentId={student.id} studentName={student.name} />
          </div>
        )}

        {learning && !archived && (
          <div id="smart-review" className="scroll-mt-6">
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
          </div>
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
