import Link from "next/link";
import { notFound } from "next/navigation";
import { NewPlanPicker } from "@/components/plans/NewPlanPicker";
import { PlansBrowser } from "@/components/plans/PlansBrowser";
import { requireSession } from "@/lib/auth";
import { groupUsable } from "@/lib/groups";
import { cardReadiness, planShelf, slideCover, taughtOf, type PlanItem } from "@/lib/planList";
import { faceOf } from "@/lib/avatarLook";
import { isOpenPlan, studentsOf, todayCard } from "@/lib/plans";
import { LEVELS } from "@/lib/profile";
import { listGroups, listPlans, listStudents } from "@/lib/store";
import { plansOpenTo, studentPhotosOpenTo } from "@/lib/tutorList";

export const dynamic = "force-dynamic";

/** "Beginner (A1)" -> "A1". */
const levelOf = (id: string | undefined) => LEVELS.find((l) => l.id === id)?.label.match(/\(([^)]+)\)/)?.[1];

/**
 * Plans (UI/UX V2, prototype 11): New plan open on the page, then every
 * plan by state - Active, Paused, Completed, Archived - with its next lesson,
 * whether that lesson is ready, and how many lessons have been taught.
 */
export default async function PlansPage() {
  const session = await requireSession();
  if (!(await plansOpenTo(session.id))) notFound();
  const [plans, students, groups] = await Promise.all([
    listPlans(session.id),
    listStudents(session.id),
    listGroups(session.id),
  ]);

  const photos = await studentPhotosOpenTo(session.id);
  const items: PlanItem[] = await Promise.all(
    plans.map(async (p) => {
      const { students: kids, group } = await studentsOf(p);
      const next = todayCard(p);
      const ready = cardReadiness(next);
      const level = kids.length === 1 ? levelOf(kids[0].profile?.level) : undefined;
      return {
        id: p.id,
        href: `/plans/${p.id}`,
        name: group?.name ?? kids[0]?.name ?? "Plan",
        kind: p.groupId ? ("group" as const) : ("one" as const),
        studentIds: kids.map((k) => k.id),
        detail: group
          ? `Group · ${kids.map((k) => k.name.split(/\s+/)[0]).join(", ") || "no children"}`
          : [p.goals?.find((g) => !g.retiredAt)?.text, level].filter(Boolean).join(" · ") || "One child",
        shelf: planShelf(p),
        ...(p.lifecycle === "draft" && { note: "Draft" }),
        ...(p.lifecycle === "superseded" && { note: "Replaced by a newer plan" }),
        ...(next && ready && { next: { topic: next.topic, ready, ...(slideCover(next) && { cover: slideCover(next) }) } }),
        ...(!group && kids[0] && { face: faceOf("student", kids[0], photos) }),
        ...taughtOf(p.cards),
        createdAt: p.createdAt,
      };
    }),
  );

  // The Students filter (FF-006): every child with a plan, in name order.
  // Two children with the same name are told apart by age and level.
  const withPlans = new Set(items.flatMap((i) => i.studentIds ?? []));
  const named = students.filter((s) => withPlans.has(s.id)).sort((a, b) => a.name.localeCompare(b.name));
  const roster = named.map((s) => ({
    id: s.id,
    name: s.name,
    ...(named.filter((o) => o.name === s.name).length > 1 && {
      hint: [s.profile?.age ? `${s.profile.age} y` : "", levelOf(s.profile?.level) ?? "", s.archivedAt ? "archived" : ""].filter(Boolean).join(" · ") || `added ${s.createdAt.slice(0, 10)}`,
    }),
  }));

  // Who has an open plan already: New plan says so, and opens that one.
  const taken = plans.filter(isOpenPlan).flatMap((p) => [p.studentId, p.groupId].filter((x): x is string => Boolean(x)));

  return (
    <div className="stack-lg">
      <header className="v2-plans-head">
        <div className="min-w-0">
          <h1 className="t-display">Plans</h1>
          <p className="t-body t-muted mt-2">
            Lessons ready before you teach them: words, slides and notes, built for the child or the group.
          </p>
        </div>
      </header>

      {!students.some((s) => !s.archivedAt) ? (
        <p className="note note-quiet">Add a student first: a plan is built for a child or a group.</p>
      ) : (
        <NewPlanPicker
          inline
          students={students.filter((s) => !s.archivedAt).map((s) => ({ id: s.id, name: s.name }))}
          groups={groups.filter(groupUsable).map((g) => ({ id: g.id, name: g.name }))}
          taken={taken}
        />
      )}

      <PlansBrowser items={items} roster={roster} />

      <p className="t-small t-muted">
        <Link href="/library" className="underline">Lesson library</Link> - every lesson you have had written, to use
        again. <Link href="/groups" className="underline">Groups</Link> - a name and the children in it, picked in one tap.
      </p>
    </div>
  );
}
