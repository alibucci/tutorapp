import Link from "next/link";
import { cardReadiness } from "@/lib/planList";
import type { PlanCard } from "@/lib/types";

/**
 * The next lesson, from the page of the one just taught (UI/UX V2, After the
 * lesson): the plan's next lesson when there is a plan, otherwise a new
 * lesson for the same child. The ideas for it are the summary's own.
 */
export function NextLessonCard({
  studentId,
  plan,
}: {
  studentId: string;
  plan?: { id: string; next?: Pick<PlanCard, "id" | "topic" | "materials" | "building" | "buildError"> };
}) {
  const next = plan?.next;
  const ready = cardReadiness(next);
  return (
    <section className="card card-pad stack-sm" aria-labelledby="next-lesson-title">
      <h2 id="next-lesson-title" className="t-subtitle">
        Next lesson
      </h2>
      {plan && next && ready ? (
        <p className="t-small">
          From the plan: <span className="font-semibold">{next.topic}</span>{" "}
          <span className={`v2-state v2-state-${ready.tone}`}>{ready.text}</span>
        </p>
      ) : (
        <p className="t-small t-muted">
          {plan ? "Every lesson in the plan is taught or moved." : "No plan for this child: start the next lesson from the summary's ideas."}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        {plan && next ? (
          <Link href={`/plans/${plan.id}/${next.id}`} className="btn btn-primary">
            {next.materials ? "Open the next lesson" : "Prepare the next lesson"}
          </Link>
        ) : (
          <Link href={`/lesson/new?student=${studentId}`} className="btn btn-primary">
            Prepare the next lesson
          </Link>
        )}
        {plan && (
          <Link href={`/plans/${plan.id}`} className="btn btn-quiet">
            Review the plan
          </Link>
        )}
      </div>
    </section>
  );
}
