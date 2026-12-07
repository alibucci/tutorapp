import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ArchiveStudent } from "@/components/ArchiveStudent";
import { GameStylePicker } from "@/components/GameStylePicker";
import { ClassicStudent } from "@/components/student/ClassicStudent";
import { HistoryTab } from "@/components/student/HistoryTab";
import { LearningTab } from "@/components/student/LearningTab";
import { OverviewTab } from "@/components/student/OverviewTab";
import { ProfileTab } from "@/components/student/ProfileTab";
import { StudentTabs } from "@/components/student/StudentTabs";
import { DATE, TabSkeleton } from "@/components/student/shared";
import { Avatar, ChevronLeft } from "@/components/ui";
import { studentFor } from "@/lib/access";
import { activePlan } from "@/lib/plans";
import { canScoreVoice } from "@/lib/pronounce";
import { listLessons } from "@/lib/store";
import { planHref, readPage, readTab } from "@/lib/studentPage";
import { learningOpenTo, plansOpenTo, copilotOpenTo } from "@/lib/tutorList";
import { hasVoiceConsent, mayScoreVoice } from "@/lib/voice";

export const dynamic = "force-dynamic";

/**
 * One student, for their tutor. For the tutors continuous learning is open
 * to (LEARNING_TUTORS), one interface in four sections (F01-T10): Overview,
 * Learning, History and Profile, each at its own address (?tab=...). For
 * everyone else, the page exactly as it was.
 *
 * Who may see it is decided here, by studentFor (access.ts): another tutor's
 * student, or one that does not exist, is the same "not found", so an id
 * says nothing about whether the child exists.
 */
export default async function StudentPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const { id } = await params;
  const found = await studentFor(id);
  if (!found) notFound();
  const { student, session } = found;
  const [lessons, learning, query] = await Promise.all([listLessons(id), learningOpenTo(student.tutorId), searchParams]);
  // The child's open plan, for the one link out of this page that the four
  // tabs do not cover (F14-T02: profile, evidence, states, plans, history).
  const plansOpen = learning && (await plansOpenTo(session.id));
  // Only link the copilot when its pilot is open for this tutor: otherwise the
  // deep link would be a page that does not exist.
  const copilotOpen = learning && (await copilotOpenTo(session.id));
  const plan = plansOpen ? await activePlan(student.tutorId, { studentId: student.id }) : null;
  const planUrl = planHref(plan);

  const since = lessons.at(-1)?.createdAt ?? student.createdAt;
  // Extra homework sits in the list, but it is not a lesson.
  const taught = lessons.filter((l) => l.kind !== "practice").length;

  const header = (
    <header className="space-y-4">
      <Link href="/" aria-label="Back to students" className="-ml-3 grid h-11 w-11 place-items-center rounded-[var(--radius)]">
        <ChevronLeft />
      </Link>
      <div className="flex items-center gap-4">
        <Avatar name={student.name} size="lg" />
        <div className="min-w-0">
          <h1 className="t-display truncate">{student.name}</h1>
          <p className="t-small t-muted mt-1">
            {taught} {taught === 1 ? "lesson" : "lessons"} · since {DATE.format(new Date(since))}
          </p>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Link href={`/student/${student.id}/progress`} className="btn btn-primary btn-sm">
          Progress
        </Link>
        {planUrl && (
          <Link href={planUrl} className="btn btn-quiet btn-sm">
            Plan
          </Link>
        )}
        <GameStylePicker studentId={student.id} value={student.gameStyle} ownName={student.customStyle?.name} />
        {student.schedule?.enabled && student.schedule.pausedAt && (
          <span className="tag tag-warn min-h-9 px-3 t-small" title="Nothing will be made by the schedule until you resume.">
            Schedule paused
          </span>
        )}
        <span className="tag tag-quiet min-h-9 px-3 t-small">{student.recordingConsent ? "Both voices recorded" : "Tutor's voice only"}</span>
        {canScoreVoice() && mayScoreVoice(student) && (
          // The learner decides this on their own screen; the tutor only sees it.
          <span
            className="tag tag-quiet min-h-9 px-3 t-small"
            title="Asked on their homework screen the first time they say a line. Only they can switch it on or off."
          >
            {hasVoiceConsent(student) ? "Pronunciation checks on" : "Pronunciation checks not agreed"}
          </span>
        )}
      </div>
      {student.archivedAt && <ArchiveStudent studentId={student.id} studentName={student.name} archived />}
    </header>
  );

  if (!learning) {
    return (
      <div className="stack-lg">
        {header}
        <ClassicStudent student={student} session={session} lessons={lessons} />
      </div>
    );
  }

  const tab = readTab(query.tab);
  const page = readPage(query.page);
  const skill = typeof query.skill === "string" ? query.skill : undefined;

  return (
    <div className="stack-lg">
      <div className="space-y-6">
        {header}
        <StudentTabs studentId={student.id} current={tab} />
      </div>
      {/* Keyed on what is shown, so moving between sections shows the
          skeleton at once instead of the old section lingering. */}
      <Suspense key={`${tab}:${page}:${skill ?? ""}`} fallback={<TabSkeleton />}>
        {tab === "overview" && <OverviewTab student={student} lessons={lessons} copilotOpen={copilotOpen} />}
        {tab === "learning" && <LearningTab student={student} open={skill} />}
        {tab === "history" && <HistoryTab student={student} session={session} lessons={lessons} page={page} />}
        {tab === "profile" && <ProfileTab student={student} session={session} lessons={lessons} />}
      </Suspense>
    </div>
  );
}
