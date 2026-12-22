import Link from "next/link";
import { HelpLink } from "@/components/HelpLink";
import { Avatar, ChevronRight, MicIcon, PlusIcon, StyleTag } from "@/components/ui";
import { Greeting } from "@/components/home/Greeting";
import { ScheduleCard, type ScheduleEntry } from "@/components/home/ScheduleCard";
import { OperationsList } from "@/components/OperationsList";
import { StudentRoster } from "@/components/StudentRoster";
import { requireSession } from "@/lib/auth";
import { copilotOpenTo, plansOpenTo, studentPhotosOpenTo } from "@/lib/tutorList";
import { faceOf } from "@/lib/avatarLook";
import { styleFor } from "@/lib/gameStyles";
import { recentActivity, timeAgo } from "@/lib/feed";
import { homeworkDone } from "@/lib/homework";
import {
  groupOperation,
  lessonOperations,
  orderOperations,
  programmeOperation,
  reportOperation,
  scheduleOperation,
  type OperationRow,
} from "@/lib/operations";
import { usualLessons } from "@/lib/lessonTimes";
import { hasParent } from "@/lib/profile";
import { groupLabel } from "@/lib/roster";
import { listGroupLessons, listGroups, listLessons, listReports, listStudents } from "@/lib/store";
import type { Lesson } from "@/lib/types";
import { lessonsInWeek } from "@/lib/parentReport";
import { reportEvidence, reportIsStale } from "@/lib/reportApproval";

export const dynamic = "force-dynamic";

const DAY = new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short" });

/** One line under a student's card: the state of their latest lesson. */
function statusFor(latest: Lesson | undefined): { text: string; tone: string } {
  if (!latest) return { text: "No lessons yet", tone: "t-muted" };
  const hw = latest.homework;
  if (homeworkDone(hw)) return { text: "Homework handed in", tone: "text-live" };
  if (hw?.sentAt) return { text: "Homework sent", tone: "t-muted" };
  if (latest.summary) return { text: "Homework not sent", tone: "text-warn" };
  return { text: `Last lesson ${DAY.format(new Date(latest.createdAt))}`, tone: "t-muted" };
}

export default async function Home() {
  const session = await requireSession();
  const [students, archived, savedGroups, allReports] = await Promise.all([
    listStudents(session.id),
    listStudents(session.id, "archived"),
    listGroups(session.id),
    listReports(),
  ]);
  const rosterGroups = savedGroups.map((g) => ({ id: g.id, name: g.name, studentIds: g.studentIds }));
  const names = new Map(students.map((s) => [s.id, s.name]));
  const adults = new Set(students.filter((s) => !hasParent(s)).map((s) => s.id));
  const lessons = (await listLessons()).filter((l) => names.has(l.studentId));

  const groups = (await listGroupLessons()).filter((l) => names.has(l.studentId));
  // Only this tutor's students: listReports reads the whole store, like listLessons.
  const reports = allReports.filter((r) => names.has(r.studentId));
  const studentById = new Map(students.map((s) => [s.id, s]));
  // An approved note written from evidence that changed is not shown to the
  // parent until the tutor revalidates it, so it comes back into the list.
  const staleOf = (report: (typeof reports)[number]) => {
    const owner = studentById.get(report.studentId);
    if (!owner) return false;
    return reportIsStale(report, reportEvidence(lessonsInWeek(lessons, report.weekStart, report.weekEnd), owner, report.weekEnd));
  };
  // One list, in the order the work should be done (F14-T04): failures first,
  // then what has been waiting too long, then what is ready to send, then
  // what waits for an approval.
  const operations = orderOperations([
    ...groups.map(groupOperation).filter((r): r is OperationRow => r !== null),
    ...students.map(programmeOperation).filter((r): r is OperationRow => r !== null),
    ...students.map((s) => scheduleOperation(s)).filter((r): r is OperationRow => r !== null),
    ...lessonOperations(lessons, names, adults),
    ...reports.map((r) => reportOperation(r, names.get(r.studentId) ?? "your student", undefined, staleOf(r))).filter((r): r is OperationRow => r !== null),
  ]);
  const activity = recentActivity(lessons, students);

  const latest = new Map<string, Lesson>();
  for (const lesson of lessons) {
    if (!latest.has(lesson.studentId)) latest.set(lesson.studentId, lesson);
  }

  const [copilot, plans, photos] = await Promise.all([copilotOpenTo(session.id), plansOpenTo(session.id), studentPhotosOpenTo(session.id)]);
  const schedule: ScheduleEntry[] = [
    ...students.map((student) => ({
      id: student.id,
      name: student.name,
      face: faceOf("student", student, photos),
      href: `/student/${student.id}`,
      lessons: usualLessons(student),
      ...(student.lessonTimes && { times: student.lessonTimes }),
      meta: [student.profile?.level, styleFor(student).name].filter(Boolean).join(" · "),
      status: statusFor(latest.get(student.id)),
    })),
    // Saved groups are part of plans: only where that is open to the tutor.
    ...(plans ? savedGroups : [])
      .filter((g) => !g.archivedAt && g.lessonTimes)
      .map((g) => ({
        id: g.id,
        name: g.name,
        href: "/groups",
        lessons: usualLessons(g),
        times: g.lessonTimes,
        meta: `Group · ${g.studentIds.filter((id) => names.has(id)).length} children`,
      })),
  ];
  // The one student Copilot's quick asks are about: the first with a lesson day soonest is
  // decided in the browser, so here simply the first on the roster.
  const firstStudent = students[0];
  const firstName = firstStudent?.name.split(/\s+/)[0] ?? "";

  return (
    <div className="stack-lg pb-24 sm:pb-0">
      <section className="v2-hello">
        <div>
          <Greeting name={session.name} />
          <p className="t-body t-muted mt-1">
            {operations.length
              ? `${operations.length} ${operations.length === 1 ? "thing needs" : "things need"} you.`
              : "Nothing waiting on you."}
          </p>
        </div>
        {/* eslint-disable-next-line @next/next/no-img-element -- decorative, static */}
        <img src="/brand/mark.png" alt="" aria-hidden />
      </section>

      <div className="v2-home">
        <div className="v2-home-main">
          <ScheduleCard entries={schedule} />

          <div className="v2-grid-2">
            <section className="card card-pad" aria-labelledby="tasks-title">
              <div className="v2-head">
                <h2 id="tasks-title" className="t-title">Tasks</h2>
                <span className="t-small t-muted">
                  {operations.length ? `${operations.length} pending` : "All done"}
                </span>
              </div>
              {operations.length > 0 ? (
                <div className="mt-3">
                  <OperationsList rows={operations} />
                </div>
              ) : (
                <p className="t-small t-muted mt-3">Nothing needs you right now.</p>
              )}
            </section>

            <section className="card card-pad" aria-labelledby="activity-title">
              <h2 id="activity-title" className="t-title">Recent activity</h2>
              {activity.length > 0 ? (
                <ul className="rows mt-2">
                  {activity.slice(0, 6).map((event) => (
                    <li key={event.href + event.at}>
                      <Link href={event.href} className="row row-link px-0 py-2.5">
                        <span
                          aria-hidden
                          className={`h-2 w-2 shrink-0 rounded-full ${event.done ? "bg-live" : "bg-info"}`}
                        />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate t-small font-semibold">{event.what}</span>
                          <span className="block truncate t-caption t-muted">{event.detail}</span>
                        </span>
                        <span className="shrink-0 t-caption t-muted">{timeAgo(event.at)}</span>
                      </Link>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="t-small t-muted mt-3">Homework handed in and lessons saved show up here.</p>
              )}
            </section>
          </div>
        </div>

        <div className="v2-home-side">
          {copilot && (
            <aside className="card card-pad v2-copilot" aria-labelledby="copilot-title">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3">
                  <span aria-hidden className="text-[1.5rem] leading-none text-accent">✦</span>
                  <div>
                    <h2 id="copilot-title" className="t-subtitle font-semibold">Aloudli Copilot</h2>
                    <p className="t-caption t-muted">Your teaching assistant for planning, materials and insights.</p>
                  </div>
                </div>
                <HelpLink topicId="T6" label="Watch" />
              </div>
              <Link href="/copilot" className="v2-ask mt-4">
                <span>Ask Aloudli anything…</span>
                <span className="v2-go" aria-hidden>→</span>
              </Link>
              {firstStudent && (
                <div className="mt-4">
                  <p className="t-caption t-muted mb-2">Suggested for you</p>
                  {[
                    `Prepare ${firstName}’s next lesson`,
                    `How is ${firstName} doing?`,
                    `What should ${firstName} practise this week?`,
                    `Draft a note to ${firstName}’s parent`,
                  ].map((q) => (
                    <Link key={q} href={`/copilot?student=${encodeURIComponent(firstStudent.id)}&ask=${encodeURIComponent(q)}`} className="v2-quick">
                      {q} <span aria-hidden>›</span>
                    </Link>
                  ))}
                </div>
              )}
            </aside>
          )}

          <section className="card card-pad" aria-labelledby="help-title">
            <h2 id="help-title" className="t-subtitle font-semibold">Need help?</h2>
            <div className="v2-links">
              <Link href="/help">
                Watch the tutorial <span aria-hidden>▶</span>
              </Link>
              <Link href="/help?write=problem#write-to-us">
                Contact support <span aria-hidden>›</span>
              </Link>
              <Link href="/help?write=idea#write-to-us">
                Share a suggestion <span aria-hidden>›</span>
              </Link>
            </div>
          </section>
        </div>
      </div>

      <section className="space-y-2.5" aria-labelledby="students-title">
        <div className="v2-head">
          <h2 id="students-title" className="t-title">Students</h2>
          <Link href="/student/new" className="btn btn-ghost btn-sm">
            + Add student
          </Link>
        </div>
        <StudentRoster
          groups={rosterGroups}
          cards={students.map((student) => {
            const status = statusFor(latest.get(student.id));
            return {
              id: student.id,
              name: student.name,
              card: (
                <Link
                  href={`/student/${student.id}`}
                  className="card card-press flex h-full min-h-[10.5rem] flex-col gap-3 p-4"
                >
                  <Avatar name={student.name} face={faceOf("student", student, photos)} />
                  <span className="flex min-w-0 flex-col items-start gap-1">
                    <span className="block max-w-full truncate text-[1.0625rem] font-semibold">
                      {student.name}
                    </span>
                    <span className="flex min-w-0 max-w-full flex-wrap items-center gap-1">
                      <StyleTag style={styleFor(student)} />
                      {student.schedule?.enabled && student.schedule.pausedAt && (
                        <span className="tag tag-warn t-caption" title="Nothing will be made by the schedule until you resume.">
                          Paused
                        </span>
                      )}
                      {groupLabel(student.id, rosterGroups) && (
                        <span className="block max-w-full truncate t-small t-muted">
                          {groupLabel(student.id, rosterGroups)}
                        </span>
                      )}
                    </span>
                  </span>
                  <span className={`mt-auto t-small font-medium ${status.tone}`}>
                    {status.text}
                  </span>
                </Link>
              ),
            };
          })}
          trailing={
            <Link
              href="/student/new"
              className="card-press flex h-full min-h-[10.5rem] flex-col items-center justify-center gap-2 rounded-[var(--radius-lg)] border-[1.5px] border-dashed border-line-strong p-4 font-semibold t-muted"
            >
              <PlusIcon />
              Add student
            </Link>
          }
        />
      </section>

      {archived.length > 0 && (
        <details className="group">
          <summary className="t-eyebrow cursor-pointer">
            Archived · {archived.length}
          </summary>
          <ul className="card rows mt-2.5">
            {archived.map((student) => (
              <li key={student.id}>
                <Link href={`/student/${student.id}`} className="row row-link py-3">
                  <span className="min-w-0 flex-1 truncate font-medium">{student.name}</span>
                  <span className="t-muted">
                    <ChevronRight />
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </details>
      )}

      {/* A phone's thumb lives at the bottom; so does the one thing a tutor
          opens the app to do. */}
      <div className="fixed inset-x-0 bottom-0 z-10 bg-gradient-to-t from-background from-70% to-transparent px-4 pb-6 pt-4 sm:hidden">
        <Link href="/lesson/new" className="btn btn-primary btn-lg btn-block">
          <MicIcon />
          Start a lesson
        </Link>
      </div>
    </div>
  );
}
