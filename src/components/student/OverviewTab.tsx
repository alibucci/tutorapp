import Link from "next/link";
import { IntroNoteButton } from "@/components/IntroNoteButton";
import { LearningOverviewCard } from "@/components/LearningOverviewCard";
import { RankedSuggestionList } from "@/components/student/RankedSuggestionList";
import { MISSED_DAYS, analyseLearner, forTutor, type LearnerAnalytics } from "@/lib/learningOutputs";
import { memoryForTutor } from "@/lib/learningMemory";
import { pickForReview } from "@/lib/memory";
import { learningOverview } from "@/lib/overview";
import { getLearningPolicy, listReports } from "@/lib/store";
import { insightLevel, recentObservations, suggestedNext, tabHref } from "@/lib/studentPage";
import { rankSuggestions, type RankedSuggestions } from "@/lib/suggestionRanking";
import { suggestionsForTutor } from "@/lib/suggestions";
import type { Lesson, Student } from "@/lib/types";
import { FirstSteps } from "./FirstSteps";
import { GoalCard, HomeworkCard, WeeklyNoteCard, type PlanSummary } from "./OverviewCards";
import { DATE, LessonRows, Unavailable, safely } from "./shared";

/** Lessons shown on the Overview; the rest are a tap away in Materials. */
const RECENT = 5;

/**
 * The student at a glance (F01 UX "Overview", UI/UX V2): what to do next,
 * what the lessons show, the newest lessons, observations and the last
 * month's practice; beside them the weekly note, the latest homework and the
 * current learning goal. Concise; every topic links to
 * its evidence on the Progress tab, so a reason is always one tap away.
 *
 * Three kinds of line, kept visibly apart:
 * - suggestions (tinted card, "Suggested"): the app's idea, the tutor decides;
 * - readings (the evidence rules): with "why" behind each topic;
 * - facts: what the tutor typed, what was recorded, when.
 */
export async function OverviewTab({
  student,
  lessons,
  copilotOpen = false,
  plan,
  plansOpen = false,
  pilot = false,
}: {
  student: Student;
  lessons: Lesson[];
  copilotOpen?: boolean;
  /** The learner's own open plan, where plans are open to the tutor. */
  plan?: PlanSummary | null;
  /** Learning plans are open to this tutor: a new student is offered one. */
  plansOpen?: boolean;
  /** On the learning pilot: the pilot report is linked (FF-009 keeps it there). */
  pilot?: boolean;
}) {
  const [policy, reports] = await Promise.all([getLearningPolicy(), listReports(student.id)]);
  const archived = Boolean(student.archivedAt);
  const analytics = safely("analytics", student.id, () => forTutor(analyseLearner(student, lessons)));
  const memory = safely("memory", student.id, () => memoryForTutor(student));
  const overview = safely("overview", student.id, () => learningOverview(student, lessons, undefined, policy));
  const picks = safely("picks", student.id, () =>
    pickForReview(student.skills, { minutes: 15 }).map((p) => ({ skillId: p.skill.id!, topic: p.skill.topic, why: p.why })),
  );
  const steps = suggestedNext({ studentId: student.id, archived, lessons, waiting: overview?.waiting ?? [], picks: picks ?? [] });
  // F14-T03 / D44: the same queues as before, ranked by urgency and evidence
  // strength, each with its reason, source and uncertainty. Stale and dismissed
  // ones stay in the settings, counted here, never repeated as new.
  const ranked = rankSuggestions({
    studentId: student.id,
    queue: archived ? { pending: [], dismissed: [] } : suggestionsForTutor(student),
    steps,
    copilotOpen,
    limit: 5,
  });
  // Only the titles the ranked suggestions point at go to the browser.
  const suggestionLessons = Object.fromEntries(
    lessons
      .filter((l) => student.suggestions?.some((s) => s.evidence.some((e) => e.lessonId === l.id)))
      .map((l) => [l.id, l.title]),
  );
  const lastSummary = lessons.find((l) => l.summary && l.kind !== "practice");

  return (
    <div className="grid gap-10 lg:grid-cols-[minmax(0,1fr)_24rem] lg:items-start">
      <div className="stack-lg min-w-0">
        {lessons.length === 0 && !archived && <FirstSteps student={student} plans={plansOpen && !plan} />}
        <SuggestedCard
          studentId={student.id}
          studentName={student.name}
          intro={steps.some((s) => s.kind === "intro")}
          ranked={ranked}
          lessons={suggestionLessons}
          nextLesson={lastSummary?.summary?.nextLesson ?? []}
          nextLessonFrom={lastSummary?.title}
          copilot={copilotOpen && !archived}
        />

        {analytics ? (
          <Evidence studentId={student.id} name={student.name} a={analytics} waiting={topicsWaiting(lessons)} />
        ) : (
          <Unavailable what="What the lessons show" />
        )}

        <section aria-labelledby="recent-lessons" className="space-y-3">
          <div className="flex flex-wrap items-baseline justify-between gap-3">
            <h2 id="recent-lessons" className="t-title">
              Recent lessons
            </h2>
            {lessons.length > RECENT && (
              <Link href={tabHref(student.id, "materials")} className="t-small underline">
                All {lessons.length} in Materials
              </Link>
            )}
          </div>
          {lessons.length === 0 ? (
            <p className="note note-quiet">No lessons yet. Each lesson shows up here with what it still waits for.</p>
          ) : (
            <LessonRows lessons={lessons.slice(0, RECENT)} />
          )}
        </section>

        {memory ? (
          <Observations studentId={student.id} items={recentObservations(memory.skills)} />
        ) : (
          <Unavailable what="Recent observations" />
        )}

        {analytics && <LastMonth a={analytics} />}
      </div>

      <div className="stack-lg min-w-0">
        <WeeklyNoteCard student={student} reports={reports} />
        <HomeworkCard student={student} lessons={lessons} />
        <GoalCard student={student} plan={plan} lastSummary={lastSummary} />
        {!archived &&
          (overview ? (
            <LearningOverviewCard studentId={student.id} overview={overview} brief={student.brief} pilot={pilot} />
          ) : (
            <Unavailable what="Continuous learning" />
          ))}
      </div>
    </div>
  );
}

/** The app's suggestions for what to do next, ranked. Tinted and labelled, so they never read as facts. */
function SuggestedCard({
  studentId,
  studentName,
  intro,
  ranked,
  lessons,
  nextLesson,
  nextLessonFrom,
  copilot = false,
}: {
  studentId: string;
  studentName: string;
  intro: boolean;
  copilot?: boolean;
  ranked: RankedSuggestions;
  lessons: Record<string, string>;
  nextLesson: string[];
  nextLessonFrom?: string;
}) {
  const nothing = !intro && !ranked.items.length && !nextLesson.length && !ranked.stale && !ranked.dismissed;
  const onlyWaitingElsewhere = !ranked.items.length && (ranked.stale > 0 || ranked.dismissed > 0);
  return (
    <section aria-labelledby="suggested-next" className="space-y-3">
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <h2 id="suggested-next" className="t-title">
          For the next lesson
        </h2>
        <span className="v2-pill" title="The app's suggestions, from what is already recorded. Nothing changes until you accept one.">
          Suggested
        </span>
      </div>
      <p className="t-small t-muted">From what is already recorded. Nothing changes until you accept one.</p>
      {/* A learner with no lessons yet: the one thing that gives the app something to go on. */}
      {intro && <IntroNoteButton studentId={studentId} studentName={studentName} />}
      {(ranked.items.length > 0 || nextLesson.length > 0 || onlyWaitingElsewhere) && (
        <div className="card card-accent card-pad stack-sm">
          <RankedSuggestionList studentId={studentId} items={ranked.items} lessons={lessons} />
          {ranked.items.length === 0 && onlyWaitingElsewhere && (
            <p className="t-small t-muted">Nothing you can act on here; the rest waits in Settings.</p>
          )}
          {nextLesson.length > 0 && (
            <div>
              <p className="t-eyebrow">From the last lesson&rsquo;s summary</p>
              <ul className="t-small mt-1 list-disc space-y-0.5 pl-5">
                {nextLesson.slice(0, 3).map((n) => (
                  <li key={n}>{n}</li>
                ))}
              </ul>
              {nextLessonFrom && <p className="t-caption t-muted mt-1">From the summary of &ldquo;{nextLessonFrom}&rdquo;.</p>}
            </div>
          )}
          {ranked.stale > 0 || ranked.dismissed > 0 || ranked.more > 0 ? (
            <p className="t-small">
              <Link href={`${tabHref(studentId, "settings")}#suggestions`} className="font-semibold underline underline-offset-2">
                {ranked.more > 0 ? `${ranked.more} more in Settings` : "Open the suggestions in Settings"}
              </Link>
              <span className="t-muted">
                {ranked.stale > 0 && ` · ${ranked.stale} no longer actionable`}
                {ranked.dismissed > 0 && ` · ${ranked.dismissed} dismissed, kept there`}
              </span>
            </p>
          ) : null}
          {copilot && (
            <Link href={`/copilot?student=${encodeURIComponent(studentId)}`} className="btn btn-primary btn-sm self-start">
              Plan the next lesson with Copilot
            </Link>
          )}
        </div>
      )}
      {nothing && <p className="note note-quiet">Nothing waiting for you.</p>}
    </section>
  );
}

/** Lessons with a summary whose topics were never added to the record (nor taken back). */
function topicsWaiting(lessons: Lesson[]): { count: number; newest?: Lesson } {
  const waiting = lessons.filter(
    (l) => l.kind !== "practice" && l.summary && !l.skillsAppliedAt && !l.skillsUndone && !l.review,
  );
  const newest = waiting.reduce<Lesson | undefined>((best, l) => (!best || l.createdAt > best.createdAt ? l : best), undefined);
  return { count: waiting.length, newest };
}

/**
 * Strengths and needs as the evidence rules read them, each topic a link to
 * why. With little or no evidence, one honest line instead of empty lists
 * that would look like "no strengths".
 */
function Evidence({
  studentId,
  name,
  a,
  waiting,
}: {
  studentId: string;
  name: string;
  a: LearnerAnalytics;
  waiting: { count: number; newest?: Lesson };
}) {
  const level = insightLevel(a.skills.map((s) => s.state));
  const topic = (c: { skillId: string; topic: string }) => (
    <Link href={tabHref(studentId, "progress", { skill: c.skillId })} className="underline underline-offset-2">
      {c.topic}
    </Link>
  );
  const up = a.progress.filter((m) => m.direction === "up");
  const down = a.progress.filter((m) => m.direction === "down");
  return (
    <section aria-labelledby="evidence" className="space-y-3">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <h2 id="evidence" className="t-title">
          What the lessons show
        </h2>
        <Link href={tabHref(studentId, "progress")} className="t-small underline">
          All topics
        </Link>
      </div>
      {level === "none" &&
        (waiting.count > 0 && waiting.newest ? (
          // FF-009: an existing learner's earlier lessons are not read into
          // the record by themselves - that would change records and call the
          // model unasked. Say so, and point at the one step that does it.
          <p className="note note-quiet">
            {waiting.count} {waiting.count === 1 ? "lesson has" : "lessons have"} a summary but no topics added yet, so nothing is
            said about {name} here. On a lesson&rsquo;s review page, &ldquo;Suggest changes&rdquo; under Topics reads it and you
            keep what is right.{" "}
            <Link href={`/lesson/${waiting.newest.id}/review`} className="underline underline-offset-2">
              Start with the newest
            </Link>
            .
          </p>
        ) : (
          <p className="note note-quiet">
            Nothing to go on yet. Topics appear once a lesson has been reviewed; until then nothing is said about {name}, good or bad.
          </p>
        ))}
      {level === "too_little" && (
        <p className="note note-quiet">
          {a.skills.length} {a.skills.length === 1 ? "topic" : "topics"} met, none with enough evidence yet to say how it is going. That is
          not a weakness: it fills in as homework and lessons are recorded.
        </p>
      )}
      {level === "some" && (
        <div className="card card-pad stack-sm t-small">
          <dl className="v2-rows">
            <div>
              <dt className="v2-state v2-state-done">Strengths</dt>
              <dd>
                {a.strengths.length ? (
                  join(a.strengths.map(topic))
                ) : (
                  <span className="t-muted">None yet: a strength needs the skill shown unaided, in a lesson or an open task.</span>
                )}
              </dd>
            </div>
            <div>
              <dt className="v2-state v2-state-warn">Needs practice</dt>
              <dd>{a.needs.length ? join(a.needs.map(topic)) : <span className="t-muted">Nothing the evidence flags.</span>}</dd>
            </div>
            {a.developing.length > 0 && (
              <div>
                <dt className="v2-state v2-state-info">Developing</dt>
                <dd>{join(a.developing.map(topic))}</dd>
              </div>
            )}
            {up.length > 0 && (
              <div>
                <dt className="v2-state v2-state-done">Moved up this month</dt>
                <dd>{join(up.map((m) => topic({ skillId: m.id, topic: m.topic })))}</dd>
              </div>
            )}
            {down.length > 0 && (
              <div>
                <dt className="v2-state v2-state-warn">Slipped this month</dt>
                <dd>{join(down.map((m) => topic({ skillId: m.id, topic: m.topic })))}</dd>
              </div>
            )}
            {a.mistakes.length > 0 && (
              <div>
                <dt className="v2-state v2-state-quiet">Keeps coming back</dt>
                <dd>
                  {a.mistakes
                    .slice(0, 3)
                    .map((m) => `“${m.answered}”${m.correct ? ` → ${m.correct}` : ""} (${m.topic}, ${m.times} times)`)
                    .join(", ")}
                </dd>
              </div>
            )}
          </dl>
          <p className="t-caption t-muted">Read by the evidence rules (v{a.rulesVersion}) from results and your observations. Tap a topic to see why.</p>
        </div>
      )}
    </section>
  );
}

/** The newest things a lesson or the tutor recorded, as recorded. */
function Observations({ studentId, items }: { studentId: string; items: ReturnType<typeof recentObservations> }) {
  return (
    <section aria-labelledby="observations" className="space-y-3">
      <h2 id="observations" className="t-title">
        Recent observations
      </h2>
      {items.length ? (
        <ul className="card rows">
          {items.map((o) => (
            <li key={`${o.skillId}${o.at}${o.label}`} className="px-4 py-3 t-small">
              <span className="t-muted">
                {DATE.format(new Date(o.at))} · {o.label} ·{" "}
              </span>
              <Link href={tabHref(studentId, "progress", { skill: o.skillId })} className="font-semibold underline underline-offset-2">
                {o.topic}
              </Link>
              <span>: {o.result}</span>
              {o.note && <span className="block t-caption t-muted mt-0.5 break-words">{o.note}</span>}
            </li>
          ))}
        </ul>
      ) : (
        <p className="note note-quiet">No observations recorded yet. They come from reviewed lessons and your own corrections.</p>
      )}
    </section>
  );
}

/** The last 30 days: how practice went, and - on its own line - whether it was done. */
function LastMonth({ a }: { a: LearnerAnalytics }) {
  const e = a.engagement;
  if (!a.performance.firstTry.total && !e.sent) return null;
  return (
    <section aria-labelledby="last-month" className="space-y-3">
      <h2 id="last-month" className="t-title">
        Last 30 days
      </h2>
      <dl className="card card-pad stack-sm t-small">
        <div>
          <dt className="t-eyebrow">Practice results</dt>
          <dd className="mt-1">{a.performance.firstTry.line}.</dd>
        </div>
        <div>
          <dt className="t-eyebrow">Completion (not ability)</dt>
          <dd className="mt-1">
            {e.finished} of {e.sent} sent finished
            {e.open ? `, ${e.open} still open` : ""}
            {e.missed ? `, ${e.missed} not finished after ${MISSED_DAYS} days` : ""}; practised on {e.practiceDays}{" "}
            {e.practiceDays === 1 ? "day" : "days"}.
          </dd>
        </div>
      </dl>
    </section>
  );
}

/** "a, b and c", with each part a link. */
function join(parts: React.ReactNode[]): React.ReactNode {
  return parts.map((p, i) => (
    <span key={i}>
      {i > 0 && (i === parts.length - 1 ? " and " : ", ")}
      {p}
    </span>
  ));
}
