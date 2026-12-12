import Link from "next/link";
import { notFound } from "next/navigation";
import { LibraryList, type LibraryRow } from "@/components/plans/LibraryList";
import { requireSession } from "@/lib/auth";
import { packFresh } from "@/lib/planShared";
import { isOpenPlan, planName } from "@/lib/plans";
import { listPlans } from "@/lib/store";
import { plansOpenTo, resourcesOpenTo } from "@/lib/tutorList";

export const dynamic = "force-dynamic";

/**
 * Every lesson this tutor has had written, to find and use again rather than
 * write again. Personal: nobody else's lessons are here, and nothing in a
 * lesson names a child.
 */
export default async function LibraryPage() {
  const session = await requireSession();
  if (!(await plansOpenTo(session.id))) notFound();
  const [plans, resources] = await Promise.all([listPlans(session.id), resourcesOpenTo(session.id)]);
  const rows: LibraryRow[] = [];
  for (const plan of plans) {
    for (const card of plan.cards) {
      // Bible stories stay out of the library (and its shared future).
      if (!card.materials?.slides.length || card.story) continue;
      rows.push({
        planId: plan.id,
        cardId: card.id,
        topic: card.topic,
        words: card.words,
        goal: card.goal,
        ages: card.audience?.ages ?? [],
        level: card.audience?.level,
        mark: card.mark,
        slides: card.materials.slides.length,
        minutes: plan.durationMinutes,
        cover: { title: card.materials.slides[0].title, ...(card.materials.slides[0].emoji && { emoji: card.materials.slides[0].emoji }) },
        fresh: packFresh(card),
        builtAt: card.materials.builtAt,
      });
    }
  }
  rows.sort((a, b) => b.builtAt.localeCompare(a.builtAt));
  const targets = await Promise.all(
    plans.filter(isOpenPlan).map(async (p) => ({ id: p.id, name: await planName(p) })),
  );

  return (
    <div className="stack-lg">
      <header>
        <h1 className="t-display">Lesson library</h1>
        <p className="t-body t-muted mt-2">Every lesson you have had written. Use one again instead of starting over.</p>
      </header>
      {resources && (
        <nav className="v2-tabs" aria-label="Your materials">
          <Link href="/resources">Teaching resources</Link>
          <Link href="/library" aria-current="page">
            Lesson library
          </Link>
        </nav>
      )}
      <LibraryList rows={rows} plans={targets} />
    </div>
  );
}
