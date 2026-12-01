import { SkillList } from "@/components/SkillList";
import { SkillTidy } from "@/components/SkillTidy";
import { memoryForTutor } from "@/lib/learningMemory";
import { withIds } from "@/lib/memory";
import { insightLevel, stateCounts } from "@/lib/studentPage";
import { LEARNING_STATE_LABEL, type LearningState, type Student } from "@/lib/types";
import { Unavailable, safely } from "./shared";

/**
 * What each state means, in the rules' own terms (evidence.ts assessSkill),
 * for the tutor who wants to know before trusting a label.
 */
const STATE_HELP: Record<LearningState, string> = {
  insufficient_evidence: "Nothing recorded yet. Says nothing about ability, either way.",
  introduced: "Met in a lesson, or practised once. Not enough to judge.",
  needs_practice: "Difficulty seen by you, or two of the latest three games went poorly.",
  developing: "Some success, in games or with help, but not yet seen unaided.",
  demonstrated_strength: "Shown unaided, by you or in an open task, and later games agree.",
};

const ORDER: LearningState[] = ["demonstrated_strength", "developing", "needs_practice", "introduced", "insufficient_evidence"];

/**
 * Every topic with its state, the reason, the results and mistakes behind
 * it, and the tutor's corrections (F01 UX "Learning"). Concise rows; the
 * evidence opens under each on demand, and a link from the Overview opens
 * the one it named.
 */
export function LearningTab({ student, open }: { student: Student; open?: string }) {
  const skills = withIds(student.skills);
  const memory = safely("memory", student.id, () => memoryForTutor(student));
  const states = memory?.skills.map((s) => s.interpretation.state) ?? [];
  const counts = stateCounts(states);
  const level = insightLevel(states);
  const editable = !student.archivedAt;

  return (
    <div className="grid gap-10 lg:grid-cols-[minmax(0,1fr)_24rem] lg:items-start">
      <section aria-labelledby="topics" className="min-w-0 space-y-3">
        <h2 id="topics" className="t-title">
          Topics
        </h2>
        {!memory && <Unavailable what="The learning states" />}
        {memory && level === "some" && (
          <p className="t-small t-muted">
            {ORDER.filter((s) => counts[s])
              .map((s) => `${counts[s]} ${LEARNING_STATE_LABEL[s].toLowerCase()}`)
              .join(" · ")}
          </p>
        )}
        {memory && level === "too_little" && (
          <p className="note note-quiet">
            None of these has enough evidence yet to say how it is going. That is not a weakness: it fills in as homework and lessons are
            recorded.
          </p>
        )}
        {skills.length > 0 && <p className="t-caption t-muted">Open &ldquo;Where this comes from&rdquo; under a topic to see the results behind it and put anything right.</p>}
        <SkillList skills={skills} memory correct={{ studentId: student.id, log: student.memoryLog, editable }} open={open} />
        {skills.length > 1 && editable && <SkillTidy studentId={student.id} skills={skills} />}
        {student.archivedAt && <p className="hint">Archived: the record is kept as it is and cannot be corrected until they are brought back.</p>}
      </section>

      <aside aria-labelledby="states-help" className="min-w-0">
        <details className="card group">
          <summary id="states-help" className="flex cursor-pointer items-center justify-between gap-4 p-4 font-semibold">
            How to read the states
            <span className="t-small t-muted font-normal group-open:hidden">Show</span>
          </summary>
          <div className="stack-sm border-t border-line p-4 t-small">
            <dl className="stack-sm">
              {ORDER.map((s) => (
                <div key={s}>
                  <dt className="font-semibold">{LEARNING_STATE_LABEL[s]}</dt>
                  <dd className="t-muted">{STATE_HELP[s]}</dd>
                </div>
              ))}
            </dl>
            <p className="t-caption t-muted">
              No percentages: a state is a reading of the evidence, never a score. Skipped rounds and homework not done never count against a
              learner. Your corrections keep the original results.
            </p>
            <p className="t-caption t-muted">The coloured tag beside a topic is Smart Review&rsquo;s view: it decides when the topic comes back in practice.</p>
          </div>
        </details>
      </aside>
    </div>
  );
}
