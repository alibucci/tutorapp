import { EXERCISE_LABEL, type Homework } from "@/lib/types";

/**
 * "Why this homework?" (UI/UX V2, After the lesson): the focus the homework
 * was built on and what each game practises, read from the homework itself.
 * Nothing is explained that the record does not hold.
 */
export function WhyHomework({
  homework,
  summaryFocus,
  skillTopics,
}: {
  homework: Pick<Homework, "focus" | "exercises">;
  /** The focus the lesson's summary suggested, to say where the homework's came from. */
  summaryFocus?: string;
  skillTopics: Record<string, string>;
}) {
  const games = homework.exercises ?? [];
  if (!homework.focus && games.length === 0) return null;
  const suggested = Boolean(summaryFocus && homework.focus && summaryFocus.trim() === homework.focus.trim());
  return (
    <details className="v2-more card card-pad">
      <summary>Why this homework?</summary>
      <div className="stack-sm mt-3 t-small">
        {homework.focus && (
          <p>
            <span className="font-semibold">Focus:</span> {homework.focus}{" "}
            <span className="t-muted">{suggested ? "· suggested from this lesson" : "· as you set it"}</span>
          </p>
        )}
        {games.length > 0 && (
          <ul className="stack-sm">
            {games.map((g, i) => {
              const skills = (g.skillIds ?? []).map((id) => skillTopics[id]).filter(Boolean);
              return (
                <li key={i}>
                  <span className="font-semibold">{EXERCISE_LABEL[g.kind]}</span>
                  {g.topic && <> · practises {g.topic}</>}
                  {skills.length > 0 && <span className="t-muted"> · counts toward {skills.join(", ")}</span>}
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </details>
  );
}
