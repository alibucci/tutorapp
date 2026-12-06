import Link from "next/link";
import { notFound } from "next/navigation";
import { PlanBoard } from "@/components/plans/PlanBoard";
import { ChevronLeft } from "@/components/ui";
import { isBuilding, isDrafting, isSuggesting, planFor, studentsOf } from "@/lib/plans";
import { PROGRAMME } from "@/lib/christianity";
import { nextLiveStory, storyOpen } from "@/lib/storySlides";
import { characterOpenTo } from "@/lib/character";
import { planEngineOpenTo } from "@/lib/tutorList";
import { CHARACTER_CATEGORIES } from "@/lib/types";

export const dynamic = "force-dynamic";

export default async function PlanPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const found = await planFor(id);
  if (!found) notFound();
  const { plan } = found;
  const { students, group } = await studentsOf(plan);
  const name = group?.name ?? students[0]?.name ?? "Plan";
  // The Bible story track: only while the programme is open to this tutor and
  // switched on for every child here. Otherwise its cards are not shown.
  const open = await storyOpen(plan.tutorId, students);
  const shown = open ? plan : { ...plan, cards: plan.cards.filter((c) => !c.story) };
  const next = open ? nextLiveStory(students) : undefined;
  // Character Development (F09-T06): a pilot track, tutor-picked by category - no per-child switch to check.
  const characterOpen = await characterOpenTo(plan.tutorId);
  // Goals, milestones and objectives (F08-T02): a pilot, for tutors on PLAN_ENGINE_TUTORS.
  const engineOpen = await planEngineOpenTo(plan.tutorId);

  return (
    <div className="stack-lg max-w-3xl">
      <header className="flex items-center gap-2 -ml-3">
        <Link href="/plans" aria-label="Back to plans" className="grid h-11 w-11 shrink-0 place-items-center rounded-[var(--radius)]">
          <ChevronLeft />
        </Link>
        <span className="min-w-0">
          <h1 className="t-title truncate">{name}</h1>
          <p className="t-small t-muted">
            {group ? students.map((s) => s.name).join(", ") : "One child"}
          </p>
        </span>
      </header>
      <PlanBoard
        plan={shown}
        stories={
          open
            ? {
                next: next ? { id: next.id, title: next.title } : null,
                all: PROGRAMME.filter((c) => c.approved).map((c) => ({ id: c.id, title: c.title })),
                on: students.map((s) => s.name),
              }
            : undefined
        }
        characters={characterOpen ? { categories: CHARACTER_CATEGORIES } : undefined}
        building={plan.cards.filter(isBuilding).map((c) => c.id)}
        suggesting={isSuggesting(plan)}
        engine={engineOpen ? { drafting: isDrafting(plan) } : undefined}
      />
    </div>
  );
}
