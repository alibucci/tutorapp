import Link from "next/link";
import { IntroNoteButton } from "@/components/IntroNoteButton";
import { LearningOverviewCard } from "@/components/LearningOverviewCard";
import { RankedSuggestionList } from "@/components/student/RankedSuggestionList";
import { MISSED_DAYS, analyseLearner, forTutor, type LearnerAnalytics } from "@/lib/learningOutputs";
import { memoryForTutor } from "@/lib/learningMemory";
import { pickForReview } from "@/lib/memory";
import { learningOverview } from "@/lib/overview";
import { GOALS } from "@/lib/profile";
import { getLearningPolicy } from "@/lib/store";
import { insightLevel, recentObservations, suggestedNext, tabHref } from "@/lib/studentPage";
import { rankSuggestions, type RankedSuggestions } from "@/lib/suggestionRanking";
import { suggestionsForTutor } from "@/lib/suggestions";
import type { Lesson, Student } from "@/lib/types";
import { DATE, Unavailable, safely } from "./shared";

/**
 * The student at a glance (F01 UX "Overview"): what to do next, what the
 * learner is working towards, what the evidence shows, the latest
 * observations and the last month's practice. Concise; every topic links to
 * its evidence on the Learning tab, so a reason is always one tap away.
 *
 * Three kinds of line, kept visibly apart:
 * - suggestions (tinted card, "Suggested"): the app's idea, the tutor decides;
 * - readings (the evidence rules): with "why" behind each topic;
 * - facts: what the tutor typed, what was recorded, when.
 */
export async function OverviewTab({ student, lessons, copilotOpen = false }: { student: Student; lessons: Lesson[]; copilotOpen?: boolean }) {
  const policy = await getLearningPolicy();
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
  // ones stay on the Profile tab, counted here, never repeated as new.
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
        <SuggestedCard
          studentId={student.id}
          studentName={student.name}
          intro={steps.some((s) => s.kind === "intro")}
          ranked={ranked}
          lessons={suggestionLessons}
          nextLesson={lastSummary?.summary?.nextLesson ?? []}
          nextLessonFrom={lastSummary?.title}
        />

        <Focus student={student} covered={lastSummary?.summary?.covered ?? []} coveredIn={lastSummary} />

        {analytics ? <Evidence studentId={student.id} name={student.name} a={analytics} /> : <Unavailable what="What the evidence shows" />}

        {memory ? (
          <Observations studentId={student.id} items={recentObservations(memory.skills)} />
        ) : (
          <Unavailable what="Recent observations" />
        )}

        {analytics && <LastMonth a={analytics} />}
      </div>

      <div className="stack-lg min-w-0">
        {!archived &&
          (overview ? (
            <LearningOverviewCard studentId={student.id} overview={overview} brief={student.brief} />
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
}: {
  studentId: string;
  studentName: string;
  intro: boolean;
  ranked: RankedSuggestions;
  lessons: Record<string, string>;
  nextLesson: string[];
  nextLessonFrom?: string;
}) {
  const nothing = !intro && !ranked.items.length && !nextLesson.length && !ranked.stale && !ranked.dismissed;
  const onlyWaitingElsewhere = !ranked.items.length && (ranked.stale > 0 || ranked.dismissed > 0);
  return (
    <section aria-labelledby="suggested-next" className="space-y-3">
      <h2 id="suggested-next" className="t-title">
        Suggested next
      </h2>
      <p className="t-small t-muted">
        The app&rsquo;s suggestions, from what is already recorded. You decide; nothing waits on them, and nothing changes until you accept it.
      </p>
      {/* A learner with no lessons yet: the one thing that gives the app something to go on. */}
      {intro && <IntroNoteButton studentId={studentId} studentName={studentName} />}
      {(ranked.items.length > 0 || nextLesson.length > 0 || onlyWaitingElsewhere) && (
        <div className="card card-accent card-pad stack-sm">
          <RankedSuggestionList studentId={studentId} items={ranked.items} lessons={lessons} />
          {ranked.items.length === 0 && onlyWaitingElsewhere && (
            <p className="t-small t-muted">Nothing you can act on here; the rest waits on the Profile tab.</p>
          )}
          {nextLesson.length > 0 && (
            <div>
              <p className="t-eyebrow">For the next lesson</p>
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
              <Link href={`${tabHref(studentId, "profile")}#suggestions`} className="font-semibold underline underline-offset-2">
                {ranked.more > 0 ? `${ranked.more} more on the Profile tab` : "Open the Profile tab suggestions"}
              </Link>
              <span className="t-muted">
                {ranked.stale > 0 && ` · ${ranked.stale} no longer actionable`}
                {ranked.dismissed > 0 && ` · ${ranked.dismissed} dismissed, kept there`}
              </span>
            </p>
          ) : null}
        </div>
      )}
      {nothing && <p className="note note-quiet">Nothing waiting for you.</p>}
    </section>
  );
}

/** What the learner is working towards, as the tutor set it, and what the last lesson covered. */
function Focus({ student, covered, coveredIn }: { student: Student; covered: string[]; coveredIn?: Lesson }) {
  const goal = GOALS.find((g) => g.id === student.profile?.goal)?.label;
  const objectives = student.profile?.learning?.objectives;
  const empty = !goal && !objectives && !covered.length;
  return (
    <section aria-labelledby="focus" className="space-y-3">
      <h2 id="focus" className="t-title">
        Current focus
      </h2>
      {empty ? (
        <p className="note note-quiet">
          No goal or objectives yet.{" "}
          <Link href={tabHref(student.id, "profile")} className="underline">
            Add them on the Profile tab
          </Link>{" "}
          when you know them; everything works without.
        </p>
      ) : (
        <dl className="card card-pad stack-sm t-small">
          {goal && (
            <div>
              <dt className="t-eyebrow">Goal</dt>
              <dd className="mt-1">{goal}</dd>
            </div>
          )}
          {objectives && (
            <div>
              <dt className="t-eyebrow">Objectives</dt>
              <dd className="mt-1 whitespace-pre-line break-words">{objectives}</dd>
            </div>
          )}
          {covered.length > 0 && coveredIn && (
            <div>
              <dt className="t-eyebrow">Last lesson covered</dt>
              <dd className="mt-1">
                {covered.join(" · ")}{" "}
                <span className="t-muted">
                  ({coveredIn.title}, {DATE.format(new Date(coveredIn.createdAt))})
                </span>
              </dd>
            </div>
          )}
        </dl>
      )}
    </section>
  );
}

/**
 * Strengths and needs as the evidence rules read them, each topic a link to
 * why. With little or no evidence, one honest line instead of empty lists
 * that would look like "no strengths".
 */
function Evidence({ studentId, name, a }: { studentId: string; name: string; a: LearnerAnalytics }) {
  const level = insightLevel(a.skills.map((s) => s.state));
  const topic = (c: { skillId: string; topic: string }) => (
    <Link href={tabHref(studentId, "learning", { skill: c.skillId })} className="underline underline-offset-2">
      {c.topic}
    </Link>
  );
  const up = a.progress.filter((m) => m.direction === "up");
  const down = a.progress.filter((m) => m.direction === "down");
  return (
    <section aria-labelledby="evidence" className="space-y-3">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <h2 id="evidence" className="t-title">
          What the evidence shows
        </h2>
        <Link href={tabHref(studentId, "learning")} className="t-small underline">
          All topics
        </Link>
      </div>
      {level === "none" && (
        <p className="note note-quiet">
          Nothing to go on yet. Topics appear once a lesson has been reviewed; until then nothing is said about {name}, good or bad.
        </p>
      )}
      {level === "too_little" && (
        <p className="note note-quiet">
          {a.skills.length} {a.skills.length === 1 ? "topic" : "topics"} met, none with enough evidence yet to say how it is going. That is
          not a weakness: it fills in as homework and lessons are recorded.
        </p>
      )}
      {level === "some" && (
        <div className="card card-pad stack-sm t-small">
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <p className="t-eyebrow">Strengths</p>
              {a.strengths.length ? (
                <p className="mt-1">{join(a.strengths.map(topic))}</p>
              ) : (
                <p className="t-muted mt-1">None yet: a strength needs the skill shown unaided, in a lesson or an open task.</p>
              )}
            </div>
            <div>
              <p className="t-eyebrow">Needs practice</p>
              {a.needs.length ? (
                <p className="mt-1">{join(a.needs.map(topic))}</p>
              ) : (
                <p className="t-muted mt-1">Nothing the evidence flags.</p>
              )}
            </div>
          </div>
          {a.developing.length > 0 && (
            <p>
              <span className="t-muted">Developing: </span>
              {join(a.developing.map(topic))}
            </p>
          )}
          {(up.length > 0 || down.length > 0) && (
            <p>
              {up.length > 0 && (
                <>
                  <span className="t-muted">Moved up this month: </span>
                  {join(up.map((m) => topic({ skillId: m.id, topic: m.topic })))}
                </>
              )}
              {up.length > 0 && down.length > 0 && " · "}
              {down.length > 0 && (
                <>
                  <span className="t-muted">Slipped this month: </span>
                  {join(down.map((m) => topic({ skillId: m.id, topic: m.topic })))}
                </>
              )}
            </p>
          )}
          {a.mistakes.length > 0 && (
            <p>
              <span className="t-muted">Keeps coming back: </span>
              {a.mistakes
                .slice(0, 3)
                .map((m) => `“${m.answered}”${m.correct ? ` → ${m.correct}` : ""} (${m.topic}, ${m.times} times)`)
                .join(", ")}
            </p>
          )}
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
              <Link href={tabHref(studentId, "learning", { skill: o.skillId })} className="font-semibold underline underline-offset-2">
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
