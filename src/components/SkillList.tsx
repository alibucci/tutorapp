import { assessSkill, type Assessment } from "@/lib/evidence";
import { skillMemory } from "@/lib/learningMemory";
import { memoryState, recurringMistakes } from "@/lib/memory";
import { skillAnchor } from "@/lib/studentPage";
import { SkillHistory } from "./SkillHistory";
import {
  LEARNING_STATE_LABEL,
  MEMORY_STATE_LABEL,
  SKILL_AREA_LABEL,
  SKILL_STATUS_LABEL,
  type MemoryChange,
  type MemoryState,
  type Skill,
  type SkillStatus,
} from "@/lib/types";

/** Amber needs work, blue is on its way, green is done - the app-wide code. */
const TAG: Record<SkillStatus, string> = {
  struggling: "tag-warn",
  improving: "tag-info",
  solid: "tag-done",
};

const MEMORY_TAG: Record<MemoryState, string> = {
  not_assessed: "tag-quiet",
  learning: "tag-warn",
  needs_review: "tag-warn",
  improving: "tag-info",
  retained: "tag-done",
};

const DATE = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short" });

/** The descriptive state in a few words: "Developing (shown: recognition, recall)". */
function stateLine(a: Assessment): string {
  const extra = [a.shown.length ? `shown: ${a.shown.join(", ")}` : "", a.retained ? "retained" : "", a.uncertain ? "not seen recently" : ""];
  const detail = extra.filter(Boolean).join("; ");
  return `${LEARNING_STATE_LABEL[a.state]}${detail ? ` (${detail})` : ""}`;
}

/**
 * `correct`: on the tutor's student page, each skill opens onto where its
 * state comes from (learningMemory.ts) and the tutor's corrections.
 * `open`: the skill a link asked about (the Overview's "why"), shown open.
 */
export function SkillList({
  skills,
  memory = false,
  correct,
  open,
}: {
  skills: Skill[];
  memory?: boolean;
  correct?: { studentId: string; log?: MemoryChange[]; editable: boolean };
  open?: string;
}) {
  if (!skills.length) {
    return (
      <p className="empty">
        Nothing tracked yet. Topics appear once a lesson has been reviewed.
      </p>
    );
  }

  const now = new Date().toISOString();
  return (
    <ul className="card rows">
      {skills.map((skill) => {
        const state = memoryState(skill, now);
        const assessed = memory ? assessSkill(skill, now) : null;
        const practice = (skill.evidence ?? []).filter((e) => e.source !== "lesson" && (e.total ?? 0) > 0);
        const last = practice.at(-1);
        const again = memory ? recurringMistakes(skill).slice(-2) : [];
        return (
          <li
            key={skill.id ?? skill.topic}
            // An anchor only where links point at it: the Learning tab.
            id={memory && skill.id ? skillAnchor(skill.id) : undefined}
            className="px-4 py-3.5 scroll-mt-20"
          >
            <div className="flex items-center justify-between gap-3">
              <span className="min-w-0 font-semibold">
                {skill.topic}
                {memory && (skill.area || skill.parent) && (
                  <span className="block t-caption t-muted font-normal">
                    {[skill.area && SKILL_AREA_LABEL[skill.area], skill.parent && `part of ${skill.parent}`].filter(Boolean).join(" · ")}
                  </span>
                )}
              </span>
              {memory ? (
                <span className={`tag ${MEMORY_TAG[state]}`} title={`Lesson status: ${SKILL_STATUS_LABEL[skill.status]}`}>
                  {MEMORY_STATE_LABEL[state]}
                </span>
              ) : (
                <span className={`tag ${TAG[skill.status]}`}>
                  {SKILL_STATUS_LABEL[skill.status]}
                </span>
              )}
            </div>
            <p className="t-small t-muted mt-1">{skill.note}</p>
            {skill.practice && (
              <p className="t-small mt-1.5">
                {/* With the memory shown, a recommendation is labelled as one, apart from the facts around it. */}
                <span className="t-muted">{memory ? "Suggested practice: " : "Practice: "}</span>
                {skill.practice}
              </p>
            )}
            {assessed && (
              <p className="t-caption mt-1.5" title={`${assessed.why} (rules v${assessed.rulesVersion})`}>
                {stateLine(assessed)}
              </p>
            )}
            {memory && (
              <p className="t-caption t-muted mt-1">
                {[
                  `${skill.lessonIds.length} ${skill.lessonIds.length === 1 ? "lesson" : "lessons"}`,
                  last ? `last practice ${DATE.format(new Date(last.at))}: ${last.right}/${last.total} first go` : "not practised in homework yet",
                  skill.reviewAt && (skill.reviewAt <= now ? "review due" : `review ${DATE.format(new Date(skill.reviewAt))}`),
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </p>
            )}
            {again.length > 0 && (
              <p className="t-caption mt-1">
                <span className="t-muted">Keeps coming back: </span>
                {again.map((m) => `“${m.answered}”${m.correct ? ` → ${m.correct}` : ""}`).join(", ")}
              </p>
            )}
            {memory && correct && <SkillHistory
                studentId={correct.studentId}
                view={skillMemory(skill, correct.log, now)}
                editable={correct.editable}
                open={Boolean(open && skill.id === open)}
              />}
          </li>
        );
      })}
    </ul>
  );
}
