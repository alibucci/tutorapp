"use client";

import { useEffect, useState } from "react";

export type OutlineStep = { id: string; title: string; minutes: number; instructions: string; optional?: boolean };

/**
 * The lesson's outline while teaching (UI/UX V2, Live lesson items 4 and 9):
 * the planned activities in order, the one the tutor is on, and what to do
 * in it. Which step is "now" is the tutor's own marker, kept in this browser
 * tab only: it is not a record of what was taught and nothing is saved.
 */
export function LessonOutline({ lessonId, steps }: { lessonId: string; steps: OutlineStep[] }) {
  const key = `outline-step:${lessonId}`;
  const [at, setAt] = useState(0);

  useEffect(() => {
    const kept = Number(sessionStorage.getItem(key));
    // eslint-disable-next-line react-hooks/set-state-in-effect -- one read of this tab's marker after the first paint
    if (Number.isInteger(kept) && kept > 0 && kept < steps.length) setAt(kept);
  }, [key, steps.length]);

  function go(next: number) {
    const i = Math.max(0, Math.min(steps.length - 1, next));
    setAt(i);
    sessionStorage.setItem(key, String(i));
  }

  if (!steps.length) return null;
  const now = steps[at];
  const planned = steps.filter((s) => !s.optional).reduce((n, s) => n + s.minutes, 0);

  return (
    <details className="card v2-outline" open>
      <summary>
        <span className="t-subtitle font-semibold">Lesson outline</span>
        <span className="t-caption t-muted">
          Step {at + 1} of {steps.length} · about {planned} min planned
        </span>
      </summary>
      <ol className="v2-outline-steps" aria-label="Steps">
        {steps.map((s, i) => (
          <li key={s.id} className={i < at ? "v2-step-done" : i === at ? "v2-step-now" : undefined}>
            <button type="button" onClick={() => go(i)} aria-current={i === at ? "step" : undefined}>
              <span className="v2-step-dot" aria-hidden>
                {i < at ? "✓" : i + 1}
              </span>
              <span className="min-w-0 flex-1 truncate">{s.title}</span>
              <span className="t-caption t-muted">{s.optional ? "if time" : `${s.minutes} min`}</span>
            </button>
          </li>
        ))}
      </ol>
      {now.instructions && <p className="t-small v2-outline-now">{now.instructions}</p>}
      <div className="flex flex-wrap justify-between gap-2">
        <button type="button" className="btn btn-ghost btn-sm" disabled={at === 0} onClick={() => go(at - 1)}>
          Back
        </button>
        <button type="button" className="btn btn-quiet btn-sm" disabled={at === steps.length - 1} onClick={() => go(at + 1)}>
          Next step
        </button>
      </div>
      <p className="t-caption t-muted">The plan, not a record: marking a step here saves nothing.</p>
    </details>
  );
}
