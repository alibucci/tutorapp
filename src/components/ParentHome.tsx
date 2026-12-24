import { FamilyBillingCard } from "@/components/billing/FamilyBillingCard";
import { ParentTutorialVideo } from "@/components/ParentTutorialVideo";
import { gameScore, homeworkDone, homeworkImageUrl, progressByTopic, resultScore } from "@/lib/homework";
import { PARENT_FILMS } from "@/lib/help";
import { forFamily, forFamilyLesson } from "@/lib/familyView";
import {
  NOT_ENOUGH_COVERAGE,
  NOT_ENOUGH_LEARNING,
  parentSummary,
  type ParentCoverage,
  type ParentLearning,
  type ParentSkillState,
} from "@/lib/parentSummary";
import type { ParentEvidence } from "@/lib/parentEvidence";
import { lessonsInWeek } from "@/lib/parentReport";
import { linkFingerprint, reportEvidence, reportVisibleToFamily, type ReportViewer } from "@/lib/reportApproval";
import { familyFacts } from "@/lib/familyFacts";
import { dateWords } from "@/lib/scheduleOps";
import { getTutor, listGroupLessons, listLessons, listReports, logReportAccess } from "@/lib/store";
import { parentTimeline, type ParentItem } from "@/lib/timeline";
import { learningCoreOpenTo } from "@/lib/tutorList";
import {
  EXERCISE_LABEL,
  HOMEWORK_TASKS,
  type Lesson,
  type ParentReportBody,
  type Student,
} from "@/lib/types";
import {
  ACTIVITY_LABEL,
  type ActivityKind,
  type ParentWeek,
  activityKind,
  learnerTimezone,
  parentWeek,
  plannedMinutes,
} from "@/lib/week";

const DATE = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short" });
/** Stored as plain Y-M-D (UTC midnight): shown as that day wherever the server runs. */
const DAY_UTC = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });

/**
 * The parent's screen.
 *
 * Two emphases on different channels, so they do not fight: the opening
 * paragraph is the largest thing because it answers "is this working?", and the
 * at-home block is the only accented surface because it is the only thing on
 * the page a parent actually does. Strengths and wins sit together on a warm
 * surface; what is still hard sits plainly, which is the honest treatment - it
 * is neither hidden nor dramatised.
 *
 * Older weeks collapse to a quieter card. This week is the one that matters.
 */
export async function ParentHome({
  student: record,
  linkKey,
}: {
  student: Student;
  /** The parent's private link key, when they came in by link. */
  linkKey?: string;
}) {
  // The family's copy is what the page renders. The summary (below) reads the
  // stored records and returns only plain states, titles and counts.
  const student = forFamily(record);
  const rawLessons = await listLessons(student.id);
  // Two gates, one door: approval and evidence decide whether the note may be
  // shown (F16-T03); the link that belongs to this child, on a record that is
  // not archived, decides who may see it (F16-T04). Publication is this page -
  // nothing is sent anywhere (D42). A note published for a tutor who no longer
  // teaches the child stays on the record but is not shown.
  const viewer: ReportViewer = linkKey ? { via: "link", key: linkKey } : { via: "family", studentId: record.id };
  const reports = (await listReports(student.id)).filter((r) =>
    reportVisibleToFamily(
      r,
      record,
      reportEvidence(lessonsInWeek(rawLessons, r.weekStart, r.weekEnd), record, r.weekEnd),
      viewer,
    ),
  );
  const [latest, ...older] = reports;
  // Who could see the note, and when (F16-T04): one append-only audit line per
  // visit for the note the page opens with. Ids and a one-way link fingerprint
  // only - never the key itself, never the child's name, never the note's words.
  if (latest) {
    await logReportAccess({
      event: "report.viewed",
      reportId: latest.id,
      studentId: record.id,
      via: viewer.via,
      ...(viewer.via === "link" && { keyId: linkFingerprint(viewer.key) }),
    });
  }
  const lessons = rawLessons.map(forFamilyLesson);
  const homework = lessons.filter((l) => l.homework?.sentAt);
  const timeline = parentTimeline(lessons);
  // "This week" is part of continuous learning: without it the page stays as it was.
  const learningOn = await learningCoreOpenTo(student.tutorId);
  const week = learningOn ? parentWeekIfAny(student, lessons, homework.length > 0) : null;
  // Group lessons the child took part in count as lessons held (listLessons leaves them out).
  // The stored lesson says who took part; the summary filters that again, and
  // only its plain states, titles and counts go further.
  const rawGroupLessons = learningOn
    ? (await listGroupLessons()).filter((l) => l.groupStudentIds?.includes(student.id))
    : [];
  // The summary reads the tutor's confirmed coverage from the records before
  // the family's copy is made; what it returns is plain states, titles and counts.
  const summary = learningOn ? parentSummary(record, rawLessons, rawGroupLessons) : null;
  const evidence = summary?.evidence ?? null;
  const tutor = await getTutor(record.tutorId);
  const facts = familyFacts({ times: record.lessonTimes, lessons, timezone: learnerTimezone(record) });
  const first = student.name.trim().split(/\s+/)[0] || student.name;
  const pv1 = PARENT_FILMS.find((f) => f.id === "CNP1");
  const pv2 = PARENT_FILMS.find((f) => f.id === "CNP2");

  return (
    <div className="stack-lg">
      <header>
        <h1 className="t-eyebrow">
          {student.name}
          {latest && (
            <>
              {" · "}
              {DATE.format(new Date(latest.weekStart))}&ndash;
              {DATE.format(new Date(latest.weekEnd))}
            </>
          )}
        </h1>
      </header>

      {/* H318 §6: the first-touch explainer for a parent landing here for the first time. */}
      {pv1?.file && pv1.poster && (
        <ParentTutorialVideo
          studentId={record.id}
          storageKey="pv1"
          title="How to read this page"
          why={pv1.why}
          src={pv1.file}
          poster={pv1.poster}
        />
      )}

      {/* E3: the pilot's trial and payment card; nothing for a learner not in it. */}
      <FamilyBillingCard studentId={record.id} />

      {!latest ? (
        <p className={homework.length ? "t-small t-muted" : "empty"}>
          No weekly note yet. The first one arrives after a full week of lessons.
        </p>
      ) : (
        <>
          <article className="stack">
            <div>
              <p className="v2-fam-lead">{latest.body.trajectory}</p>
              {tutor && latest.approvedAt && (
                // Who stands behind the note: the tutor approved every word.
                <p className="v2-fam-signed">
                  <span aria-hidden className="v2-fam-initial">
                    {tutor.name.trim().charAt(0).toUpperCase()}
                  </span>
                  {tutor.name}, {first}&rsquo;s tutor &middot; approved {DATE.format(new Date(latest.approvedAt))}
                </p>
              )}
            </div>

            <Positives body={latest.body} />

            {latest.body.working.length > 0 && (
              <section className="card card-pad">
                <h2 className="t-eyebrow">Still working on</h2>
                <ul className="v2-fam-list">
                  {latest.body.working.map((item, i) => (
                    <li key={i}>
                      <span aria-hidden>&middot;</span>
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
              </section>
            )}

            {latest.body.atHome.length > 0 && (
              // The one accented surface: the only thing on the page a parent does.
              <section className="card card-pad v2-fam-home">
                <h2 className="t-title">Things to try at home</h2>
                <ol>
                  {latest.body.atHome.map((item, i) => (
                    <li key={i}>
                      <span aria-hidden className="badge badge-lg">
                        {i + 1}
                      </span>
                      <span className="t-body">{item}</span>
                    </li>
                  ))}
                </ol>
              </section>
            )}
          </article>

          {older.length > 0 && (
            <section>
              <h2 className="t-eyebrow mb-3">Earlier weeks</h2>
              <div className="stack-sm">
                {older.map((report) => (
                  <details key={report.id} className="card card-pad">
                    <summary className="t-body cursor-pointer font-medium">
                      {DATE.format(new Date(report.weekStart))} &ndash;{" "}
                      {DATE.format(new Date(report.weekEnd))}
                    </summary>
                    <p className="t-small t-muted mt-3">
                      {report.body.trajectory}
                    </p>
                  </details>
                ))}
              </div>
            </section>
          )}
        </>
      )}

      <section className="v2-fam-facts" aria-label="This week at a glance">
        <div className="v2-fam-fact">
          <span className="t-small t-muted">Next lesson</span>
          <b>{facts.next ? `${facts.next.today ? "Today" : dateWords(facts.next.date)}, ${facts.next.time}` : "Not set yet"}</b>
        </div>
        <div className="v2-fam-fact">
          <span className="t-small t-muted">Homework this week</span>
          <b>{facts.homework.sent ? `${facts.homework.done} of ${facts.homework.sent} finished` : "None sent yet"}</b>
        </div>
        <div className="v2-fam-fact">
          <span className="t-small t-muted">Lessons this week</span>
          <b>{facts.lessons} held</b>
        </div>
      </section>

      {week && summary && <ThisWeek week={week} name={student.name} learning={summary.learning} />}

      {evidence && <EvidenceBasis evidence={evidence} />}

      {summary && <CoverageBasis coverage={summary.coverage} />}

      <LessonTimeline items={timeline} />

      {/* H318 §6: "Why this homework helps", next to the homework section it explains. */}
      {pv2?.file && pv2.poster && (
        <ParentTutorialVideo
          studentId={record.id}
          storageKey="pv2"
          title="Why this homework helps"
          why={pv2.why}
          src={pv2.file}
          poster={pv2.poster}
        />
      )}

      <HomeworkHistory lessons={homework} name={student.name} linkKey={linkKey} learning={Boolean(week)} />
    </div>
  );
}

/**
 * What this page is based on: lessons held, notes sent and practice finished
 * as separate counts (never one score), the dates they cover, and where the
 * evidence is thin, a plain sentence saying so.
 */
function EvidenceBasis({ evidence: e }: { evidence: ParentEvidence }) {
  const day = (ymd: string) => DAY_UTC.format(new Date(ymd));
  const range = e.from && e.to ? (e.from === e.to ? day(e.from) : `${day(e.from)} \u2013 ${day(e.to)}`) : null;
  const empty = e.lessonsHeld === 0 && e.activitiesFinished === 0;
  return (
    <section className="card card-pad space-y-2">
      <h2 className="t-eyebrow">What this page is based on</h2>
      {!empty && (
        <p className="t-body">
          {e.lessonsHeld} {e.lessonsHeld === 1 ? "lesson" : "lessons"} held, {e.notesSent} with a note sent to you,{" "}
          {e.activitiesFinished} practice {e.activitiesFinished === 1 ? "activity" : "activities"} finished.
        </p>
      )}
      {range && <p className="t-small t-muted">Covers {range}.</p>}
      {e.limits.map((l) => (
        <p key={l} className="t-small t-muted">
          {l}
        </p>
      ))}
    </section>
  );
}

/**
 * What the lessons' own checks confirmed was covered (D35): story items and
 * character topics, as counts - never a score, never a rating of the child or
 * of what they believe. Kept apart from the English states above, because
 * taught is not learnt.
 */
function CoverageBasis({ coverage: c }: { coverage: ParentCoverage }) {
  const stories = c.stories.map((s) => `${s.title} (${s.items} ${s.items === 1 ? "item" : "items"})`);
  return (
    <section className="card card-pad space-y-2">
      <h2 className="t-eyebrow">What was covered</h2>
      {c.stories.length > 0 && (
        <p className="t-body">
          Bible stories: {c.stories.length} &mdash; {stories.join("; ")}.
        </p>
      )}
      {c.stories.length > 0 && (
        <p className="t-small t-muted">Story items covered: {c.storyItems}.</p>
      )}
      {c.topics.length > 0 && (
        <p className="t-body">
          Character topics: {c.topics.length} &mdash; {c.topics.join("; ")}.
        </p>
      )}
      {!c.confirmed && <p className="t-small t-muted">{NOT_ENOUGH_COVERAGE}</p>}
      <p className="t-small t-muted">This is what was taught. It is not a measure of English progress.</p>
    </section>
  );
}

/** The week, unless there is nothing at all to say about it yet. */
function parentWeekIfAny(student: Student, lessons: Lesson[], anyHomework: boolean): ParentWeek | null {
  // Every lesson, drafts included: a Smart Review waiting for the tutor holds the next one back.
  const week = parentWeek(student, lessons);
  const learnt = week.focus.practice.length + week.focus.coming.length + week.focus.solid.length;
  return anyHomework || week.plan || learnt ? week : null;
}

/** "after the lesson", "2 Bible stories" - each kind of activity, in a sentence. */
const PHRASE: Record<ActivityKind, (n: number) => string> = {
  lesson: (n) => `${n} after the lesson`,
  review: (n) => `${n} practice between lessons`,
  story: (n) => `${n} Bible ${n === 1 ? "story" : "stories"}`,
  extra: (n) => `${n} extra homework`,
};

/**
 * This week, kept as three different things on purpose: what was done (an
 * activity is finished or not), how the answers went (only rounds that were
 * marked), and what is learnt (the tutor's word from lessons). Game points are
 * practice, not proof, so nothing here says a child "knows" something because
 * of a game - and a game not played yet is never shown as a wrong answer.
 */
function ThisWeek({ week, name, learning }: { week: ParentWeek; name: string; learning: ParentLearning }) {
  const { current } = week;
  const parts = (Object.keys(PHRASE) as ActivityKind[])
    .filter((k) => week.doneBy[k] > 0)
    .map((k) => PHRASE[k](week.doneBy[k]));
  const reviewOpen = current && activityKind(current) === "review";
  const learnt = learning.said.length > 0;
  return (
    <section className="space-y-3">
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="t-title">This week</h2>
        <span className="t-small t-muted tabular-nums">{week.label}</span>
      </div>

      <div className="card card-pad space-y-5">
        <div>
          <p className="t-eyebrow">Now</p>
          {current ? (
            <CurrentActivity lesson={current} name={name} />
          ) : (
            <p className="t-body mt-2">Nothing waiting - {name} is all caught up.</p>
          )}
          {week.waiting > 0 && (
            <p className="t-small t-muted mt-2">
              {week.waiting} more {week.waiting === 1 ? "is" : "are"} waiting after this one.
            </p>
          )}
        </div>

        <div>
          <p className="t-eyebrow">Done this week</p>
          <p className="t-body mt-2">
            {parts.length
              ? `${week.done.length} ${week.done.length === 1 ? "activity" : "activities"} finished: ${parts.join(", ")}.`
              : "Nothing finished yet this week."}
          </p>
          {week.answered.total > 0 && (
            <p className="t-small mt-1">
              In the games this week, {name} answered {week.answered.right} of {week.answered.total} right the first
              time.
            </p>
          )}
          <p className="t-small t-muted mt-1">Games not played yet are left out - they never count as wrong answers.</p>
        </div>

        {(week.next || week.plan) && (
          <div>
            <p className="t-eyebrow">Coming up</p>
            <p className="t-body mt-2">
              {week.next
                ? `Next practice between lessons: ${week.next}.`
                : reviewOpen
                  ? "The next practice comes once this one is finished."
                  : "The next practice is being planned."}
            </p>
            {week.plan && <p className="t-small t-muted mt-1">Planned: {week.plan}.</p>}
          </div>
        )}
      </div>

      {learnt ? (
        <div className="card card-pad space-y-4">
          <div>
            <p className="font-semibold">What {name} is learning</p>
            <p className="t-small t-muted mt-0.5">
              The same states the tutor&rsquo;s lessons record, in the words this page uses. The games bring things
              back for practice; they do not decide what is learnt.
            </p>
          </div>
          <FocusGroup title="Doing this confidently" skills={learning.strengths} tone="tag-done" />
          <FocusGroup title="Getting there" skills={learning.developing} tone="tag-info" />
          <FocusGroup title="Still working on this" skills={learning.needsPractice} tone="tag-quiet" />
          <FocusGroup title="Just started" skills={learning.started} tone="tag-quiet" />
        </div>
      ) : (
        <div className="card card-pad">
          <p className="font-semibold">What {name} is learning</p>
          <p className="t-small t-muted mt-1">{NOT_ENOUGH_LEARNING}</p>
        </div>
      )}
    </section>
  );
}

/** The one activity to do now: what it is, when it went out, whether it has begun. */
function CurrentActivity({ lesson, name }: { lesson: Lesson; name: string }) {
  const kind = activityKind(lesson);
  const minutes = plannedMinutes(lesson);
  const homework = lesson.homework!;
  const played = homework.results?.length ?? 0;
  const games = homework.exercises?.length ?? 0;
  const meta = [
    kind === "review" ? `Going back over what ${name} has learnt` : ACTIVITY_LABEL[kind],
    `sent ${DATE.format(new Date(homework.sentAt!))}`,
    minutes ? `about ${minutes} minutes` : null,
  ].filter(Boolean);
  return (
    <div className="mt-2 flex items-start justify-between gap-3">
      <span className="min-w-0">
        <span className="block font-medium">{kind === "review" ? ACTIVITY_LABEL.review : lesson.title}</span>
        <span className="block t-small t-muted">{meta.join(" · ")}</span>
      </span>
      <span className={`tag ${played ? "tag-info" : "tag-quiet"}`}>
        {played ? `${played} of ${games} games played` : "Not started yet"}
      </span>
    </div>
  );
}

/** A few skills under one plain heading; a long list folds into a count. */
function FocusGroup({ title, skills, tone }: { title: string; skills: ParentSkillState[]; tone: string }) {
  if (skills.length === 0) return null;
  const SHOWN = 6;
  return (
    <div>
      <p className="t-small t-muted">{title}</p>
      <ul className="mt-1.5 flex flex-wrap gap-1.5">
        {skills.slice(0, SHOWN).map((s) => (
          <li key={s.topic} className={`tag ${tone} whitespace-normal`}>
            {s.topic}
          </li>
        ))}
        {skills.length > SHOWN && <li className="tag tag-quiet">+{skills.length - SHOWN} more</li>}
      </ul>
    </div>
  );
}

/**
 * Every lesson the tutor has sent a note about, newest first: the date, what
 * it was, and the first line of that note. The latest few are open; the rest
 * fold away so the page stays short.
 */
function LessonTimeline({ items }: { items: ParentItem[] }) {
  if (items.length === 0) return null;
  const OPEN = 5;
  const row = (it: ParentItem) => (
    <li key={it.id} className="flex gap-3">
      <span className="t-small t-muted w-14 shrink-0 tabular-nums pt-0.5">{DATE.format(new Date(it.date))}</span>
      <span className="min-w-0">
        <span className="block font-medium">{it.title}</span>
        <span className="block t-small t-muted">{it.line}</span>
        {it.score && <span className="block t-small mt-0.5">Homework: {it.score.right} of {it.score.total} right</span>}
      </span>
    </li>
  );
  return (
    <section className="space-y-3">
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="t-title">Lessons so far</h2>
        <span className="t-small t-muted">{items.length}</span>
      </div>
      <ol className="card card-pad space-y-4">{items.slice(0, OPEN).map(row)}</ol>
      {items.length > OPEN && (
        <details className="card card-pad">
          <summary className="cursor-pointer t-small font-medium">Earlier lessons ({items.length - OPEN})</summary>
          <ol className="mt-4 space-y-4">{items.slice(OPEN).map(row)}</ol>
        </details>
      )}
    </section>
  );
}

/** Strengths and wins share one warm surface - they answer the same question. */
function Positives({ body }: { body: ParentReportBody }) {
  if (!body.strengths.length && !body.wins.length) return null;
  return (
    <section className="card card-pad v2-fam-wins">
      {body.wins.length > 0 && (
        <>
          <h2 className="t-eyebrow">Going well</h2>
          <Stars items={body.wins} />
        </>
      )}
      {body.strengths.length > 0 && (
        <div className={body.wins.length ? "mt-5" : ""}>
          <h2 className="t-eyebrow">What they&rsquo;re good at</h2>
          <Stars items={body.strengths} />
        </div>
      )}
    </section>
  );
}

function Stars({ items }: { items: string[] }) {
  return (
    <ul className="v2-fam-list">
      {items.map((item, i) => (
        <li key={i}>
          <span aria-hidden>&#11088;</span>
          <span>{item}</span>
        </li>
      ))}
    </ul>
  );
}

/**
 * Every homework sent, newest first: what the child was asked to look at and
 * what they wrote. The parent sees the picture and the answers only once the
 * child has handed it in.
 */
function HomeworkHistory({
  lessons,
  name,
  linkKey,
  learning = false,
}: {
  lessons: Lesson[];
  name: string;
  linkKey?: string;
  /** Continuous learning is on: a Smart Review is named as the family knows it. */
  learning?: boolean;
}) {
  if (lessons.length === 0) return null;
  const done = lessons.filter((l) => homeworkDone(l.homework)).length;
  const topics = progressByTopic(lessons);

  return (
    <section className="space-y-3">
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="t-title">Homework</h2>
        <span className="t-small t-muted">
          {done} of {lessons.length} done
        </span>
      </div>

      {topics.length > 0 && (
        <div className="card space-y-4 p-4">
          <div>
            <p className="font-semibold">How the practice is going</p>
            <p className="t-small t-muted mt-0.5">
              Out of every question {name} has answered in the games. The one at
              the top is worth ten minutes at home.
            </p>
          </div>
          <ul className="space-y-3">
            {topics.map((t) => (
              <li key={t.topic}>
                <div className="flex items-baseline justify-between gap-3">
                  <span className="t-small font-medium">{t.topic}</span>
                  <span className="t-small t-muted tabular-nums">
                    {t.right}/{t.total} · {t.percent}%
                  </span>
                </div>
                <Bar percent={t.percent} />
              </li>
            ))}
          </ul>
        </div>
      )}

      <ul className="space-y-3">
        {lessons.map((lesson) => {
          const homework = lesson.homework!;
          const finished = homeworkDone(homework);
          const answers = homework.answers;
          const src = finished ? homeworkImageUrl(lesson, linkKey) : null;
          const score = gameScore(homework);
          return (
            <li key={lesson.id} className="card overflow-hidden">
              <div className="flex items-center justify-between gap-3 px-4 pt-4">
                <span className="font-semibold">
                  {learning && lesson.review ? ACTIVITY_LABEL.review : lesson.title}
                  <span className="font-normal t-muted">
                    {" · "}
                    {DATE.format(new Date(homework.sentAt!))}
                  </span>
                </span>
                <span className={`tag ${finished ? "tag-done" : "tag-warn"}`}>
                  {finished ? "Done" : `Waiting for ${name}`}
                </span>
              </div>

              {(homework.results ?? []).length > 0 && (
                <div className="space-y-2.5 px-4 pt-3">
                  {(homework.results ?? []).map((result) => {
                    const r = resultScore(result);
                    // Nothing marked (skipped, or not heard) is no score at all - not 0%.
                    if (!r.total) return null;
                    const percent = Math.round((r.right / r.total) * 100);
                    return (
                      <div key={result.kind}>
                        <div className="flex items-baseline justify-between gap-3">
                          <span className="t-small">{EXERCISE_LABEL[result.kind]}</span>
                          <span className="t-small t-muted tabular-nums">
                            {r.right}/{r.total}
                          </span>
                        </div>
                        <Bar percent={percent} />
                      </div>
                    );
                  })}
                  {score.total > 0 && (
                    <p className="t-small t-muted">
                      {score.right} right out of {score.total} in the games.
                    </p>
                  )}
                </div>
              )}

              {finished && answers ? (
                <div className="space-y-3 p-4">
                  {src && (
                    // eslint-disable-next-line @next/next/no-img-element -- private upload
                    <img
                      src={src}
                      alt="The homework picture"
                      className="max-h-56 w-full rounded-[var(--radius)] bg-sunken object-cover"
                    />
                  )}
                  <Answer label={HOMEWORK_TASKS[0].prompt} text={answers.describe} />
                  <Answer label={HOMEWORK_TASKS[1].prompt} text={answers.next} />
                  <div>
                    <p className="t-small t-muted">Three words for the picture</p>
                    <ul className="mt-1.5 flex flex-wrap gap-1.5">
                      {answers.adjectives.map((a, i) => (
                        <li key={i} className="tag tag-info">
                          {a}
                        </li>
                      ))}
                    </ul>
                  </div>
                </div>
              ) : (
                <p className="px-4 pb-4 pt-2 t-small t-muted">
                  {finished
                    ? `${name} finished the games.`
                    : homework.imageFile
                      ? `${name} will play the games and describe a picture.`
                      : `${name} will play the games.`}
                </p>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** One progress bar. Green when it is going well, amber when it is not. */
function Bar({ percent }: { percent: number }) {
  return (
    <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-sunken">
      <div
        className="h-full rounded-full"
        style={{
          width: `${Math.max(3, percent)}%`,
          background: percent >= 70 ? "var(--live)" : percent >= 40 ? "var(--info)" : "var(--warn)",
        }}
      />
    </div>
  );
}

function Answer({ label, text }: { label: string; text: string }) {
  return (
    <div>
      <p className="t-small t-muted">{label}</p>
      <p className="mt-1 whitespace-pre-wrap">{text}</p>
    </div>
  );
}
