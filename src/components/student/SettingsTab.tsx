import { SectionNav } from "@/components/SectionNav";
import { ArchiveStudent } from "@/components/ArchiveStudent";
import { AvatarEditor } from "@/components/AvatarEditor";
import { FamilyLogin } from "@/components/FamilyLogin";
import { RecordingConsent } from "@/components/student/RecordingConsent";
import { LearningPanel } from "@/components/LearningPanel";
import { LessonTimesPanel } from "@/components/LessonTimesFields";
import { ProfilePanel } from "@/components/ProfilePanel";
import { SchedulePanel } from "@/components/SchedulePanel";
import { SuggestionsPanel } from "@/components/SuggestionsPanel";
import { IntelligencePanel } from "./IntelligencePanel";
import type { Session } from "@/lib/auth";
import { faceOf } from "@/lib/avatarLook";
import { styleFor } from "@/lib/gameStyles";
import { studentPhotosOpenTo } from "@/lib/tutorList";
import { hasParent } from "@/lib/profile";
import { scheduleView } from "@/lib/schedule";
import { nextPracticeInZone, whyNow } from "@/lib/scheduleControls";
import { getLearningPolicy, getTutor } from "@/lib/store";
import { suggestionsForTutor } from "@/lib/suggestions";
import type { Lesson, Student } from "@/lib/types";
import { queuedReview } from "@/lib/week";
import { PrivateLinks, TeachingDetails, changedNoteOf, savedGroupsOf } from "./shared";

/**
 * The student's settings (UI/UX V2, Student Settings), opened from the header
 * rather than as a fourth tab: who they are, how they are taught, when they
 * have lessons, what the app noticed, the family's way in, and archiving.
 * Every panel is the one the page already had, each saving on its own; only
 * where they sit is new. What continuous learning adds - the Smart Review
 * schedule and the suggested changes - shows only where it is open.
 */
export async function SettingsTab({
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
  const [tutor, groups, policy, photos] = await Promise.all([
    // The tutor's own teaching defaults, shown in this learner's empty boxes.
    getTutor(student.tutorId),
    savedGroupsOf(student),
    learning ? getLearningPolicy() : Promise.resolve(null),
    studentPhotosOpenTo(student.tutorId),
  ]);
  const archived = Boolean(student.archivedAt);
  // The two forms are keyed on what each saves, so saving one never resets the other.
  const programme = student.profile?.learning;
  const parentWish = student.profile?.parentWish;
  const about = { ...student.profile, learning: undefined, parentWish: undefined, changed: undefined };

  const reviews = lessons.filter((l) => l.review).map(queuedReview);
  const { schedule, reasons } = scheduleView(student.schedule, undefined, policy ?? undefined, reviews, student.profile?.learning?.approval);
  const nextView = nextPracticeInZone(schedule, lessons);
  const why = whyNow(schedule, lessons);

  const sections = [
    { id: "settings-profile", label: "Student profile" },
    { id: "settings-teaching", label: "Learning preferences" },
    { id: "settings-schedule", label: "Schedule" },
    { id: "suggestions", label: "Student intelligence" },
    { id: "settings-family", label: "Family access" },
    { id: "settings-lifecycle", label: "Privacy & lifecycle" },
  ];

  return (
    <div className="v2-settings">
      <SectionNav sections={sections} label="Settings sections" className="v2-settings-nav" />

      <div className="stack-lg min-w-0">
        <section id="settings-profile" aria-label="Student profile" className="v2-settings-section stack">
          {!archived && (
            <div className="card card-pad flex items-center gap-4">
              <AvatarEditor
                endpoint={`/api/students/${student.id}/avatar`}
                name={student.name}
                face={faceOf("student", student, photos)}
                photos={photos ? { needsConsent: true } : null}
                frameClass="avatar avatar-lg"
                label={`Change ${student.name}'s picture`}
              />
              <div className="min-w-0">
                <p className="font-semibold">Picture</p>
                <p className="t-small t-muted">
                  {photos
                    ? "An illustrated face, a photo with the family's permission, or initials."
                    : "An illustrated face or initials. Shown to you and the family."}
                </p>
              </div>
            </div>
          )}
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
        </section>

        <section id="settings-teaching" aria-label="Learning preferences" className="v2-settings-section stack-lg">
          <LearningPanel
            key={`programme:${JSON.stringify({ programme, parentWish })}`}
            studentId={student.id}
            learning={programme}
            parentWish={parentWish}
            adult={!hasParent(student)}
          />
          <TeachingDetails student={student} defaults={tutor?.teaching} />
        </section>

        <section id="settings-schedule" aria-label="Schedule" className="v2-settings-section stack-lg">
          {archived ? (
            <p className="note note-quiet">Archived: no lessons or Smart Reviews are planned while they are archived.</p>
          ) : (
            <>
              <LessonTimesPanel
                key={`times:${JSON.stringify(student.lessonTimes ?? null)}`}
                studentId={student.id}
                studentName={student.name}
                times={student.lessonTimes}
              />
              {learning && (
                <SchedulePanel
                  studentId={student.id}
                  studentName={student.name}
                  // The learner's own number, not the agency's clamp: saving an
                  // unrelated field must never write the limit into their record.
                  // The cap is shown as a note, and everything else is the schedule
                  // in force (mode, days, time).
                  schedule={{ ...schedule, maxPerWeek: student.schedule?.maxPerWeek ?? schedule.maxPerWeek }}
                  next={nextView?.text ?? null}
                  nextZone={nextView?.timezone}
                  nextNote={nextView ? null : why.text}
                  limitNote={reasons.find((r) => r.code === "cap")?.text ?? null}
                  groups={groups}
                />
              )}
            </>
          )}
        </section>

        {/* The Overview's count and the ranked suggestions link here. */}
        <section id="suggestions" aria-label="Student intelligence" className="v2-settings-section">
          <IntelligencePanel student={student} viewerId={session.id} lessons={lessons}>
            {learning && !archived && (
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
          </IntelligencePanel>
        </section>

        <section id="settings-family" aria-label="Family access" className="v2-settings-section stack-lg">
          <FamilyLogin studentId={student.id} studentName={student.name} username={student.login?.username} parent={hasParent(student)} />
          <PrivateLinks student={student} />
        </section>

        <section id="settings-lifecycle" aria-label="Privacy and lifecycle" className="v2-settings-section stack-lg">
          {!archived && (
            <RecordingConsent
              studentId={student.id}
              studentName={student.name}
              grantedBy={student.recordingConsent?.grantedBy}
              grantedAt={student.recordingConsent?.grantedAt}
            />
          )}
          {archived ? (
            <p className="note note-quiet">Archived. Bring {student.name} back with Restore at the top of the page.</p>
          ) : (
            <ArchiveStudent studentId={student.id} studentName={student.name} archived={false} groups={groups.map((g) => g.name)} />
          )}
        </section>
      </div>
    </div>
  );
}
