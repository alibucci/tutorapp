import Link from "next/link";
import { ShareLinks } from "@/components/ShareLinks";
import { TeachingForm } from "@/components/TeachingForm";
import { ChevronRight } from "@/components/ui";
import { listGroups } from "@/lib/store";
import { lessonKind, nextStep } from "@/lib/studentPage";
import { plansOpenTo } from "@/lib/tutorList";
import type { Session } from "@/lib/auth";
import { hasParent } from "@/lib/profile";
import type { Lesson, Student, TeachingPrefs } from "@/lib/types";

/**
 * Pieces the student page's tabs share (F01-T10), and the page as it was
 * before the tabs, for the tutors continuous learning is not open to.
 */

export const DATE = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short" });

/** Saved groups this child is in, so archiving and the schedule can say so. */
export async function savedGroupsOf(student: Student): Promise<{ id: string; name: string }[]> {
  if (!(await plansOpenTo(student.tutorId))) return [];
  return (await listGroups(student.tutorId))
    .filter((g) => !g.archivedAt && g.studentIds.includes(student.id))
    .map((g) => ({ id: g.id, name: g.name }));
}

/** "Last changed 3 Nov, by you." under the profile. */
export function changedNoteOf(student: Student, session: Session): string | undefined {
  const changed = student.profile?.changed;
  if (!changed) return undefined;
  const who = changed.by === session.id ? "you" : changed.by === student.tutorId ? "the tutor" : "the administrator";
  return `Last changed ${DATE.format(new Date(changed.at))}, by ${who}.`;
}

/** The row label the page had before the tabs, kept word for word for the classic page. */
function classicKind(lesson: Lesson): string {
  if (lesson.module || lesson.planCard?.storyId) return "Christianity";
  if (lesson.planCard?.characterId) return "Character Development";
  if (lesson.kind === "practice") return "extra homework";
  return lesson.mode === "classroom" ? "in the room" : "online";
}

/**
 * Lessons, extra homework and Smart Reviews as rows, each to its next step.
 * `classic`: the labels exactly as the page had them before the tabs.
 */
export function LessonRows({ lessons, classic = false }: { lessons: Lesson[]; classic?: boolean }) {
  return (
    <ul className="card rows">
      {lessons.map((lesson) => {
        const next = nextStep(lesson);
        return (
          <li key={lesson.id}>
            <Link href={next.href} className="row row-link py-3.5">
              <span className="min-w-0 flex-1">
                <span className="block truncate font-semibold">{lesson.title}</span>
                <span className="block t-small t-muted">
                  {DATE.format(new Date(lesson.createdAt))} · {classic ? classicKind(lesson) : lessonKind(lesson)}
                </span>
              </span>
              <span className={`shrink-0 t-small font-semibold ${next.tone}`}>{next.text}</span>
              <span className="t-muted">
                <ChevronRight />
              </span>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

/**
 * Shown while a tab's content is on its way: the shape of what is coming,
 * and words for a screen reader, so the page never looks finished and empty.
 */
export function TabSkeleton() {
  return (
    <div role="status" aria-live="polite" className="stack-sm" aria-busy="true">
      <span className="sr-only">Loading…</span>
      <div aria-hidden className="card h-24 animate-pulse bg-sunken" />
      <div aria-hidden className="card h-40 animate-pulse bg-sunken" />
      <div aria-hidden className="card h-24 animate-pulse bg-sunken" />
    </div>
  );
}

/**
 * A part of the page that could not be worked out. Honest: it says so and
 * that nothing was lost, and shows no figures in its place.
 */
export function Unavailable({ what }: { what: string }) {
  return (
    <p role="alert" className="note note-warn">
      {what} could not be worked out just now. Nothing is lost: the lessons and results are kept. Reload the page to try again.
    </p>
  );
}

/**
 * Runs a reading of the learner's data; on a failure logs it (no personal
 * data in the line) and gives null, so one broken record hides one section,
 * not the whole page.
 */
export function safely<T>(label: string, studentId: string, read: () => T): T | null {
  try {
    return read();
  } catch (e) {
    console.error(`[student page] ${label} failed for ${studentId}:`, e instanceof Error ? e.message : e);
    return null;
  }
}

/** The per-learner teaching override, folded away: most learners keep the tutor's defaults. */
export function TeachingDetails({ student, defaults }: { student: Student; defaults?: TeachingPrefs }) {
  return (
    <details className="card group">
      <summary className="flex cursor-pointer items-center justify-between gap-4 p-4 font-semibold">
        Teaching for this learner
        <span className="t-small t-muted font-normal group-open:hidden">{student.teaching ? "Changed" : "Your defaults"}</span>
      </summary>
      <div className="border-t border-line p-4">
        <TeachingForm
          key={JSON.stringify(student.teaching ?? {})}
          scope="learner"
          endpoint={`/api/students/${student.id}/teaching`}
          saved={student.teaching}
          defaults={defaults}
        />
      </div>
    </details>
  );
}

/** The private links, folded away: they open the child's pages without a password. */
export function PrivateLinks({ student }: { student: Student }) {
  return (
    <details className="card group">
      <summary className="flex cursor-pointer items-center justify-between gap-4 p-4 font-semibold">
        Private links, no password
        <span className="t-small t-muted font-normal group-open:hidden">Show</span>
      </summary>
      <div className="border-t border-line p-4">
        <ShareLinks student={student} parent={hasParent(student)} />
      </div>
    </details>
  );
}
