import { ArchiveStudent } from "@/components/ArchiveStudent";
import { ChristianityPanel } from "@/components/ChristianityPanel";
import { ExtraHomework } from "@/components/ExtraHomework";
import { FamilyLogin } from "@/components/FamilyLogin";
import { IntroNoteButton } from "@/components/IntroNoteButton";
import { LearningPanel } from "@/components/LearningPanel";
import { ProfilePanel } from "@/components/ProfilePanel";
import { ReportsPanel } from "@/components/ReportsPanel";
import { SkillList } from "@/components/SkillList";
import type { Session } from "@/lib/auth";
import { PROGRAMME, christianityOpenTo, moduleOf } from "@/lib/christianity";
import { styleFor } from "@/lib/gameStyles";
import { withIds } from "@/lib/memory";
import { hasParent } from "@/lib/profile";
import { lessonsInWeek } from "@/lib/parentReport";
import { reportEvidence, reportIsStale } from "@/lib/reportApproval";
import { storyStatus } from "@/lib/programmes";
import { getTutor, listReports } from "@/lib/store";
import type { Lesson, Student } from "@/lib/types";
import { LessonRows, PrivateLinks, TeachingDetails, changedNoteOf, savedGroupsOf } from "./shared";

/**
 * The student page as it was before the tabs (F01-T10), for the tutors
 * continuous learning is not open to (LEARNING_TUTORS). Same sections, same
 * order, same words: nothing they relied on moves, and none of the memory
 * features - evidence, corrections, suggestions, Smart Review, the schedule -
 * is shown to them. Those were already behind the same switch.
 */
export async function ClassicStudent({ student, session, lessons }: { student: Student; session: Session; lessons: Lesson[] }) {
  const christianityOpen = await christianityOpenTo(session);
  const [groups, reports, tutor] = await Promise.all([
    savedGroupsOf(student),
    listReports(student.id),
    // The tutor's own teaching defaults, shown in this learner's empty boxes.
    getTutor(student.tutorId),
  ]);
  const christianity = moduleOf(student);
  const story = christianityOpen && !student.archivedAt ? await storyStatus(student) : null;
  const skills = withIds(student.skills);
  // The two forms are keyed on what each saves, so saving one never resets the other.
  const programme = student.profile?.learning;
  const parentWish = student.profile?.parentWish;
  const about = { ...student.profile, learning: undefined, parentWish: undefined, changed: undefined };
  // A note written from evidence that has moved since is stale (F16-T03).
  const staleReports = reports
    .filter((r) => reportIsStale(r, reportEvidence(lessonsInWeek(lessons, r.weekStart, r.weekEnd), student, r.weekEnd)))
    .map((r) => r.id);

  return (
    <div className="grid gap-10 lg:grid-cols-[minmax(0,1fr)_24rem] lg:items-start">
      <div className="stack-lg min-w-0">
        <ProfilePanel
          // Saved values in the key: a save from elsewhere starts the form again.
          // Not the learning programme's: saving that must not reset this form.
          key={`about:${JSON.stringify(about)}`}
          studentId={student.id}
          studentName={student.name}
          profile={student.profile}
          changedNote={changedNoteOf(student, session)}
          themeName={styleFor(student).name}
          ownTheme={student.gameStyle === "custom" && Boolean(student.customStyle)}
        />

        <LearningPanel
          key={`programme:${JSON.stringify({ programme, parentWish })}`}
          studentId={student.id}
          learning={programme}
          parentWish={parentWish}
          adult={!hasParent(student)}
        />

        <TeachingDetails student={student} defaults={tutor?.teaching} />

        <section className="space-y-3">
          <h2 className="t-title">Working on</h2>
          <SkillList skills={skills} correct={{ studentId: student.id, log: student.memoryLog, editable: !student.archivedAt }} />
        </section>

        {/* A child with no lessons yet has nothing to build from. This is how
            they get a starting point without waiting for the first lesson. */}
        {lessons.length === 0 && !student.archivedAt && <IntroNoteButton studentId={student.id} studentName={student.name} />}

        {lessons.length > 0 && (
          <section className="space-y-3">
            <h2 className="t-title">Lessons</h2>
            <LessonRows lessons={lessons} classic />
          </section>
        )}
      </div>

      <div className="stack-lg min-w-0">
        <FamilyLogin studentId={student.id} studentName={student.name} username={student.login?.username} parent={hasParent(student)} />

        {!student.archivedAt && <ExtraHomework studentId={student.id} studentName={student.name} />}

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

        {hasParent(student) && <ReportsPanel student={student} reports={reports} staleReports={staleReports} />}

        <PrivateLinks student={student} />

        {!student.archivedAt && (
          <ArchiveStudent studentId={student.id} studentName={student.name} archived={false} groups={groups.map((g) => g.name)} />
        )}
      </div>
    </div>
  );
}
