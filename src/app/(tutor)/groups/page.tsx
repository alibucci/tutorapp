import { notFound } from "next/navigation";
import { faceOf } from "@/lib/avatarLook";
import { GroupsBrowser } from "@/components/GroupsManager";
import { requireSession } from "@/lib/auth";
import { GROUP_MIN } from "@/lib/groupRules";
import type { GroupItem } from "@/lib/groupList";
import { lessonTimesText } from "@/lib/lessonTimes";
import { cardReadiness, taughtOf } from "@/lib/planList";
import { isOpenPlan, todayCard } from "@/lib/plans";
import { listGroupLessons, listGroups, listPlans, listStudents } from "@/lib/store";
import { plansOpenTo, studentPhotosOpenTo } from "@/lib/tutorList";

export const dynamic = "force-dynamic";

/**
 * Groups (UI/UX V2, prototype 16): how many groups and children, then each
 * group with who is in it, when it meets, its plan's progress and the next
 * step. A group's own page (/groups/[id]) holds the rest.
 */
export default async function GroupsPage() {
  const session = await requireSession();
  if (!(await plansOpenTo(session.id))) notFound();
  const [groups, students, plans, groupLessons] = await Promise.all([
    listGroups(session.id),
    listStudents(session.id),
    listPlans(session.id),
    listGroupLessons(),
  ]);
  const current = students.filter((s) => !s.archivedAt);
  const nameOf = new Map(current.map((s) => [s.id, s.name]));
  const photos = await studentPhotosOpenTo(session.id);
  const faceById = new Map(current.map((s) => [s.id, faceOf("student", s, photos)]));

  const items: GroupItem[] = groups.map((g) => {
    const members = g.studentIds.filter((id) => nameOf.has(id)).map((id) => ({ id, name: nameOf.get(id)!, face: faceById.get(id) }));
    const plan = plans.find((p) => p.groupId === g.id && isOpenPlan(p));
    const next = plan ? todayCard(plan) : undefined;
    const taught = plan ? taughtOf(plan.cards) : undefined;
    const lessons = groupLessons.filter((l) => l.studentGroupId === g.id);
    return {
      id: g.id,
      name: g.name,
      members,
      ...(g.lessonTimes?.slots.length && { times: lessonTimesText(g.lessonTimes) }),
      ...(g.objectives && { objectives: g.objectives }),
      archived: Boolean(g.archivedAt),
      tooFew: members.length < GROUP_MIN,
      slots: (g.lessonTimes?.slots ?? []).map((s) => ({ day: s.day, time: s.time })),
      ...(plan &&
        taught && {
          plan: {
            id: plan.id,
            ...taught,
            ...(next && { next: { topic: next.topic, ready: cardReadiness(next)! } }),
          },
        }),
      ...(lessons[0] && { lastLessonAt: lessons[0].createdAt }),
      lessons: lessons.length,
    };
  });

  return (
    <div className="stack-lg max-w-4xl">
      <header>
        <h1 className="t-title">Groups</h1>
        <p className="t-small t-muted">A name and the children in it. Pick it in one tap for a lesson or a plan.</p>
      </header>
      <GroupsBrowser items={items} students={current.map((s) => ({ id: s.id, name: s.name }))} />
    </div>
  );
}
