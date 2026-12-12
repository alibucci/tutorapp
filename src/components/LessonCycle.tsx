import Link from "next/link";
import type { CycleStage } from "@/lib/lessonCycle";

/**
 * The lesson's five steps as a strip (lessonCycle.ts): done ones ticked, the
 * one waiting outlined, the page being viewed marked for screen readers.
 */
export function LessonCycle({ stages }: { stages: CycleStage[] }) {
  return (
    <ol className="v2-cycle" aria-label="Where this lesson is">
      {stages.map((s, i) => (
        <li key={s.id} className={`v2-cycle-${s.state}`} aria-current={s.current ? "step" : undefined}>
          <b aria-hidden>{s.state === "done" ? "✓" : i + 1}</b>
          {s.href ? <Link href={s.href}>{s.label}</Link> : <span>{s.label}</span>}
          <span className="sr-only">{s.state === "done" ? " (done)" : s.state === "now" ? " (next)" : ""}</span>
        </li>
      ))}
    </ol>
  );
}
