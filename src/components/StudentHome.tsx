import Link from "next/link";
import { LiveResume } from "@/components/LiveResume";
import { gameFonts } from "@/lib/fonts";
import { paletteVars, skinOf, styleFor, themeOf } from "@/lib/gameStyles";
import { gameScore, homeworkDone, homeworkImageUrl } from "@/lib/homework";
import { childProgress, resumeNote } from "@/lib/childProgress";
import { type ChildFeedback, forChild } from "@/lib/childFeedback";
import { forFamily, forFamilyLesson } from "@/lib/familyView";
import { familyFacts } from "@/lib/familyFacts";
import { dateWords } from "@/lib/scheduleOps";
import { listLessons } from "@/lib/store";
import { learningCoreOpenTo } from "@/lib/tutorList";
import type { Lesson, Skill, Student } from "@/lib/types";
import { type StudentWeek, learnerTimezone, plannedMinutes, studentWeek } from "@/lib/week";

/**
 * The student's own screen.
 *
 * Hierarchy is deliberate: homework waiting is the entry point, then the
 * first goal, because "what do I do now" is the only question a child brings
 * here. The greeting is a
 * courtesy and is sized like one. Goals two and three are listed rather than
 * carded so they cannot compete, and exactly one surface on the screen carries
 * the accent - if everything is highlighted, nothing is.
 *
 * There is no level and no XP here. Points belong inside a game, where they
 * mean "answers you got right"; a second kind of point on this screen only
 * made one word mean two things, and a level that unlocks nothing is
 * decoration pretending to be a system. What a child has actually won is the
 * list of things they can now do, so that is what the screen shows.
 */
export async function StudentHome({
  student: record,
  questHref,
  linkKey,
}: {
  student: Student;
  /** Where one lesson's homework opens, for this way of getting in. */
  questHref: (lessonId: string) => string;
  /** The private link's key, when the child came in by link. */
  linkKey?: string;
}) {
  // Only what the family may see is in hand from here on (familyView.ts).
  const student = forFamily(record);
  const lessons = (await listLessons(student.id)).map(forFamilyLesson);
  const quests = lessons.filter(
    (l) => l.homework?.sentAt,
  );
  const open = quests.filter((l) => !homeworkDone(l.homework));
  const finished = quests.filter((l) => homeworkDone(l.homework));
  const style = styleFor(student);

  const working = student.skills.filter((s) => s.status !== "solid").slice(0, 3);
  const done = student.skills.filter((s) => s.status === "solid");
  const [first, ...rest] = working;
  // The weekly strip is part of continuous learning: without it the screen
  // stays exactly as it was.
  const learning = (await learningCoreOpenTo(student.tutorId)) ? studentWeek(student, lessons) : null;
  // How it is going, from the same evidence the family's note reads (F15-T03).
  // Only with continuous learning on; without it the screen stays as it was.
  const feedback = learning ? forChild(record, lessons, { plain: style.plain }) : null;

  const facts = familyFacts({ times: record.lessonTimes, lessons, timezone: learnerTimezone(record) });
  const firstName = student.name.trim().split(/\s+/)[0] || student.name;
  const nextQuest = open[0];
  const word = style.plain ? "homework" : "quest";
  const mood = open.length
    ? open.length === 1
      ? `A new ${word} is waiting.`
      : `${open.length} ${word}s are waiting.`
    : finished.length
      ? style.plain
        ? "All homework done."
        : "All quests done. Nice work!"
      : first
        ? "Here's what to work on."
        : "Nothing to do right now.";

  return (
    <div className="stack-lg">
      {/* UI/UX V2 (prototype 22): one greeting, three tiles, the next thing to do. */}
      <header className="v2-kid-hero">
        <div>
          <h1 className="v2-kid-hi">Hi, {firstName}!</h1>
          <p className="t-body t-muted mt-2">{mood}</p>
        </div>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/brand/mark.png" alt="" aria-hidden />
      </header>

      <section className="v2-kid-board" aria-label="My week">
        <div className="v2-kid-tiles">
          <TileLink href={nextQuest ? questHref(nextQuest.id) : undefined} className="v2-kid-tile v2-kid-yellow">
            <span>
              My homework
              <small>
                {facts.homework.sent ? `${facts.homework.done} of ${facts.homework.sent} done` : open.length ? `${open.length} waiting` : "Nothing new"}
              </small>
            </span>
            {open.length > 0 && <span className="v2-kid-count">{open.length}</span>}
            <span aria-hidden className="v2-kid-emoji">&#128214;</span>
          </TileLink>
          <div className="v2-kid-tile v2-kid-lilac">
            <span>
              My lesson
              <small>{facts.next ? `${facts.next.today ? "Today" : dateWords(facts.next.date)}, ${facts.next.time}` : "Your tutor will tell you"}</small>
            </span>
            <span aria-hidden className="v2-kid-emoji">&#127911;</span>
          </div>
          <div className="v2-kid-tile v2-kid-pink" title="One star for each homework finished this week">
            <span>
              My stars
              <small>{facts.homework.done} this week</small>
            </span>
            <span aria-hidden className="v2-kid-emoji">&#11088;</span>
          </div>
        </div>
        {nextQuest && (
          <div className="v2-kid-next">
            <div>
              <p className="t-eyebrow">Next</p>
              <p className="t-title">{nextQuest.module ? nextQuest.title : nextQuest.title || "Homework"}</p>
              <p className="t-small t-muted">
                {nextQuest.homework?.exercises?.length ?? 0} {style.plain ? "tasks" : "games"}
                {resumeNote(childProgress(nextQuest.homework)) ? ` · ${resumeNote(childProgress(nextQuest.homework))}` : ""}
              </p>
            </div>
            <Link href={questHref(nextQuest.id)} className="btn btn-primary">
              Start &rarr;
            </Link>
          </div>
        )}
      </section>

      {/* A live lesson this device joined recently, if it is still open. */}
      {linkKey && <LiveResume linkKey={linkKey} />}

      {learning ? (
        <WeekStrip week={learning} style={style} questHref={questHref} hasQuests={quests.length > 0} />
      ) : (
        open.length > 0 && (
          <section className="space-y-2">
            {open.map((lesson) => (
              <QuestEntry key={lesson.id} lesson={lesson} style={style} href={questHref(lesson.id)} />
            ))}
          </section>
        )
      )}

      {done.length > 0 && !feedback && (
        // What they have actually won. Same frame the level bar used, because
        // that is the spot on the screen a child looks at first.
        <section
          className={`game-stats game-stats-${skinOf(style)} ${themeOf(style)} ${gameFonts}`}
          style={paletteVars(style) as React.CSSProperties}
        >
          <div className="flex items-baseline justify-between gap-3">
            <span className="game-stats-level">You&rsquo;ve learned</span>
            <span className="game-stats-xp">{done.length}</span>
          </div>
          <ul className="collection">
            {done.map((skill) => (
              <li key={skill.topic} className="collection-item">
                {skill.topic}
              </li>
            ))}
          </ul>
        </section>
      )}

      {feedback && (feedback.empty === null || quests.length > 0) && (
        <HowItsGoing feedback={feedback} style={style} questHref={questHref} />
      )}

      {!first && done.length === 0 && quests.length === 0 && (
        <p className="empty">
          Nothing here yet. It fills in after your next lesson.
        </p>
      )}

      {first && <FocusGoal skill={first} />}

      {rest.length > 0 && (
        <section>
          <h2 className="t-eyebrow mb-1">After that</h2>
          <div>
            {rest.map((skill, i) => (
              <Minor key={skill.topic} skill={skill} index={i + 2} />
            ))}
          </div>
        </section>
      )}

      {finished.length > 0 && (
        <section>
          <h2 className="t-eyebrow mb-3">{style.plain ? "Done" : "Quests you have done"}</h2>
          <ul className="space-y-2.5">
            {finished.map((lesson) => {
              const src = homeworkImageUrl(lesson, linkKey);
              const score = gameScore(lesson.homework);
              return (
                <li key={lesson.id}>
                  <Link href={questHref(lesson.id)} className="quest-row card card-press">
                    <span
                      className={`quest-row-face quest-row-face-${skinOf(style)} ${themeOf(style)} ${gameFonts}`}
                      style={paletteVars(style) as React.CSSProperties}
                    >
                      {src ? (
                        // eslint-disable-next-line @next/next/no-img-element -- private upload
                        <img src={src} alt="" className="quest-row-img" />
                      ) : (
                        <span className="quest-row-games">
                          {lesson.homework?.exercises?.length ?? 0}
                        </span>
                      )}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-semibold">
                        {learning && lesson.review ? practiceTitle(lesson) : lesson.title}
                      </span>
                      <span className="block t-small t-muted">
                        {score.total > 0
                          ? `${score.right} of ${score.total} right`
                          : taskCount(lesson)}
                      </span>
                      <span className="mt-1 block t-small font-semibold text-accent">
                        {style.plain ? "Open again →" : "Play again →"}
                      </span>
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </section>
      )}

    </div>
  );
}

type Style = ReturnType<typeof styleFor>;

/**
 * How it is going (F15-T03), kept apart the way the evidence is: what stayed
 * (kept), what they can do now (shown on their own), what is under way, and
 * up to three things to try next, each a door into the homework that
 * practises it. No numbers anywhere.
 */
function HowItsGoing({
  feedback,
  style,
  questHref,
}: {
  feedback: ChildFeedback;
  style: Style;
  questHref: (lessonId: string) => string;
}) {
  const next = feedback.tryNext.filter((t) => t.lessonId);
  return (
    <section className="space-y-3">
      <h2 className="t-eyebrow">How it&rsquo;s going</h2>
      {feedback.empty && <p className="t-small t-muted">{feedback.empty}</p>}
      {feedback.kept.length > 0 && (
        <div>
          <p className="t-small t-muted">{style.plain ? "You still remember" : "You still remember these!"}</p>
          <ul className="collection">
            {feedback.kept.map((t) => (
              <li key={t} className="collection-item">{t}</li>
            ))}
          </ul>
        </div>
      )}
      {feedback.canDo.length > 0 && (
        <div>
          <p className="t-small t-muted">{style.plain ? "You can do this on your own" : "You can do these on your own!"}</p>
          <ul className="collection">
            {feedback.canDo.map((t) => (
              <li key={t} className="collection-item">{t}</li>
            ))}
          </ul>
        </div>
      )}
      {feedback.practising.length > 0 && (
        <div>
          <p className="t-small t-muted">{style.plain ? "Still learning" : "Learning now"}</p>
          <ul className="space-y-1">
            {feedback.practising.map((p) => (
              <li key={p.topic}>
                <span className="font-semibold">{p.topic}</span>
                <span className="t-small t-muted"> · {p.line}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
      {next.length > 0 && (
        <div>
          <p className="t-small t-muted">Try next</p>
          <ul className="space-y-1">
            {next.map((t) => (
              <li key={t.topic}>
                <Link href={questHref(t.lessonId!)} className="t-small font-semibold text-accent">
                  {t.topic} · {t.again ? (style.plain ? "Open again →" : "Play again →") : style.plain ? "Practise →" : "Play →"}
                </Link>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}

const DATE = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short" });

/** A Smart Review, as the child knows it: practice, not a system's name. */
function practiceTitle(lesson: Lesson): string {
  return `Practice · ${DATE.format(new Date(lesson.homework?.sentAt ?? lesson.createdAt))}`;
}

/**
 * The doorway into one homework, in the game's world. With `learning` on, a
 * Smart Review is shown as plain practice with how long it should take -
 * the only homework whose length is known.
 */
function QuestEntry({ lesson, style, href, learning = false }: { lesson: Lesson; style: Style; href: string; learning?: boolean }) {
  const practice = learning && lesson.review;
  const minutes = plannedMinutes(lesson);
  // Partway through: say so, so the child resumes instead of starting over.
  const resume = resumeNote(childProgress(lesson.homework));
  return (
    <Link
      href={href}
      className={`game-entry game-entry-${skinOf(style)} ${themeOf(style)} ${gameFonts}`}
      style={paletteVars(style) as React.CSSProperties}
    >
      <span>
        <span className="game-entry-kicker">
          {practice
            ? style.plain ? "Practice" : `${style.name} practice`
            : lesson.module ? "Bible story" : style.plain ? "Homework" : `${style.name} homework`}
        </span>
        <span className="game-entry-title">
          {lesson.module
            ? lesson.title
            : lesson.homework?.imageFile
            ? "Describe the picture"
            : style.plain
              ? `${lesson.homework?.exercises?.length ?? 0} ${
                  lesson.homework?.exercises?.length === 1 ? "task" : "tasks"
                }`
              : `${lesson.homework?.exercises?.length ?? 0} quick ${
                  lesson.homework?.exercises?.length === 1 ? "game" : "games"
                }`}
        </span>
        <span className="game-entry-meta">
          {practice
            ? `${minutes ? `About ${minutes} minutes · ` : ""}${taskCount(lesson)}`
            : `From ${lesson.title} · ${taskCount(lesson)}`}
        </span>
        {resume && <span className="game-entry-meta">{resume}</span>}
      </span>
      <span aria-hidden className="game-entry-title">→</span>
    </Link>
  );
}

/**
 * This week, in one compact block: how many quests are done since Monday,
 * the one to do now, and when the next practice comes - its day and time
 * only, because what it holds is not made until then. Anything else open
 * folds behind a count, so a child never faces a pile.
 */
function WeekStrip({
  week,
  style,
  questHref,
  hasQuests,
}: {
  week: StudentWeek;
  style: Style;
  questHref: (lessonId: string) => string;
  hasQuests: boolean;
}) {
  if (!hasQuests && !week.next) return null;
  const note = week.current
    ? week.next
      ? `Next practice ${week.next}.`
      : style.plain
        ? "Start with this one."
        : "Start with this quest."
    : !hasQuests
      ? `Your first practice comes ${week.next}.`
      : week.next
        ? `All done for now - next practice ${week.next}.`
        : "All done for now.";
  const more = week.others.length;
  return (
    <section className="space-y-2">
      <div
        className={`game-stats game-stats-${skinOf(style)} ${themeOf(style)} ${gameFonts}`}
        style={paletteVars(style) as React.CSSProperties}
      >
        <div className="flex items-baseline justify-between gap-3">
          <span className="game-stats-level">This week</span>
          {week.doneCount > 0 && <span className="game-stats-xp">{week.doneCount} done</span>}
        </div>
        <p className="game-stats-note">{note}</p>
      </div>

      {week.current && <QuestEntry lesson={week.current} style={style} href={questHref(week.current.id)} learning />}

      {more > 0 && (
        <details>
          <summary className="cursor-pointer px-1 py-1 t-small font-semibold text-accent">
            {more} more {style.plain ? "waiting" : more === 1 ? "quest waiting" : "quests waiting"}
          </summary>
          <div className="mt-2 space-y-2">
            {week.others.map((lesson) => (
              <QuestEntry key={lesson.id} lesson={lesson} style={style} href={questHref(lesson.id)} learning />
            ))}
          </div>
        </details>
      )}
    </section>
  );
}

/** "3 games", or "3 games and a picture" - whatever this homework holds. */
function taskCount(lesson: Lesson): string {
  const games = lesson.homework?.exercises?.length ?? 0;
  const picture = Boolean(lesson.homework?.imageFile);
  const parts = [games > 0 ? `${games} ${games === 1 ? "game" : "games"}` : null];
  if (picture) parts.push("a picture");
  return parts.filter(Boolean).join(" and ") || "a picture";
}

/** The entry point. The only accented surface on the screen. */
function FocusGoal({ skill }: { skill: Skill }) {
  return (
    <section className="card card-focus overflow-hidden">
      <div className="p-5 sm:p-7">
        <div className="flex items-center gap-3">
          <span aria-hidden className="badge badge-lg">
            1
          </span>
          <p className="t-eyebrow">Start here</p>
        </div>
        <h2 className="t-title mt-4">{skill.topic}</h2>
        <p className="t-body t-muted mt-2 measure">{skill.note}</p>
      </div>

      {skill.practice && (
        <div className="border-t border-line bg-surface px-5 py-5 sm:px-7">
          <p className="t-eyebrow">Try this</p>
          <p className="t-subtitle mt-2 font-normal">{skill.practice}</p>
        </div>
      )}
    </section>
  );
}

/** Listed, not carded - these are next, not now. */
function Minor({ skill, index }: { skill: Skill; index: number }) {
  return (
    <div className="minor">
      <span aria-hidden className="badge badge-sm mt-0.5">
        {index}
      </span>
      <div className="min-w-0">
        <p className="t-body font-medium">{skill.topic}</p>
        <p className="t-small t-muted mt-0.5">{skill.note}</p>
      </div>
    </div>
  );
}

/** A tile that opens something when there is something to open. */
function TileLink({ href, className, children }: { href?: string; className: string; children: React.ReactNode }) {
  return href ? (
    <Link href={href} className={className}>
      {children}
    </Link>
  ) : (
    <div className={className}>{children}</div>
  );
}
