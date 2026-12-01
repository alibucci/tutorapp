import Link from "next/link";
import { ChristianityPanel } from "@/components/ChristianityPanel";
import { ExtraHomework } from "@/components/ExtraHomework";
import { PROGRAMME, christianityOpenTo, moduleOf } from "@/lib/christianity";
import { storyStatus } from "@/lib/programmes";
import { canScoreVoice } from "@/lib/pronounce";
import { hasVoiceConsent, mayScoreVoice } from "@/lib/voice";
import { notFound } from "next/navigation";
import { ArchiveStudent } from "@/components/ArchiveStudent";
import { FamilyLogin } from "@/components/FamilyLogin";
import { IntroNoteButton } from "@/components/IntroNoteButton";
import { LearningPanel } from "@/components/LearningPanel";
import { TeachingForm } from "@/components/TeachingForm";
import { ProfilePanel } from "@/components/ProfilePanel";
import { styleFor } from "@/lib/gameStyles";
import { hasParent } from "@/lib/profile";
import { GameStylePicker } from "@/components/GameStylePicker";
import { ReportsPanel } from "@/components/ReportsPanel";
import { ShareLinks } from "@/components/ShareLinks";
import { SkillList } from "@/components/SkillList";
import { Avatar, ChevronLeft, ChevronRight } from "@/components/ui";
import { studentFor } from "@/lib/access";
import { homeworkDone } from "@/lib/homework";
import { getLearningPolicy, getTutor, listGroups, listLessons, listReports } from "@/lib/store";
import { learningOpenTo, plansOpenTo } from "@/lib/tutorList";
import { withIds } from "@/lib/memory";
import { SkillTidy } from "@/components/SkillTidy";
import { SuggestionsPanel } from "@/components/SuggestionsPanel";
import { suggestionsForTutor } from "@/lib/suggestions";
import { SmartReviewPanel } from "@/components/SmartReviewPanel";
import { reviewState } from "@/lib/review";
import { scheduleView } from "@/lib/schedule";
import { learningOverview } from "@/lib/overview";
import { LearningOverviewCard } from "@/components/LearningOverviewCard";
import { SchedulePanel } from "@/components/SchedulePanel";
import { memoryForTutor } from "@/lib/learningMemory";
import type { Lesson, Student } from "@/lib/types";

export const dynamic = "force-dynamic";

/**
 * Strengths, needs and what moved this month, in one line from the rules
 * (learningMemory.ts). Nothing when there is nothing to say: no evidence is
 * not a weakness.
 */
function memorySummary(student: Student): string {
  const m = memoryForTutor(student);
  const up = m.movement.filter((x) => x.direction === "up").map((x) => x.topic);
  const down = m.movement.filter((x) => x.direction === "down").map((x) => x.topic);
  return [
    m.strengths.length ? `Strengths: ${m.strengths.join(", ")}` : "",
    m.needs.length ? `Needs practice: ${m.needs.join(", ")}` : "",
    up.length ? `Moved up this month: ${up.join(", ")}` : "",
    down.length ? `Slipped this month: ${down.join(", ")}` : "",
  ]
    .filter(Boolean)
    .join(" · ");
}

export default async function StudentPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const found = await studentFor(id);
  if (!found) notFound();
  const { student, session } = found;
  const christianityOpen = await christianityOpenTo(session);
  // Saved groups this child is in, so archiving can say it takes them out.
  const myGroups = (await plansOpenTo(student.tutorId))
    ? (await listGroups(student.tutorId))
        .filter((g) => !g.archivedAt && g.studentIds.includes(student.id))
        .map((g) => ({ id: g.id, name: g.name }))
    : [];
  const inGroups = myGroups.map((g) => g.name);
  const christianity = moduleOf(student);
  // The learner's memory, for the tutors continuous learning is open to.
  const learning = await learningOpenTo(student.tutorId);
  const skills = withIds(student.skills);
  const summary = learning ? memorySummary(student) : "";
  const policy = await getLearningPolicy();
  const { schedule, next: nextAt } = scheduleView(student.schedule, undefined, policy);
  const story = christianityOpen && !student.archivedAt ? await storyStatus(student) : null;

  const [lessons, reports, tutor] = await Promise.all([
    listLessons(id),
    listReports(id),
    // The tutor's own teaching defaults, shown in this learner's empty boxes.
    getTutor(student.tutorId),
  ]);

  const since = lessons.at(-1)?.createdAt ?? student.createdAt;
  // Extra homework sits in the list, but it is not a lesson.
  const taught = lessons.filter((l) => l.kind !== "practice").length;
  // Only the owning tutor and the administrator can save a profile.
  const changed = student.profile?.changed;
  const changedNote = changed
    ? `Last changed ${DATE.format(new Date(changed.at))}, by ${
        changed.by === session.id ? "you" : changed.by === student.tutorId ? "the tutor" : "the administrator"
      }.`
    : undefined;
  // The two forms are keyed on what each saves, so saving one never resets the other.
  const programme = student.profile?.learning;
  const parentWish = student.profile?.parentWish;
  const about = { ...student.profile, learning: undefined, parentWish: undefined, changed: undefined };

  return (
    <div className="stack-lg">
      <header className="space-y-4">
        <Link
          href="/"
          aria-label="Back to students"
          className="-ml-3 grid h-11 w-11 place-items-center rounded-[var(--radius)]"
        >
          <ChevronLeft />
        </Link>
        <div className="flex items-center gap-4">
          <Avatar name={student.name} size="lg" />
          <div className="min-w-0">
            <h1 className="t-display truncate">{student.name}</h1>
            <p className="t-small t-muted mt-1">
              {taught} {taught === 1 ? "lesson" : "lessons"} · since{" "}
              {DATE.format(new Date(since))}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link href={`/student/${student.id}/progress`} className="btn btn-primary btn-sm">
            Progress
          </Link>
          <GameStylePicker studentId={student.id} value={student.gameStyle} ownName={student.customStyle?.name} />
          <span className="tag tag-quiet min-h-9 px-3 t-small">
            {student.recordingConsent ? "Both voices recorded" : "Tutor's voice only"}
          </span>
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
        {student.archivedAt && (
          <ArchiveStudent studentId={student.id} studentName={student.name} archived />
        )}
      </header>

      <div className="grid gap-10 lg:grid-cols-[minmax(0,1fr)_24rem] lg:items-start">
      <div className="stack-lg min-w-0">
      <ProfilePanel
        // Saved values in the key: a save from elsewhere starts the form again.
        // Not the learning programme's: saving that must not reset this form.
        key={JSON.stringify(about)}
        studentId={student.id}
        studentName={student.name}
        profile={student.profile}
        changedNote={changedNote}
        themeName={styleFor(student).name}
        ownTheme={student.gameStyle === "custom" && Boolean(student.customStyle)}
      />

      <LearningPanel
        key={JSON.stringify({ programme, parentWish })}
        studentId={student.id}
        learning={programme}
        parentWish={parentWish}
        adult={!hasParent(student)}
      />

      <details className="card group">
        <summary className="flex cursor-pointer items-center justify-between gap-4 p-4 font-semibold">
          Teaching for this learner
          <span className="t-small t-muted font-normal group-open:hidden">
            {student.teaching ? "Changed" : "Your defaults"}
          </span>
        </summary>
        <div className="border-t border-line p-4">
          <TeachingForm
            key={JSON.stringify(student.teaching ?? {})}
            scope="learner"
            endpoint={`/api/students/${student.id}/teaching`}
            saved={student.teaching}
            defaults={tutor?.teaching}
          />
        </div>
      </details>

      <section className="space-y-3">
        <h2 className="t-title">Working on</h2>
        {summary && <p className="t-small t-muted">{summary}</p>}
        <SkillList
          skills={skills}
          memory={learning}
          correct={{ studentId: student.id, log: student.memoryLog, editable: !student.archivedAt }}
        />
        {learning && skills.length > 1 && !student.archivedAt && <SkillTidy studentId={student.id} skills={skills} />}
      </section>

      {learning && !student.archivedAt && (
        <SuggestionsPanel
          studentId={student.id}
          {...suggestionsForTutor(student)}
          // Only the titles the suggestions point at go to the browser.
          lessons={Object.fromEntries(
            lessons
              .filter((l) => student.suggestions?.some((s) => s.evidence.some((e) => e.lessonId === l.id)))
              .map((l) => [l.id, l.title]),
          )}
        />
      )}

      {learning && !student.archivedAt && (
        <LearningOverviewCard studentId={student.id} overview={learningOverview(student, lessons, undefined, policy)} brief={student.brief} />
      )}

      {/* A child with no lessons yet has nothing to build from. This is how
          they get a starting point without waiting for the first lesson. */}
      {lessons.length === 0 && !student.archivedAt && (
        <IntroNoteButton studentId={student.id} studentName={student.name} />
      )}

      {lessons.length > 0 && (
        <section className="space-y-3">
          <h2 className="t-title">Lessons</h2>
          <ul className="card rows">
            {lessons.map((lesson) => {
              const next = nextStep(lesson);
              return (
                <li key={lesson.id}>
                  <Link
                    href={next.href}
                    className="row row-link py-3.5"
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-semibold">{lesson.title}</span>
                      <span className="block t-small t-muted">
                        {DATE.format(new Date(lesson.createdAt))} ·{" "}
                        {lesson.module
                          ? "Christianity"
                          : lesson.kind === "practice"
                          ? "extra homework"
                          : lesson.mode === "classroom"
                            ? "in the room"
                            : "online"}
                      </span>
                    </span>
                    <span className={`shrink-0 t-small font-semibold ${next.tone}`}>
                      {next.text}
                    </span>
                    <span className="t-muted">
                      <ChevronRight />
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      </div>

      <div className="stack-lg min-w-0">
      <FamilyLogin
        studentId={student.id}
        studentName={student.name}
        username={student.login?.username}
        parent={hasParent(student)}
      />

      {learning && !student.archivedAt && (
        <SchedulePanel
          studentId={student.id}
          studentName={student.name}
          schedule={schedule}
          next={nextAt}
          groups={myGroups}
        />
      )}

      {learning && !student.archivedAt && (
        <SmartReviewPanel
          studentId={student.id}
          studentName={student.name}
          skills={skills.map((s) => ({ id: s.id!, topic: s.topic }))}
          recent={lessons
            .filter((l) => l.review)
            .slice(0, 4)
            .map((l) => ({ id: l.id, title: l.title, ...reviewState(l) }))}
        />
      )}

      {!student.archivedAt && (
        <ExtraHomework
          studentId={student.id}
          studentName={student.name}
        />
      )}

      {christianityOpen && !student.archivedAt && (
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


      {hasParent(student) && <ReportsPanel student={student} reports={reports} />}

      <details className="card group">
        <summary className="flex cursor-pointer items-center justify-between gap-4 p-4 font-semibold">
          Private links, no password
          <span className="t-small t-muted font-normal group-open:hidden">Show</span>
        </summary>
        <div className="border-t border-line p-4">
          <ShareLinks student={student} parent={hasParent(student)} />
        </div>
      </details>

      {!student.archivedAt && (
        <ArchiveStudent studentId={student.id} studentName={student.name} archived={false} groups={inGroups} />
      )}
      </div>
      </div>
    </div>
  );
}

const DATE = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short" });

/** What this lesson is still waiting for, in the app's colours. */
function nextStep(lesson: Lesson): { text: string; tone: string; href: string } {
  const base = `/lesson/${lesson.id}`;
  if (homeworkDone(lesson.homework)) {
    return { text: "Homework done", tone: "text-live", href: `${base}/review` };
  }
  if (lesson.homework?.sentAt) return { text: "Homework sent", tone: "t-muted", href: `${base}/review` };
  if (lesson.kind === "practice") return { text: "Send homework", tone: "text-warn", href: `${base}/review#homework` };
  if (lesson.summary) return { text: "Send homework", tone: "text-warn", href: `${base}/review#homework` };
  if (lesson.debrief.length) return { text: "Review", tone: "text-warn", href: `${base}/review` };
  // A note about the child has no lesson to record, only the questions.
  if (lesson.kind === "intro") return { text: "Record note", tone: "text-warn", href: `${base}/debrief` };
  // Not recorded, or interrupted: back to the recorder. Ended without a
  // debrief: straight to the debrief.
  if (!lesson.endedAt) {
    return { text: lesson.startedAt ? "Finish lesson" : "Not recorded", tone: "text-warn", href: base };
  }
  return { text: "Debrief", tone: "text-warn", href: `${base}/debrief` };
}
