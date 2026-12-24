import Link from "next/link";
import { HelpLink } from "@/components/HelpLink";
import { SkillList } from "@/components/SkillList";
import { withIds } from "@/lib/memory";
import { OBJECTIVE_STATUS_LABEL, milestoneLine, milestoneProgress, objectiveProgress, type ObjectiveStatus } from "@/lib/objectiveProgress";
import { activePlan, taughtLessonsOf } from "@/lib/plans";
import { tutorTimeline } from "@/lib/timeline";
import { SKILL_STATUS_LABEL, type Lesson, type SkillStatus, type Student } from "@/lib/types";
import { LearningTab } from "./LearningTab";

const DATE = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric" });
/** States as a coloured dot and a word (UI/UX V2): the app-wide colours, without pills. */
const TAG: Record<SkillStatus, string> = { struggling: "v2-state-warn", improving: "v2-state-info", solid: "v2-state-done" };
const OBJECTIVE_TAG: Record<ObjectiveStatus, string> = {
  met: "v2-state-done",
  partly: "v2-state-info",
  not_yet: "v2-state-warn",
  nothing_recorded: "v2-state-quiet",
  history: "v2-state-quiet",
};

/**
 * Progress (UI/UX V2): the four counts, the plan's objectives as their checks
 * recorded them, the topics, and every lesson with what was really recorded
 * about it. Where continuous learning is open (LEARNING_TUTORS) the topics
 * carry their evidence and corrections (the former Learning tab); elsewhere
 * the plain list the page always had. No score: counts and readings only.
 */
export async function ProgressTab({
  student,
  lessons,
  learning,
  open,
}: {
  student: Student;
  lessons: Lesson[];
  learning: boolean;
  /** A topic to open on arrival (?skill=). */
  open?: string;
}) {
  const t = tutorTimeline(student, lessons);
  // The plan's objectives, with what their lessons' checks recorded (F08-T03):
  // the same reading the plan page shows, never a new model call.
  const plan = await activePlan(student.tutorId, { studentId: student.id });
  const objectives = plan ? (await objectiveProgress(plan, await taughtLessonsOf(plan))).filter((o) => o.status !== "history") : [];
  const milestones = plan?.milestones?.filter((m) => !m.retiredAt) ?? [];
  const groups = [...new Set(objectives.map((o) => o.milestoneId))].map((milestoneId) => ({
    id: milestoneId,
    text: milestones.find((m) => m.id === milestoneId)?.text,
    rows: objectives.filter((o) => o.milestoneId === milestoneId),
  }));

  return (
    <div className="stack-lg">
      <div className="flex justify-end">
        <HelpLink topicId="T5" />
      </div>
      <section className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Stat n={t.taught} label={t.taught === 1 ? "lesson" : "lessons"} />
        <Stat n={t.homeworkDone} label="homework done" />
        <Stat n={t.solid} label={t.solid === 1 ? "topic solid" : "topics solid"} />
        <Stat n={t.working} label="topics in progress" />
      </section>

      {objectives.length > 0 && (
        <section className="card card-pad stack">
          <div>
            <h2 className="t-title">Learning plan</h2>
            <p className="t-small t-muted">
              What the lessons and their checks recorded for each objective. A finished lesson on its own does not mark one met.
            </p>
          </div>
          {groups.map((g) => {
            const line = milestoneLine(g.rows);
            const state = milestoneProgress(g.rows);
            return (
              <div key={g.id} className="stack-sm">
                {(g.text || line) && (
                  <p className="flex flex-wrap items-center gap-2 t-small t-muted">
                    <span>
                      {g.text}
                      {g.text && line ? ` · ${line}` : line ?? ""}
                    </span>
                    {state && <span className={`v2-state ${OBJECTIVE_TAG[state.status]}`}>{OBJECTIVE_STATUS_LABEL[state.status]}</span>}
                  </p>
                )}
                <ul className="v2-objectives">
                  {g.rows.map((o) => (
                    <li key={o.id}>
                      <span className="min-w-0">
                        <span className="block font-semibold">{o.text}</span>
                        <span className="block t-small t-muted mt-0.5">{o.why}</span>
                      </span>
                      <span className={`v2-state ${OBJECTIVE_TAG[o.status]}`}>{OBJECTIVE_STATUS_LABEL[o.status]}</span>
                    </li>
                  ))}
                </ul>
              </div>
            );
          })}
          <p className="hint">No percentages: this is what the checks said, point by point.</p>
        </section>
      )}

      {learning ? (
        <LearningTab student={student} open={open} />
      ) : (
        <section aria-labelledby="topics" className="space-y-3">
          <h2 id="topics" className="t-title">
            Topics
          </h2>
          <SkillList
            skills={withIds(student.skills)}
            correct={{ studentId: student.id, log: student.memoryLog, editable: !student.archivedAt }}
          />
        </section>
      )}

      <section aria-labelledby="all-lessons" className="space-y-3">
        <h2 id="all-lessons" className="t-title">
          All lessons
        </h2>
        {t.items.length === 0 ? (
          <p className="empty">Nothing yet. Each lesson appears here once it has been reviewed.</p>
        ) : (
          <ol className="stack">
            {t.items.map((it) => (
              <li key={it.id} className="card card-pad stack-sm">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <Link href={`/lesson/${it.id}/review`} className="font-semibold underline-offset-2 hover:underline">
                    {it.title}
                  </Link>
                  <span className="t-small t-muted">
                    {DATE.format(new Date(it.date))} · {it.kind}
                  </span>
                </div>
                {it.covered.length > 0 && (
                  <p className="t-small">
                    <span className="t-muted">Covered: </span>
                    {it.covered.join(" · ")}
                  </p>
                )}
                {it.line && <p className="t-small t-muted">{it.line}</p>}
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                  {it.score ? (
                    <span className="v2-state v2-state-done">
                      Homework {it.score.right}/{it.score.total} right
                    </span>
                  ) : it.homeworkOpen ? (
                    <span className="v2-state v2-state-quiet">Homework sent, not done yet</span>
                  ) : null}
                  {it.topics.map((s) => (
                    <span key={s.topic} className={`v2-state ${TAG[s.status]}`} title={SKILL_STATUS_LABEL[s.status]}>
                      {s.topic} · {SKILL_STATUS_LABEL[s.status].toLowerCase()}
                    </span>
                  ))}
                </div>
              </li>
            ))}
          </ol>
        )}
        {t.items.length > 0 && (
          <p className="hint">
            Topic labels are where each topic stands now. They are the tutor&rsquo;s and the summary&rsquo;s judgement, not a test score.
          </p>
        )}
      </section>
    </div>
  );
}

function Stat({ n, label }: { n: number; label: string }) {
  return (
    <div className="card card-pad">
      <p className="t-title t-num">{n}</p>
      <p className="t-small t-muted">{label}</p>
    </div>
  );
}
