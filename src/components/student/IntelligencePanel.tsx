import Link from "next/link";
import { SOURCE_LABEL, confirmedFacts, historyOf, observedSummary, whoText, type Provenance } from "@/lib/intelligence";
import type { Lesson, Student } from "@/lib/types";

const DATE = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric" });

/**
 * Student Intelligence (UI/UX V2 screen 26, requirement 10): what you
 * confirmed, with where each fact came from; what the lessons observed; and
 * - below, in their own panel - what the app only suggests. Corrections go
 * through the forms and screens that already exist; the history is read-only.
 */
export function IntelligencePanel({
  student,
  viewerId,
  lessons,
  children,
}: {
  student: Student;
  viewerId: string;
  lessons: Pick<Lesson, "id" | "title">[];
  /** The app's suggestions (SuggestionsPanel), where continuous learning is open. */
  children?: React.ReactNode;
}) {
  const facts = confirmedFacts(student);
  const observed = observedSummary(student);
  const history = historyOf(student.memoryLog);
  const titleOf = new Map(lessons.map((l) => [l.id, l.title]));

  const from = (p: Provenance) => {
    if (p.kind === "unknown") return "Set before changes were logged";
    const when = DATE.format(new Date(p.at));
    const who = whoText(p.by, viewerId);
    if (p.kind === "suggestion") {
      const lesson = p.lessonId && titleOf.get(p.lessonId);
      return `A suggestion ${who === "you" ? "you" : who} accepted, ${when}${lesson ? ` · from “${lesson}”` : ""}`;
    }
    return `Set by ${who}, ${when}`;
  };

  return (
    <div className="stack-lg">
      <div>
        <h2 className="t-title">Student intelligence</h2>
        <p className="t-small t-muted">
          What you confirmed, what the lessons showed, and what the app only suggests - kept apart, each with where it came from.
        </p>
      </div>

      <section className="stack-sm" aria-labelledby="si-confirmed">
        <h3 id="si-confirmed" className="t-subtitle">
          Confirmed by you
        </h3>
        {facts.length ? (
          <ul className="card rows">
            {facts.map((f) => (
              <li key={f.key} className="row py-3 v2-si-fact">
                <span className="min-w-0">
                  <span className="block t-caption t-muted">{f.label}</span>
                  <span className="block">{f.value}</span>
                  <span className="block t-caption t-muted">{from(f.from)}</span>
                </span>
                <a href={f.section === "profile" ? "#settings-profile" : "#settings-teaching"} className="btn btn-ghost btn-sm">
                  Change
                </a>
              </li>
            ))}
          </ul>
        ) : (
          <p className="empty">Nothing on the profile yet. Add what you know under Student profile and Learning preferences.</p>
        )}
      </section>

      <section className="stack-sm" aria-labelledby="si-observed">
        <h3 id="si-observed" className="t-subtitle">
          Observed in lessons
        </h3>
        <p className="t-small">
          {observed.topics
            ? `${observed.topics} ${observed.topics === 1 ? "topic" : "topics"} with evidence from ${observed.lessons} ${observed.lessons === 1 ? "lesson" : "lessons"}${observed.results ? ` and ${observed.results} homework or live ${observed.results === 1 ? "result" : "results"}` : ""}.`
            : "Nothing observed yet. Topics appear here as lessons are reviewed."}{" "}
          {observed.topics > 0 && (
            <Link href={`/student/${student.id}?tab=progress`} className="text-accent font-semibold">
              See where each comes from, and correct it, on Progress
            </Link>
          )}
        </p>
      </section>

      {children}

      <details className="card group">
        <summary className="flex cursor-pointer items-center justify-between gap-4 p-4 t-small font-semibold">
          History of changes
          <span className="t-small t-muted font-normal">{history.length ? `latest ${history.length}` : "none yet"}</span>
        </summary>
        {history.length > 0 ? (
          <ol className="rows border-t border-line">
            {history.map((c) => (
              <li key={c.id} className="px-4 py-3">
                <span className="block t-small">{c.summary}</span>
                <span className="block t-caption t-muted">
                  {SOURCE_LABEL[c.source]} · {whoText(c.by, viewerId)} · {DATE.format(new Date(c.at))}
                  {c.lessonId && titleOf.get(c.lessonId) ? ` · “${titleOf.get(c.lessonId)}”` : ""}
                  {c.undoneAt ? ` · undone ${DATE.format(new Date(c.undoneAt))}` : ""}
                </span>
              </li>
            ))}
          </ol>
        ) : (
          <p className="border-t border-line p-4 t-small t-muted">No change has been logged for this learner yet.</p>
        )}
        <p className="border-t border-line p-4 hint">A record of decisions: it cannot be edited or deleted here.</p>
      </details>
    </div>
  );
}
