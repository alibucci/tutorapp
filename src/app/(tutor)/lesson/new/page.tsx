import { NewLessonForm } from "@/components/NewLessonForm";
import { requireSession } from "@/lib/auth";
import { groupUsable } from "@/lib/groups";
import { cardReadiness } from "@/lib/planList";
import { isOpenPlan, planFor, studentsOf, todayCard } from "@/lib/plans";
import { listGroups, listPlans, listStudents } from "@/lib/store";
import { plansOpenTo, studentPhotosOpenTo } from "@/lib/tutorList";

export const dynamic = "force-dynamic";

export default async function NewLessonPage({
  searchParams,
}: {
  searchParams: Promise<{ plan?: string; card?: string; student?: string; group?: string }>;
}) {
  const session = await requireSession();
  const students = await listStudents(session.id);
  const open = await plansOpenTo(session.id);
  // Saved groups, for the tutors who have them: one tap fills in the children.
  const groups = open
    ? (await listGroups(session.id)).filter(groupUsable).map((g) => ({
        id: g.id,
        name: g.name,
        studentIds: g.studentIds.filter((id) => students.some((s) => s.id === id && !s.archivedAt)),
      }))
    : undefined;

  // Started from a plan card: the children and the title come from the plan.
  const { plan: planId, card: cardId, student: picked, group: pickedGroup } = await searchParams;
  let fromPlan: { planId: string; cardId: string; title: string; studentIds: string[] } | undefined;
  if (open && planId && cardId) {
    const found = await planFor(planId);
    const card = found?.plan.cards.find((c) => c.id === cardId);
    if (found && card) {
      const { students: kids } = await studentsOf(found.plan);
      fromPlan = { planId, cardId, title: card.topic, studentIds: kids.map((k) => k.id) };
    }
  }
  // From a student's page: that child, picked already - only if they are this tutor's own.
  const studentId = students.find((s) => s.id === picked && !s.archivedAt)?.id;
  // From a group's page: that group, picked already - only one of this tutor's usable groups.
  const groupId = groups?.find((g) => g.id === pickedGroup && g.studentIds.length > 1)?.id;
  // Each child's and group's open plan with its next lesson: "Continue the plan" in one tap.
  const plans: Record<string, { planId: string; next?: { id: string; topic: string; ready: string; materials: boolean } }> = {};
  if (open) {
    for (const p of (await listPlans(session.id)).filter(isOpenPlan)) {
      const owner = p.studentId ?? p.groupId;
      if (!owner) continue;
      const next = todayCard(p);
      plans[owner] = {
        planId: p.id,
        ...(next && { next: { id: next.id, topic: next.topic, ready: cardReadiness(next)!.text, materials: Boolean(next.materials) } }),
      };
    }
  }
  return (
    <NewLessonForm
      students={students}
      photos={await studentPhotosOpenTo(session.id)}
      groups={groups}
      fromPlan={fromPlan}
      studentId={studentId}
      groupId={groupId}
      plans={open ? plans : undefined}
    />
  );
}
