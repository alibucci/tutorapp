import { ArchiveStudent } from "@/components/ArchiveStudent";
import { FamilyLogin } from "@/components/FamilyLogin";
import { LearningPanel } from "@/components/LearningPanel";
import { LessonTimesPanel } from "@/components/LessonTimesFields";
import { ProfilePanel } from "@/components/ProfilePanel";
import { SuggestionsPanel } from "@/components/SuggestionsPanel";
import type { Session } from "@/lib/auth";
import { styleFor } from "@/lib/gameStyles";
import { hasParent } from "@/lib/profile";
import { getTutor } from "@/lib/store";
import { suggestionsForTutor } from "@/lib/suggestions";
import type { Lesson, Student } from "@/lib/types";
import { PrivateLinks, TeachingDetails, changedNoteOf, savedGroupsOf } from "./shared";

/**
 * What the tutor tells the app about the learner (F01 UX "Profile"): the
 * suggested changes first, since they are changes to this profile; then the
 * profile, the learning programme and the teaching override; beside them,
 * sign-in, private links and archiving.
 */
export async function ProfileTab({ student, session, lessons }: { student: Student; session: Session; lessons: Lesson[] }) {
  const [tutor, groups] = await Promise.all([
    // The tutor's own teaching defaults, shown in this learner's empty boxes.
    getTutor(student.tutorId),
    savedGroupsOf(student),
  ]);
  const archived = Boolean(student.archivedAt);
  // The two forms are keyed on what each saves, so saving one never resets the other.
  const programme = student.profile?.learning;
  const parentWish = student.profile?.parentWish;
  const about = { ...student.profile, learning: undefined, parentWish: undefined, changed: undefined };

  return (
    <div className="grid gap-10 lg:grid-cols-[minmax(0,1fr)_24rem] lg:items-start">
      <div className="stack-lg min-w-0">
        {!archived && (
          // The Overview's count links here.
          <div id="suggestions" className="scroll-mt-20">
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

        <LearningPanel
          key={`programme:${JSON.stringify({ programme, parentWish })}`}
          studentId={student.id}
          learning={programme}
          parentWish={parentWish}
          adult={!hasParent(student)}
        />

        <TeachingDetails student={student} defaults={tutor?.teaching} />
      </div>

      <div className="stack-lg min-w-0">
        {!archived && (
          <LessonTimesPanel
            key={`times:${JSON.stringify(student.lessonTimes ?? null)}`}
            studentId={student.id}
            studentName={student.name}
            times={student.lessonTimes}
          />
        )}

        <FamilyLogin studentId={student.id} studentName={student.name} username={student.login?.username} parent={hasParent(student)} />

        <PrivateLinks student={student} />

        {!archived && <ArchiveStudent studentId={student.id} studentName={student.name} archived={false} groups={groups.map((g) => g.name)} />}
      </div>
    </div>
  );
}
