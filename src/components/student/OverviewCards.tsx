import Link from "next/link";
import { homeworkDone } from "@/lib/homework";
import { GOALS, hasParent } from "@/lib/profile";
import { tabHref } from "@/lib/studentPage";
import type { Lesson, ParentReport, Student } from "@/lib/types";
import { DATE } from "./shared";

/**
 * The Overview's side cards (UI/UX V2, Student Profile): the weekly note, the
 * latest homework and the current learning goal. Each shows only what is
 * recorded - no made-up picture, score or status - and opens the place where
 * the real work is done: approving a note stays in Materials, the homework
 * opens exactly as the learner sees it.
 */

/** What the side column needs to know about the learner's open plan. */
export type PlanSummary = { href: string; goal?: string; taught: number; total: number };

const DAY_MONTH = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short" });

/** "1 – 7 Dec", or "29 Nov – 5 Dec" across a month. */
function weekRange(start: string, end: string): string {
  const a = new Date(start);
  const b = new Date(end);
  return a.getMonth() === b.getMonth() ? `${a.getDate()} – ${DAY_MONTH.format(b)}` : `${DAY_MONTH.format(a)} – ${DAY_MONTH.format(b)}`;
}

/** Where a note stands, in the app's colours: approval is visibility in the app, never a send (D42). */
function noteState(r: ParentReport): { text: string; tone: string } {
  if (r.rejectedAt) return { text: "Turned down", tone: "v2-state-quiet" };
  if (r.approvedAt) return { text: "Approved", tone: "v2-state-done" };
  return { text: "Waiting for you", tone: "v2-state-warn" };
}

/** The newest weekly note for the parents: its week, where it stands, its first line. */
export function WeeklyNoteCard({ student, reports }: { student: Student; reports: ParentReport[] }) {
  if (!hasParent(student)) return null;
  // Newest week first (store.ts listReports).
  const note = reports[0];
  const state = note && noteState(note);
  return (
    <section className="card card-pad stack-sm" aria-labelledby="weekly-note">
      <div className="flex items-baseline justify-between gap-3">
        <h2 id="weekly-note" className="font-semibold">
          Weekly note
        </h2>
        {state && <span className={`v2-state ${state.tone}`}>{state.text}</span>}
      </div>
      {note ? (
        <>
          <p className="t-caption t-muted">
            Week of {weekRange(note.weekStart, note.weekEnd)} · {note.lessonIds.length}{" "}
            {note.lessonIds.length === 1 ? "lesson" : "lessons"}
          </p>
          {note.body.trajectory && <p className="t-small v2-clamp-3">{note.body.trajectory}</p>}
          <Link href={`${tabHref(student.id, "materials")}#report-${note.id}`} className="btn btn-quiet btn-sm self-start">
            {state?.text === "Waiting for you" ? "Read and approve" : "Open"}
          </Link>
        </>
      ) : (
        <p className="t-small t-muted">
          No note yet. A draft is written from the week&rsquo;s lessons in{" "}
          <Link href={tabHref(student.id, "materials")} className="underline">
            Materials
          </Link>
          ; nothing reaches the parents until you approve it.
        </p>
      )}
    </section>
  );
}

/**
 * The latest homework sent, with its picture where it has one and a way to
 * open it as the learner sees it. A lesson whose homework is ready but not
 * sent is named as such.
 */
export function HomeworkCard({ student, lessons }: { student: Student; lessons: Lesson[] }) {
  // Lessons come newest first (store.ts listLessons).
  const sent = lessons.find((l) => l.homework?.sentAt);
  // Newer than the last one sent and still waiting to go: named first.
  const pending = lessons.find((l) => l.summary && !l.homework?.sentAt && l.kind !== "intro");
  const waiting = pending && (!sent || lessons.indexOf(pending) < lessons.indexOf(sent)) ? pending : undefined;
  const hw = sent?.homework;
  const done = homeworkDone(hw);
  const games = hw?.exercises?.length ?? 0;
  const viewable = Boolean(hw && (hw.imageFile || games > 0));
  return (
    <section className="card card-pad stack-sm" aria-labelledby="homework-card">
      <div className="flex items-baseline justify-between gap-3">
        <h2 id="homework-card" className="font-semibold">
          Homework
        </h2>
        {sent && <span className={`v2-state ${done ? "v2-state-done" : "v2-state-info"}`}>{done ? "Done" : "Sent"}</span>}
      </div>
      {waiting && (
        <p className="t-small">
          <span className="v2-state v2-state-warn">Not sent yet</span>{" "}
          <Link href={`/lesson/${waiting.id}/review#homework`} className="underline">
            {waiting.title}
          </Link>
        </p>
      )}
      {sent && hw ? (
        <>
          {hw.imageFile && (
            // eslint-disable-next-line @next/next/no-img-element -- the tutor-only homework image route, sized by CSS
            <img
              src={`/api/lessons/${sent.id}/homework/image?f=${encodeURIComponent(hw.imageFile)}`}
              alt={`The picture in “${sent.title}”`}
              className="v2-hw-thumb"
              loading="lazy"
            />
          )}
          <p className="t-small">
            <Link href={`/lesson/${sent.id}/review`} className="font-semibold underline-offset-2 hover:underline">
              {sent.title}
            </Link>
          </p>
          <p className="t-caption t-muted">
            Sent {DATE.format(new Date(hw.sentAt!))}
            {games > 0 && ` · ${games} ${games === 1 ? "game" : "games"}`}
            {hw.imageFile && " · a picture"}
          </p>
          {viewable && (
            <a href={`/s/${student.studentKey}/quest/${sent.id}`} target="_blank" rel="noopener" className="btn btn-quiet btn-sm self-start">
              Preview homework
            </a>
          )}
          {viewable && <p className="t-caption t-muted">Opens it as {student.name} sees it now. Nothing you tap there is saved.</p>}
        </>
      ) : (
        !waiting && <p className="t-small t-muted">No homework sent yet. It goes out after a lesson is reviewed.</p>
      )}
    </section>
  );
}

/**
 * The current learning goal: the plan's goal and how many of its lessons
 * were taught (lessons given, not mastery), the goal and objectives the tutor
 * set, and what the last lesson covered.
 */
export function GoalCard({ student, plan, lastSummary }: { student: Student; plan?: PlanSummary | null; lastSummary?: Lesson }) {
  const goal = GOALS.find((g) => g.id === student.profile?.goal)?.label;
  const objectives = student.profile?.learning?.objectives;
  const covered = lastSummary?.summary?.covered ?? [];
  const empty = !plan && !goal && !objectives && !covered.length;
  return (
    <section className="card card-pad stack-sm" aria-labelledby="learning-goal">
      <h2 id="learning-goal" className="font-semibold">
        Current learning goal
      </h2>
      {empty ? (
        <p className="t-small t-muted">
          No goal or objectives yet.{" "}
          <Link href={tabHref(student.id, "settings")} className="underline">
            Add them in Settings
          </Link>{" "}
          when you know them; everything works without.
        </p>
      ) : (
        <>
          {plan?.goal && <p className="t-small">{plan.goal}</p>}
          {!plan?.goal && objectives && <p className="t-small whitespace-pre-line break-words v2-clamp-3">{objectives}</p>}
          {plan && (
            <p className="t-caption t-muted">
              <Link href={plan.href} className="underline">
                Plan
              </Link>{" "}
              · {plan.taught} of {plan.total} {plan.total === 1 ? "lesson" : "lessons"} taught
            </p>
          )}
          {goal && <p className="t-caption t-muted">Goal: {goal}</p>}
          {covered.length > 0 && lastSummary && (
            <p className="t-caption t-muted">
              Last lesson covered {covered.join(" · ")} ({DATE.format(new Date(lastSummary.createdAt))})
            </p>
          )}
        </>
      )}
    </section>
  );
}
