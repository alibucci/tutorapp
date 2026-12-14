import Link from "next/link";
import { AvatarEditor } from "@/components/AvatarEditor";
import { faceOf } from "@/lib/avatarLook";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ArchiveStudent } from "@/components/ArchiveStudent";
import { TutorBillingNote } from "@/components/billing/TutorBillingNote";
import { GameStylePicker } from "@/components/GameStylePicker";
import { ClassicOverview } from "@/components/student/ClassicOverview";
import { MaterialsTab } from "@/components/student/MaterialsTab";
import { OverviewTab } from "@/components/student/OverviewTab";
import { ProgressTab } from "@/components/student/ProgressTab";
import { SettingsTab } from "@/components/student/SettingsTab";
import { StudentTabs } from "@/components/student/StudentTabs";
import { DATE, TabSkeleton } from "@/components/student/shared";
import { Avatar } from "@/components/ui";
import { studentFor } from "@/lib/access";
import { lessonTimesText } from "@/lib/lessonTimes";
import { activePlan } from "@/lib/plans";
import { canScoreVoice } from "@/lib/pronounce";
import { listLessons } from "@/lib/store";
import { planHref, readTab, tabHref } from "@/lib/studentPage";
import { learningCoreOpenTo, learningOpenTo, plansOpenTo, copilotOpenTo, studentPhotosOpenTo } from "@/lib/tutorList";
import { CopilotLauncher } from "@/components/copilot/CopilotLauncher";
import { hasVoiceConsent, mayScoreVoice } from "@/lib/voice";

export const dynamic = "force-dynamic";

/**
 * One student, for their tutor (UI/UX V2): a header with who they are and the
 * lesson to start, three tabs - Overview, Progress, Materials - each at its
 * own address (?tab=...), and the settings, opened from the header. Every
 * tutor gets this shape; what continuous learning adds (evidence and
 * corrections, suggestions, Smart Review) shows only where it is open
 * (LEARNING_TUTORS), as before.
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
  const [lessons, learning, pilot, query, photos] = await Promise.all([
    listLessons(id),
    learningCoreOpenTo(student.tutorId),
    // The pilot report stays with the pilot (FF-009): learning itself does not.
    learningOpenTo(student.tutorId),
    searchParams,
    studentPhotosOpenTo(student.tutorId),
  ]);
  // The child's open plan, for the one link out of this page that the tabs
  // do not cover (F14-T02: profile, evidence, states, plans, history).
  const plansOpen = learning && (await plansOpenTo(session.id));
  // Only link the copilot when its pilot is open for this tutor: otherwise the
  // deep link would be a page that does not exist.
  const copilotOpen = learning && (await copilotOpenTo(session.id));
  const plan = plansOpen ? await activePlan(student.tutorId, { studentId: student.id }) : null;
  const planUrl = planHref(plan);
  // For the Overview's goal card: the plan's goal, and its lessons taught -
  // lessons given, not mastery. A card moved to another plan is not counted.
  const planSummary =
    plan && planUrl
      ? {
          href: planUrl,
          goal: plan.goals?.find((g) => !g.retiredAt)?.text,
          taught: plan.cards.filter((c) => c.status === "done").length,
          total: plan.cards.filter((c) => c.status !== "moved").length,
        }
      : null;

  const since = lessons.at(-1)?.createdAt ?? student.createdAt;
  // Extra homework sits in the list, but it is not a lesson.
  const taught = lessons.filter((l) => l.kind !== "practice").length;
  const archived = Boolean(student.archivedAt);
  const first = student.name.trim().split(/\s+/)[0];
  const meta = [
    student.profile?.level,
    student.profile?.age ? `${student.profile.age} years` : undefined,
    `${taught} ${taught === 1 ? "lesson" : "lessons"}`,
    `since ${DATE.format(new Date(since))}`,
    student.lessonTimes && lessonTimesText(student.lessonTimes),
  ].filter(Boolean);

  const tab = readTab(query.tab);
  const skill = typeof query.skill === "string" ? query.skill : undefined;

  return (
    <div className="stack-lg">
      <div className="space-y-6">
        <header className="v2-student-head">
          <div className="v2-student-id">
            {student.archivedAt ? (
              <Avatar name={student.name} size="lg" face={faceOf("student", student, photos)} />
            ) : (
              <AvatarEditor
                endpoint={`/api/students/${student.id}/avatar`}
                name={student.name}
                face={faceOf("student", student, photos)}
                photos={photos ? { needsConsent: true } : null}
                frameClass="avatar avatar-lg"
                label={`Change ${student.name}'s picture`}
              />
            )}
            <div className="min-w-0 flex-1 v2-student-name">
              <h1 className="t-display truncate">{student.name}</h1>
              <p className="t-small t-muted mt-1">{meta.join(" · ")}</p>
            </div>
            <div className="v2-student-actions">
              <GameStylePicker studentId={student.id} value={student.gameStyle} ownName={student.customStyle?.name} />
              {planUrl && (
                <Link href={planUrl} className="btn btn-ghost">
                  Plan
                </Link>
              )}
              {!archived && (
                <Link href={`/lesson/new?student=${encodeURIComponent(student.id)}`} className="btn btn-primary">
                  Start a lesson with {first}
                </Link>
              )}
              <Link
                href={tabHref(student.id, "settings")}
                className="btn btn-ghost v2-icon-btn"
                aria-current={tab === "settings" ? "page" : undefined}
                aria-label={`${first}’s settings`}
                title={`${first}’s settings`}
              >
                <GearIcon />
              </Link>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {student.schedule?.enabled && student.schedule.pausedAt && (
              <span className="tag tag-warn t-small" title="Nothing will be made by the schedule until you resume.">
                Schedule paused
              </span>
            )}
            <span className="tag tag-quiet t-small">{student.recordingConsent ? "Both voices recorded" : "Tutor's voice only"}</span>
            {canScoreVoice() && mayScoreVoice(student) && (
              // The learner decides this on their own screen; the tutor only sees it.
              <span
                className="tag tag-quiet t-small"
                title="Asked on their homework screen the first time they say a line. Only they can switch it on or off."
              >
                {hasVoiceConsent(student) ? "Pronunciation checks on" : "Pronunciation checks not agreed"}
              </span>
            )}
          </div>
          {archived && <ArchiveStudent studentId={student.id} studentName={student.name} archived />}
        </header>
        {/* E2: a pilot learner's trial, for the tutor; nothing for anyone else. */}
        {!archived && <TutorBillingNote studentId={student.id} />}
        {tab === "settings" ? (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="t-title">Settings</h2>
            <Link href={tabHref(student.id, "overview")} className="t-small underline">
              Back to {first}&rsquo;s overview
            </Link>
          </div>
        ) : (
          <StudentTabs studentId={student.id} current={tab} />
        )}
      </div>
      {/* Keyed on what is shown, so moving between sections shows the
          skeleton at once instead of the old section lingering. */}
      <Suspense key={`${tab}:${skill ?? ""}`} fallback={<TabSkeleton />}>
        {tab === "overview" &&
          (learning ? (
            <OverviewTab
              student={student}
              lessons={lessons}
              copilotOpen={copilotOpen}
              plan={planSummary}
              plansOpen={Boolean(plansOpen)}
              pilot={pilot}
            />
          ) : (
            <ClassicOverview student={student} lessons={lessons} />
          ))}
        {tab === "progress" && <ProgressTab student={student} lessons={lessons} learning={learning} open={skill} />}
        {tab === "materials" && <MaterialsTab student={student} session={session} lessons={lessons} learning={learning} />}
        {tab === "settings" && <SettingsTab student={student} session={session} lessons={lessons} learning={learning} />}
      </Suspense>
      {/* UI/UX V2: the copilot beside this student's page, in a side panel. */}
      {copilotOpen && !archived && <CopilotLauncher studentId={student.id} name={student.name} />}
    </div>
  );
}

function GearIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <circle cx="12" cy="12" r="3" />
      <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
    </svg>
  );
}
