import Link from "next/link";
import { FaceIcon } from "@/components/ui";
import { faceOf } from "@/lib/avatarLook";
import { studentPhotosOpenTo } from "@/lib/tutorList";
import { notFound } from "next/navigation";
import { GroupSettings } from "@/components/GroupSettings";
import { MakeGroupPlan, RestoreButton } from "@/components/GroupsManager";
import { groupFor } from "@/lib/access";
import { GROUP_MIN } from "@/lib/groupRules";
import { GROUP_TABS, namesText, readGroupTab } from "@/lib/groupList";
import { homeworkDone } from "@/lib/homework";
import { lessonTimesText } from "@/lib/lessonTimes";
import { cardReadiness, slideCover, taughtOf } from "@/lib/planList";
import { isOpenPlan, todayCard } from "@/lib/plans";
import { getLesson, listGroupLessons, listPlans, listStudents } from "@/lib/store";
import { plansOpenTo, resourcesOpenTo } from "@/lib/tutorList";
import { visibleLibraryOf } from "@/lib/resources";
import { kindOf } from "@/lib/sourceSteps";
import type { Lesson, LessonPlan } from "@/lib/types";

export const dynamic = "force-dynamic";

/** Homework is read for this many of the latest group lessons. */
const HOMEWORK_LESSONS = 8;

const dateText = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });

/**
 * One group (UI/UX V2, prototype 16, Group Profile): a header, then
 * Overview, Students, Learning plan, Lessons, Homework and Settings. It reads
 * the same records as the rest of the app - the group, its plan, its group
 * lessons and each child's lesson split from them - and keeps nothing of its
 * own. Who took part in a lesson is who was there, never today's members.
 */
export default async function GroupPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ tab?: string }>;
}) {
  const { id } = await params;
  const found = await groupFor(id);
  if (!found || !(await plansOpenTo(found.session.id))) notFound();
  const { group } = found;
  const tab = readGroupTab((await searchParams).tab);

  const [students, plans, allGroupLessons] = await Promise.all([
    listStudents(group.tutorId),
    listPlans(group.tutorId),
    listGroupLessons(),
  ]);
  const nameOf = new Map(students.map((s) => [s.id, s.name]));
  const photos = await studentPhotosOpenTo(group.tutorId);
  const current = students.filter((s) => !s.archivedAt);
  const members = group.studentIds.filter((sid) => current.some((s) => s.id === sid));
  const lessons = allGroupLessons.filter((l) => l.studentGroupId === group.id);
  const plan = plans.find((p) => p.groupId === group.id && isOpenPlan(p));
  const next = plan ? todayCard(plan) : undefined;
  const taught = plan ? taughtOf(plan.cards) : undefined;
  const tooFew = members.length < GROUP_MIN;
  const archived = Boolean(group.archivedAt);
  const who = (ids: string[] | undefined) => namesText((ids ?? []).map((sid) => nameOf.get(sid) ?? "a child no longer on your list"));
  const lessonHref = (l: Lesson) => (l.endedAt ? `/lesson/${l.id}/group` : `/lesson/${l.id}`);

  return (
    <div className="stack-lg max-w-4xl">
      <header className="stack-sm">
        <Link href="/groups" className="t-small t-muted hover:underline">
          ← All groups
        </Link>
        <div className="v2-group-card">
          <span className="v2-faces" aria-hidden>
            {members.slice(0, 4).map((sid) => (
              <FaceIcon key={sid} face={faceOf("student", students.find((s) => s.id === sid), photos)} className="v2-who-avatar" />
            ))}
          </span>
          <span className="min-w-0">
            <h1 className="t-title">{group.name}</h1>
            <span className="block t-small t-muted">
              {who(members) || "No children"}
              {group.lessonTimes?.slots.length ? ` · ${lessonTimesText(group.lessonTimes)}` : ""}
            </span>
          </span>
          <span className="v2-group-go">
            {archived ? (
              <RestoreButton id={group.id} />
            ) : (
              !tooFew && (
                <Link href={`/lesson/new?group=${group.id}`} className="btn btn-primary">
                  New lesson
                </Link>
              )
            )}
          </span>
        </div>
        {archived && <p className="note note-quiet">This group is archived. Its lessons and history are kept.</p>}
      </header>

      <nav className="v2-tabs" aria-label="Group">
        {GROUP_TABS.map((t) => (
          <Link
            key={t.id}
            href={t.id === "overview" ? `/groups/${group.id}` : `/groups/${group.id}?tab=${t.id}`}
            aria-current={tab === t.id ? "page" : undefined}
          >
            {t.label}
          </Link>
        ))}
      </nav>

      {tab === "overview" && (
        <div className="v2-plan-layout">
          <div className="stack">
            {tooFew && !archived && (
              <p className="note note-warn">
                Only {members.length} {members.length === 1 ? "child is" : "children are"} left. Add a child in{" "}
                <Link href={`/groups/${group.id}?tab=settings`} className="underline">
                  Settings
                </Link>{" "}
                to teach the group again.
              </p>
            )}
            <section className="card card-focus card-pad stack-sm" aria-labelledby="next-title">
              <h2 id="next-title" className="t-subtitle">
                Next lesson
              </h2>
              {plan && next ? (
                <>
                  <p>
                    {next.topic}{" "}
                    <span className={`v2-state v2-state-${cardReadiness(next)!.tone}`}>{cardReadiness(next)!.text}</span>
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <Link href={`/plans/${plan.id}/${next.id}`} className="btn btn-primary">
                      {next.materials ? "Open and teach" : "Open and prepare"}
                    </Link>
                  </div>
                </>
              ) : (
                <>
                  <p className="t-small t-muted">
                    {plan ? "Every lesson in the plan is taught or moved." : "No plan yet: start a lesson on any topic, or make a plan."}
                  </p>
                  {!archived && !tooFew && (
                    <div className="flex flex-wrap gap-2">
                      <Link href={`/lesson/new?group=${group.id}`} className="btn btn-quiet">
                        New lesson
                      </Link>
                      {!plan && <MakeGroupPlan groupId={group.id} />}
                    </div>
                  )}
                </>
              )}
            </section>
            <section className="card card-pad stack-sm" aria-labelledby="recent-title">
              <h2 id="recent-title" className="t-subtitle">
                Recent lessons
              </h2>
              {lessons.length ? (
                <ul className="rows">
                  {lessons.slice(0, 3).map((l) => (
                    <li key={l.id} className="row py-2">
                      <span className="min-w-0">
                        <Link href={lessonHref(l)} className="font-semibold hover:underline">
                          {l.title}
                        </Link>
                        <span className="block t-caption t-muted">
                          {dateText(l.createdAt)} · {who(l.groupStudentIds)}
                        </span>
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="t-small t-muted">No lessons with this group yet.</p>
              )}
            </section>
          </div>
          <aside className="stack">
            <section className="card card-pad stack-sm">
              <h2 className="t-subtitle">Learning plan</h2>
              {plan && taught ? (
                <>
                  <p className="t-small">
                    {taught.taught} of {taught.planned} planned lessons taught
                  </p>
                  {taught.planned > 0 && (
                    <span className="v2-progress" aria-hidden>
                      <span style={{ width: `${Math.round((taught.taught / taught.planned) * 100)}%` }} />
                    </span>
                  )}
                  <Link href={`/plans/${plan.id}`} className="btn btn-ghost btn-sm self-start">
                    Open plan
                  </Link>
                </>
              ) : (
                <p className="t-small t-muted">No plan yet.</p>
              )}
            </section>
            {group.objectives && (
              <section className="card card-pad stack-sm">
                <h2 className="t-subtitle">Together</h2>
                <p className="t-small">{group.objectives}</p>
              </section>
            )}
            <section className="card card-pad stack-sm">
              <h2 className="t-subtitle">Children</h2>
              <ul className="stack-sm">
                {members.map((sid) => (
                  <li key={sid}>
                    <Link href={`/student/${sid}`} className="t-small hover:underline">
                      {nameOf.get(sid)}
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          </aside>
        </div>
      )}

      {tab === "students" && (
        <section className="card card-pad stack" aria-labelledby="students-title">
          <h2 id="students-title" className="t-subtitle">
            Students
          </h2>
          <ul className="rows">
            {members.map((sid) => {
              const since = group.membership?.find((m) => m.studentId === sid && !m.to)?.from;
              return (
                <li key={sid} className="row py-3">
                  <span className="min-w-0">
                    <Link href={`/student/${sid}`} className="font-semibold hover:underline">
                      {nameOf.get(sid)}
                    </Link>
                    <span className="block t-caption t-muted">
                      {since ? `In the group since ${dateText(since)}` : `In the group since ${dateText(group.createdAt)}`}
                    </span>
                  </span>
                  <Link href={`/student/${sid}`} className="btn btn-ghost btn-sm">
                    Profile
                  </Link>
                </li>
              );
            })}
          </ul>
          {(() => {
            const left = (group.membership ?? []).filter((m) => m.to && !members.includes(m.studentId));
            return left.length ? (
              <div className="stack-sm">
                <h3 className="label">No longer in the group</h3>
                <ul className="stack-sm">
                  {left.map((m) => (
                    <li key={`${m.studentId}-${m.from}`} className="t-small t-muted">
                      {nameOf.get(m.studentId) ?? "A child no longer on your list"} · {dateText(m.from)} to {dateText(m.to!)}
                    </li>
                  ))}
                </ul>
              </div>
            ) : null;
          })()}
          <p className="t-caption t-muted">
            Each child keeps one profile, for the group and their own lessons. Add or remove children in{" "}
            <Link href={`/groups/${group.id}?tab=settings`} className="underline">
              Settings
            </Link>
            ; past lessons keep who was there.
          </p>
        </section>
      )}

      {tab === "plan" && (
        <section className="card card-pad stack" aria-labelledby="plan-title">
          <h2 id="plan-title" className="t-subtitle">
            Learning plan
          </h2>
          {plan && taught ? (
            <>
              <p className="t-small">
                {taught.taught} of {taught.planned} planned lessons taught. Taught means given, not mastered.
              </p>
              <ol className="rows">
                {plan.cards
                  .filter((c) => c.status === "planned")
                  .slice(0, 6)
                  .map((c, i) => {
                    const ready = cardReadiness(c)!;
                    return (
                      <li key={c.id} className="row py-2">
                        <span className="min-w-0">
                          <Link href={`/plans/${plan.id}/${c.id}`} className="font-semibold hover:underline">
                            {i === 0 ? "Next: " : ""}
                            {c.topic}
                          </Link>
                        </span>
                        <span className={`v2-state v2-state-${ready.tone}`}>{ready.text}</span>
                      </li>
                    );
                  })}
              </ol>
              <Link href={`/plans/${plan.id}`} className="btn btn-primary self-start">
                Open plan
              </Link>
            </>
          ) : (
            <>
              <p className="t-small t-muted">This group has no plan yet. A plan lays out its lessons in order.</p>
              {!archived && !tooFew && (
                <div>
                  <MakeGroupPlan groupId={group.id} primary />
                </div>
              )}
            </>
          )}
        </section>
      )}

      {tab === "lessons" && (
        <section className="card card-pad stack" aria-labelledby="lessons-title">
          <h2 id="lessons-title" className="t-subtitle">
            Lessons
          </h2>
          {lessons.length ? (
            <ul className="rows">
              {lessons.map((l) => (
                <li key={l.id} className="row py-3">
                  <span className="min-w-0">
                    <Link href={lessonHref(l)} className="font-semibold hover:underline">
                      {l.title}
                    </Link>
                    <span className="block t-caption t-muted">
                      {dateText(l.createdAt)} · {who(l.groupStudentIds)}
                    </span>
                  </span>
                  <span className={l.endedAt ? "v2-state v2-state-done" : "v2-state v2-state-info"}>
                    {l.endedAt ? "Taught" : "Not finished"}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="t-small t-muted">No lessons with this group yet.</p>
          )}
        </section>
      )}

      {tab === "homework" && <HomeworkTab lessons={lessons.slice(0, HOMEWORK_LESSONS)} nameOf={nameOf} />}

      {tab === "materials" && (
        <MaterialsTab
          plans={plans.filter((p) => p.groupId === group.id)}
          tutorId={group.tutorId}
          openPlanId={plan?.id}
        />
      )}

      {tab === "settings" && (
        <section className="card card-pad stack" aria-labelledby="settings-title">
          <h2 id="settings-title" className="t-subtitle">
            Settings
          </h2>
          {archived ? (
            <p className="t-small t-muted">Restore the group to change it.</p>
          ) : (
            <GroupSettings group={group} students={current.map((s) => ({ id: s.id, name: s.name }))} />
          )}
        </section>
      )}
    </div>
  );
}

/**
 * Homework, child by child, for the latest group lessons: read from the
 * lesson made for each child when the group lesson was split. Handed in is
 * not the same as learned, and nothing is ranked.
 */
async function HomeworkTab({ lessons, nameOf }: { lessons: Lesson[]; nameOf: Map<string, string> }) {
  const rows = await Promise.all(
    lessons.map(async (l) => ({
      lesson: l,
      kids: (await Promise.all((l.groupLessonIds ?? []).map((cid) => getLesson(cid)))).filter(
        (c): c is Lesson => Boolean(c),
      ),
    })),
  );
  const any = rows.some((r) => r.kids.length);
  return (
    <section className="card card-pad stack" aria-labelledby="homework-title">
      <h2 id="homework-title" className="t-subtitle">
        Homework
      </h2>
      {!any ? (
        <p className="t-small t-muted">
          No homework yet. After a group lesson, each child gets their own lesson and homework from it.
        </p>
      ) : (
        rows
          .filter((r) => r.kids.length)
          .map(({ lesson, kids }) => (
            <div key={lesson.id} className="stack-sm">
              <h3 className="font-semibold">
                {lesson.title} <span className="t-caption t-muted">· {dateText(lesson.createdAt)}</span>
              </h3>
              <ul className="rows">
                {kids.map((k) => {
                  const state = homeworkDone(k.homework)
                    ? { text: "Handed in", tone: "done" }
                    : k.homework?.sentAt
                      ? { text: "Sent", tone: "info" }
                      : { text: "Not sent", tone: "quiet" };
                  return (
                    <li key={k.id} className="row py-2">
                      <Link href={`/lesson/${k.id}/review`} className="t-small hover:underline">
                        {nameOf.get(k.studentId) ?? "A child no longer on your list"}
                      </Link>
                      <span className={`v2-state v2-state-${state.tone}`}>{state.text}</span>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))
      )}
    </section>
  );
}

/**
 * The group's materials (UI/UX V2 Groups 6 and 12): the lessons prepared in
 * its plans, with their first slide, and the teaching resources those lessons
 * use - links to what is already there, never a copy. Resources only where
 * they are open to this tutor and still visible to them.
 */
async function MaterialsTab({ plans, tutorId, openPlanId }: { plans: LessonPlan[]; tutorId: string; openPlanId?: string }) {
  // The open plan first, then older ones, newest first.
  const ordered = [...plans].sort((a, b) => Number(b.id === openPlanId) - Number(a.id === openPlanId) || b.createdAt.localeCompare(a.createdAt));
  const prepared = ordered.flatMap((p) =>
    p.cards
      .filter((c) => c.materials?.slides?.length)
      .map((c) => ({ plan: p, card: c, cover: slideCover(c)! })),
  );
  const library = (await resourcesOpenTo(tutorId)) ? await visibleLibraryOf(tutorId) : [];
  const byId = new Map(library.map((r) => [r.id, r]));
  const usedIds = [...new Set(prepared.flatMap(({ card }) => (card.resources ?? []).filter((a) => a.use !== "excluded").map((a) => a.id)))];
  const resources = usedIds.flatMap((rid) => {
    const r = byId.get(rid);
    return r && !r.deletedAt ? [r] : [];
  });

  return (
    <div className="stack-lg">
      <section className="card card-pad stack" aria-labelledby="prepared-title">
        <div>
          <h2 id="prepared-title" className="t-subtitle">
            Prepared lessons
          </h2>
          <p className="t-small t-muted">Lessons with their slides written, from this group&rsquo;s plans.</p>
        </div>
        {prepared.length ? (
          <ul className="v2-group-mats">
            {prepared.map(({ plan, card, cover }) => (
              <li key={`${plan.id}:${card.id}`} className="v2-group-mat">
                <Link href={`/plans/${plan.id}/${card.id}`} className="v2-plan-cover" aria-label={`Open "${card.topic || "Untitled lesson"}"`}>
                  {cover.src ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={cover.src} alt="" loading="lazy" />
                  ) : (
                    <>
                      {cover.emoji && <span className="v2-lib-emoji" aria-hidden>{cover.emoji}</span>}
                      <span className="v2-lib-cover-title">{cover.title}</span>
                    </>
                  )}
                </Link>
                <span className="block font-semibold truncate">{card.topic || "Untitled lesson"}</span>
                <span className="block t-caption t-muted">
                  {card.materials!.slides.length} slides · {card.status === "done" ? "taught" : "not taught yet"}
                  {plan.id !== openPlanId ? " · an earlier plan" : ""}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="t-small t-muted">No lesson has its slides yet. They are written when a lesson in the plan is opened.</p>
        )}
      </section>
      {library.length > 0 || resources.length > 0 ? (
        <section className="card card-pad stack" aria-labelledby="group-res-title">
          <div>
            <h2 id="group-res-title" className="t-subtitle">
              Teaching resources
            </h2>
            <p className="t-small t-muted">Books, files and videos these lessons use. They live in Resources; nothing is copied.</p>
          </div>
          {resources.length ? (
            <ul className="rows">
              {resources.map((r) => (
                <li key={r.id} className="row py-3">
                  <Link href={`/resources/${r.id}`} className="font-semibold hover:underline min-w-0 truncate">
                    {r.title}
                  </Link>
                  <span className="t-caption t-muted">{kindOf(r)}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="t-small t-muted">None of these lessons uses a resource yet. Attach one to a lesson in the plan.</p>
          )}
        </section>
      ) : null}
    </div>
  );
}
