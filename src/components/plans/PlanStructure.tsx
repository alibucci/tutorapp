"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { api } from "@/lib/api";
import { OBJECTIVE_STATUS_LABEL, milestoneLine, milestoneProgress, type ObjectiveProgress, type ObjectiveStatus } from "@/lib/objectiveProgress";
import type { LessonPlan, PlanEffort, PlanGoal, PlanMilestone, PlanObjective, PlanPath, PlanProposal } from "@/lib/types";

/**
 * A plan's goals, milestones and objectives (F08-T02): asking for a draft,
 * looking it over, changing it, and approving or discarding it. Nothing on
 * the plan changes until the tutor approves. Shown only to tutors the plan
 * engine is open to (PLAN_ENGINE_TUTORS).
 */

const EFFORT_LABEL: Record<PlanEffort, string> = {
  small: "about 1 lesson",
  medium: "about 2 lessons",
  large: "about 3 lessons",
};

/** The tags a status is shown with: met is done, partly is progress, the rest wait quietly. */
const STATUS_TAG: Record<ObjectiveStatus, string> = {
  met: "tag-done",
  partly: "tag-info",
  not_yet: "tag-quiet",
  nothing_recorded: "tag-quiet",
  history: "tag-quiet",
};

/** The same limits the server checks (planEngine.ts BRIEF_LIMITS, EDIT_LIMITS). */
const GOAL_MAX = 300;
const STEP_MAX = 160;
const STEPS_MAX = 12;
const TEXT_MAX = 200;

type Structure = { goals: PlanGoal[]; milestones: PlanMilestone[]; objectives: PlanObjective[] };

const live = <T extends { retiredAt?: string }>(rows: T[] | undefined): T[] => (rows ?? []).filter((r) => !r.retiredAt);

export function PlanStructure({
  plan,
  drafting,
  objectiveProgress,
}: {
  plan: LessonPlan;
  drafting: boolean;
  /** Each objective's derived status (F08-T03), read from the stored checks by the page. */
  objectiveProgress?: ObjectiveProgress[];
}) {
  const approved: Structure = { goals: live(plan.goals), milestones: live(plan.milestones), objectives: live(plan.objectives) };
  const hasApproved = approved.objectives.length > 0;
  const [asking, setAsking] = useState(false);

  return (
    <section className="card card-pad stack" aria-labelledby="structure-title">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="structure-title" className="font-semibold">Goals and objectives</h2>
        {!plan.proposal && !drafting && !asking && (
          <button className="btn btn-quiet btn-sm" onClick={() => setAsking(true)}>
            {hasApproved ? "Draft them again" : "Draft goals and objectives"}
          </button>
        )}
      </div>

      {drafting && (
        <p className="note note-accent" role="status">
          Drafting the goals and objectives. This takes about half a minute; the page updates by itself.
        </p>
      )}
      {plan.draftError && !drafting && <p className="note note-warn">{plan.draftError}</p>}

      {asking && !drafting && !plan.proposal && (
        <DraftForm planId={plan.id} replacing={hasApproved} sourceCount={plan.sourceSteps?.length ?? 0} onClose={() => setAsking(false)} />
      )}

      {plan.proposal && !drafting && <ProposalReview key={plan.proposal.id} planId={plan.id} proposal={plan.proposal} replacing={hasApproved} />}

      {hasApproved && !plan.proposal && (
        <ApprovedStructure structure={approved} progress={objectiveProgress ?? []} group={Boolean(plan.groupId)} />
      )}

      {!hasApproved && !plan.proposal && !drafting && !asking && (
        <p className="t-small t-muted">
          Optional. Set out what the learner works towards, and &ldquo;Several lessons at once&rdquo; plans its lessons from it.
          Nothing changes until you approve the draft.
        </p>
      )}
    </section>
  );
}

// ---------------------------------------------------------------------------
// Asking for a draft
// ---------------------------------------------------------------------------

function DraftForm({
  planId,
  replacing,
  sourceCount,
  onClose,
}: {
  planId: string;
  replacing: boolean;
  /** The plan's own book and video steps (F09-T06): a source-led draft follows them in order. */
  sourceCount: number;
  onClose: () => void;
}) {
  const router = useRouter();
  const [path, setPath] = useState<PlanPath>("auto");
  const [goal, setGoal] = useState("");
  const [steps, setSteps] = useState("");
  const [perWeek, setPerWeek] = useState("2");
  const [until, setUntil] = useState("");
  const [weeksOff, setWeeksOff] = useState("0");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const stepList = steps.split("\n").map((s) => s.trim()).filter(Boolean);

  async function submit() {
    setBusy(true);
    setError(null);
    const r = await api(`/api/plans/${planId}/draft`, {
      method: "POST",
      json: {
        path,
        ...(goal.trim() && { goal: goal.trim() }),
        ...(path === "tutor" && { steps: stepList }),
        lessonsPerWeek: Number(perWeek),
        ...(until && { until, weeksOff: Number(weeksOff) || 0 }),
      },
    });
    setBusy(false);
    if (!r.ok) {
      setError(r.error);
      return;
    }
    onClose();
    router.refresh();
  }

  return (
    <form
      className="stack-sm"
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      <fieldset className="stack-sm">
        <legend className="label">How should it be made?</legend>
        <label className="flex items-start gap-2 t-small">
          <input type="radio" className="mt-1" name="path" checked={path === "auto"} onChange={() => setPath("auto")} />
          <span>
            <span className="font-medium">From what we know about the learner</span>
            <span className="block t-muted">Their profile and how their practice went.</span>
          </span>
        </label>
        <label className="flex items-start gap-2 t-small">
          <input type="radio" className="mt-1" name="path" checked={path === "tutor"} onChange={() => setPath("tutor")} />
          <span>
            <span className="font-medium">From my own steps</span>
            <span className="block t-muted">Kept in your order, and all of them required.</span>
          </span>
        </label>
        {sourceCount > 0 && (
          <label className="flex items-start gap-2 t-small">
            <input type="radio" className="mt-1" name="path" checked={path === "source"} onChange={() => setPath("source")} />
            <span>
              <span className="font-medium">From the book or video steps on this plan</span>
              <span className="block t-muted">
                Kept in your order, and all of them required.{" "}
                {sourceCount > STEPS_MAX
                  ? `The next ${STEPS_MAX} of ${sourceCount} steps; the rest when you come to them.`
                  : `${sourceCount} step${sourceCount === 1 ? "" : "s"}.`}
              </span>
            </span>
          </label>
        )}
      </fieldset>

      <label className="block">
        <span className="label">What they work towards (optional)</span>
        <textarea
          className="field"
          rows={2}
          maxLength={GOAL_MAX}
          value={goal}
          placeholder="Talk about their day and their family in full sentences"
          onChange={(e) => setGoal(e.target.value)}
        />
      </label>

      {path === "tutor" && (
        <label className="block">
          <span className="label">Your steps, in order (one per line)</span>
          <textarea
            className="field"
            rows={4}
            value={steps}
            placeholder={"Greetings and introductions\nFamily members\nMy daily routine"}
            onChange={(e) => setSteps(e.target.value)}
          />
          <span className="hint">
            {stepList.length > STEPS_MAX
              ? `At most ${STEPS_MAX} steps.`
              : stepList.some((s) => s.length > STEP_MAX)
                ? `Keep each step under ${STEP_MAX} characters.`
                : `${stepList.length} step${stepList.length === 1 ? "" : "s"}`}
          </span>
        </label>
      )}

      <div className="flex flex-wrap items-end gap-4">
        <label className="block">
          <span className="label">Lessons a week</span>
          <input className="field w-20" type="number" min={1} max={7} value={perWeek} onChange={(e) => setPerWeek(e.target.value)} />
        </label>
        <label className="block">
          <span className="label">Until (optional)</span>
          <input className="field" type="date" value={until} onChange={(e) => setUntil(e.target.value)} />
        </label>
        {until && (
          <label className="block">
            <span className="label">Weeks off before then</span>
            <input className="field w-20" type="number" min={0} max={26} value={weeksOff} onChange={(e) => setWeeksOff(e.target.value)} />
          </label>
        )}
      </div>
      <p className="hint">
        {until
          ? "Used to check the plan fits in the time. It is a guide, never a promise."
          : "No end date: the plan is ongoing, and its first part is drafted."}
      </p>

      {replacing && (
        <p className="t-small t-muted">
          When you approve the new draft, it takes the place of the current one. The current one is kept in the
          plan&rsquo;s history, and lessons already on the board stay.
        </p>
      )}
      {error && <p className="note note-warn">{error}</p>}
      <div className="flex flex-wrap gap-2">
        <button className="btn btn-primary" disabled={busy || (path === "tutor" && !stepList.length)}>
          {busy ? "Starting…" : "Draft it"}
        </button>
        <button type="button" className="btn btn-ghost" disabled={busy} onClick={onClose}>
          Cancel
        </button>
      </div>
    </form>
  );
}

// ---------------------------------------------------------------------------
// Looking over a draft: approve, change or discard
// ---------------------------------------------------------------------------

function ProposalReview({ planId, proposal, replacing }: { planId: string; proposal: PlanProposal; replacing: boolean }) {
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [discarding, setDiscarding] = useState(false);

  async function act(action: "approve" | "discard") {
    setBusy(action);
    setError(null);
    const r = await api(`/api/plans/${planId}/proposal`, { method: "POST", json: { proposalId: proposal.id, action } });
    setBusy(null);
    if (!r.ok) setError(r.error);
    router.refresh();
  }

  const { lessons, fit } = proposal.estimate;
  return (
    <div className="stack">
      <div className="note note-accent stack-sm">
        <p className="font-medium">A draft, not used yet.</p>
        <p className="t-small">
          About {lessons} lesson{lessons === 1 ? "" : "s"} of work
          {fit !== undefined && proposal.brief.until ? `; about ${fit} fit before ${proposal.brief.until}` : ""}.
          {proposal.brief.path === "tutor"
            ? " Made from your steps."
            : proposal.brief.path === "source"
              ? " Made from the book or video steps on this plan."
              : " Made from what we know about the learner."}
          {" "}Look it over, change what you like, then approve it.
        </p>
      </div>
      {proposal.warnings.length > 0 && (
        <ul className="note note-warn stack-sm" aria-label="Things to know">
          {proposal.warnings.map((w) => (
            <li key={w} className="t-small">{w}</li>
          ))}
        </ul>
      )}

      {editing ? (
        <StructureEditor
          planId={planId}
          proposal={proposal}
          onDone={() => {
            setEditing(false);
            router.refresh();
          }}
        />
      ) : (
        <>
          <StructureTree structure={proposal} />
          {error && <p className="note note-warn">{error}</p>}
          <div className="flex flex-wrap gap-2">
            <button className="btn btn-primary" disabled={busy !== null} onClick={() => void act("approve")}>
              {busy === "approve" ? "Approving…" : replacing ? "Approve - use this instead" : "Approve"}
            </button>
            <button className="btn btn-quiet" disabled={busy !== null} onClick={() => setEditing(true)}>
              Change it
            </button>
            <button className="btn btn-ghost" disabled={busy !== null} onClick={() => setDiscarding(true)}>
              {busy === "discard" ? "Discarding…" : "Discard"}
            </button>
          </div>
        </>
      )}

      <ConfirmDialog
        open={discarding}
        title="Discard this draft?"
        body={replacing ? "The plan keeps the goals and objectives it has now." : "The plan stays as it is. You can draft again at any time."}
        confirmLabel="Discard"
        cancelLabel="Keep it"
        onConfirm={() => {
          setDiscarding(false);
          void act("discard");
        }}
        onCancel={() => setDiscarding(false)}
      />
    </div>
  );
}

/** Goals, then their milestones in order, then each milestone's objectives. */
function StructureTree({
  structure,
  progress,
}: {
  structure: Structure;
  /** Each objective's status and why, when the plan has one (F08-T03). */
  progress?: ObjectiveProgress[];
}) {
  const byId = new Map((progress ?? []).map((p) => [p.id, p]));
  const live = (progress ?? []).filter((p) => p.status !== "history");
  return (
    <div className="stack">
      {structure.goals.map((g) => (
        <div key={g.id} className="stack-sm">
          <p className="font-semibold">
            {g.text} {g.mandatory && <span className="tag tag-info">Required</span>}
          </p>
          <ol className="stack-sm border-l pl-4" style={{ borderColor: "var(--line, #e5e5e5)" }}>
            {structure.milestones
              .filter((m) => m.goalId === g.id)
              .map((m) => {
                const rows = live.filter((p) => p.milestoneId === m.id);
                const line = progress ? milestoneLine(rows) : undefined;
                const state = progress ? milestoneProgress(rows) : undefined;
                return (
                  <li key={m.id} className="stack-sm">
                    <p className="font-medium">
                      {m.step !== undefined && <span className="t-muted">Step {m.step}: </span>}
                      {m.text} {m.mandatory && <span className="tag tag-info">Required</span>}
                      {state && <><span className="t-muted"> </span><span className={`tag ${STATUS_TAG[state.status]}`}>{OBJECTIVE_STATUS_LABEL[state.status]}</span></>}
                      {line && <span className="t-small t-muted"> · {line}</span>}
                    </p>
                    <ul className="stack-sm">
                      {structure.objectives
                        .filter((o) => o.milestoneId === m.id)
                        .map((o) => {
                          const p = byId.get(o.id);
                          return (
                            <li key={o.id} className="card card-quiet p-3">
                              <span className="flex flex-wrap items-center gap-2">
                                <span>{o.text}</span>
                                {o.mandatory ? <span className="tag tag-info">Required</span> : <span className="tag tag-quiet">Optional</span>}
                                <span className="tag tag-quiet">{EFFORT_LABEL[o.estimatedEffort ?? "medium"]}</span>
                                {p && p.status !== "history" && (
                                  <span className={`tag ${STATUS_TAG[p.status]}`}>{OBJECTIVE_STATUS_LABEL[p.status]}</span>
                                )}
                              </span>
                              {o.successCriteria && (
                                <span className="block t-small t-muted mt-1">Check: {o.successCriteria}</span>
                              )}
                              {p && p.status !== "history" && <span className="block t-small t-muted">{p.why}</span>}
                            </li>
                          );
                        })}
                    </ul>
                  </li>
                );
              })}
          </ol>
        </div>
      ))}
    </div>
  );
}

function ApprovedStructure({
  structure,
  progress,
  group,
}: {
  structure: Structure;
  progress: ObjectiveProgress[];
  /** A group's plan: its check is the group's joint evidence, not a child's. */
  group: boolean;
}) {
  const live = progress.filter((p) => p.status !== "history");
  const count = (status: ObjectiveStatus) => live.filter((p) => p.status === status).length;
  const required = structure.objectives.filter((o) => o.mandatory).length;
  const said = [
    count("met") && `${count("met")} met`,
    count("partly") && `${count("partly")} partly`,
    count("not_yet") && `${count("not_yet")} not yet`,
    count("nothing_recorded") && `${count("nothing_recorded")} with nothing recorded`,
  ].filter(Boolean);
  return (
    <details>
      <summary className="cursor-pointer t-small">
        {structure.goals.length} goal{structure.goals.length === 1 ? "" : "s"}, {structure.objectives.length} objective
        {structure.objectives.length === 1 ? "" : "s"} ({required} required). {said.length > 0 && `${said.join(", ")}. `}&ldquo;Several lessons at once&rdquo; plans from the next ones.
      </summary>
      <div className="mt-3 stack-sm">
        <StructureTree structure={structure} progress={progress} />
        <p className="hint">
          Read from the plan checks the lessons already recorded; a finished lesson on its own does not mark anything met.
          {group && " A group lesson's check is the group's joint evidence, not a record of what any one child can do."}
        </p>
      </div>
    </details>
  );
}

// ---------------------------------------------------------------------------
// Changing a draft
// ---------------------------------------------------------------------------

let made = 0;
/** An id for a row the tutor adds; the server gives it a real one. */
const newId = () => `new-${Date.now().toString(36)}-${(made++).toString(36)}`;

function StructureEditor({ planId, proposal, onDone }: { planId: string; proposal: PlanProposal; onDone: () => void }) {
  const [goals, setGoals] = useState(proposal.goals.map((g) => ({ ...g })));
  const [milestones, setMilestones] = useState(proposal.milestones.map((m) => ({ ...m })));
  const [objectives, setObjectives] = useState(proposal.objectives.map((o) => ({ ...o })));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [problems, setProblems] = useState<string[]>([]);
  const steps = proposal.brief.steps ?? [];
  const stepLabel = (n: number) => steps[n - 1] ?? proposal.brief.sourceSteps?.[n - 1]?.label;

  const patch = <T extends { id: string }>(set: React.Dispatch<React.SetStateAction<T[]>>, id: string, change: Partial<T>) =>
    set((rows) => rows.map((r) => (r.id === id ? { ...r, ...change } : r)));

  function removeMilestone(id: string) {
    setMilestones((rows) => rows.filter((r) => r.id !== id));
    setObjectives((rows) => rows.filter((r) => r.milestoneId !== id));
  }
  function addMilestone(goalId: string) {
    const id = newId();
    setMilestones((rows) => [...rows, { id, goalId, text: "", mandatory: false, createdAt: "" }]);
    setObjectives((rows) => [...rows, blankObjective(id)]);
  }
  function blankObjective(milestoneId: string): PlanObjective {
    return { id: newId(), milestoneId, text: "", successCriteria: "", estimatedEffort: "medium", mandatory: false, createdAt: "" };
  }

  async function save() {
    setBusy(true);
    setError(null);
    setProblems([]);
    // Raw fetch, not api(): a refused change comes back with its reasons.
    let body: { error?: string; problems?: string[] } | null = null;
    let ok = false;
    try {
      const res = await fetch(`/api/plans/${planId}/proposal`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          proposalId: proposal.id,
          action: "edit",
          goals: goals.map(({ id, text, mandatory }) => ({ id, text, mandatory })),
          milestones: milestones.map(({ id, goalId, text, mandatory }) => ({ id, goalId, text, mandatory })),
          objectives: objectives.map(({ id, milestoneId, text, successCriteria, estimatedEffort, mandatory }) => ({
            id,
            milestoneId,
            text,
            successCriteria,
            estimatedEffort,
            mandatory,
          })),
        }),
      });
      ok = res.ok;
      body = await res.json().catch(() => null);
    } catch {
      body = { error: "Could not reach the server. Check the connection and try again." };
    }
    setBusy(false);
    if (ok) {
      onDone();
      return;
    }
    setError(body?.error ?? "Something went wrong. Try again.");
    setProblems(body?.problems ?? []);
  }

  return (
    <form
      className="stack"
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
    >
      {goals.map((g) => (
        <fieldset key={g.id} className="stack-sm">
          <legend className="sr-only">Goal</legend>
          <label className="block">
            <span className="label">Goal</span>
            <input className="field" maxLength={TEXT_MAX} value={g.text} onChange={(e) => patch(setGoals, g.id, { text: e.target.value })} />
          </label>
          <ol className="stack border-l pl-4" style={{ borderColor: "var(--line, #e5e5e5)" }}>
            {milestones
              .filter((m) => m.goalId === g.id)
              .map((m) => (
                <li key={m.id} className="stack-sm">
                  <div className="flex flex-wrap items-end gap-2">
                    <label className="block min-w-0 flex-1">
                      <span className="label">
                        Milestone
                        {m.step !== undefined && stepLabel(m.step)
                          ? ` - ${proposal.brief.path === "source" ? "source" : "your"} step ${m.step}: ${stepLabel(m.step)}`
                          : ""}
                      </span>
                      <input className="field" maxLength={TEXT_MAX} value={m.text} onChange={(e) => patch(setMilestones, m.id, { text: e.target.value })} />
                    </label>
                    <label className="flex items-center gap-1 t-small pb-2">
                      <input
                        type="checkbox"
                        checked={m.mandatory}
                        disabled={m.step !== undefined}
                        onChange={(e) => patch(setMilestones, m.id, { mandatory: e.target.checked })}
                      />
                      Required
                    </label>
                    {m.step === undefined && (
                      <button type="button" className="btn btn-ghost btn-sm" onClick={() => removeMilestone(m.id)}>
                        Remove
                      </button>
                    )}
                  </div>
                  <ul className="stack-sm">
                    {objectives
                      .filter((o) => o.milestoneId === m.id)
                      .map((o) => (
                        <ObjectiveFields
                          key={o.id}
                          row={o}
                          onChange={(change) => patch(setObjectives, o.id, change)}
                          onRemove={() => setObjectives((rows) => rows.filter((r) => r.id !== o.id))}
                        />
                      ))}
                  </ul>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm self-start"
                    onClick={() => setObjectives((rows) => [...rows, blankObjective(m.id)])}
                  >
                    + Add an objective
                  </button>
                </li>
              ))}
          </ol>
          <button type="button" className="btn btn-ghost btn-sm self-start" onClick={() => addMilestone(g.id)}>
            + Add a milestone
          </button>
        </fieldset>
      ))}

      {error && (
        <div className="note note-warn stack-sm" role="alert">
          <p>{error}</p>
          {problems.length > 0 && (
            <ul className="stack-sm">
              {problems.map((p) => (
                <li key={p} className="t-small">{p}</li>
              ))}
            </ul>
          )}
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        <button className="btn btn-primary" disabled={busy}>
          {busy ? "Saving…" : "Save changes"}
        </button>
        <button type="button" className="btn btn-ghost" disabled={busy} onClick={onDone}>
          Cancel
        </button>
      </div>
    </form>
  );
}

function ObjectiveFields({
  row,
  onChange,
  onRemove,
}: {
  row: PlanObjective;
  onChange: (change: Partial<PlanObjective>) => void;
  onRemove: () => void;
}) {
  return (
    <li className="card card-quiet p-3 stack-sm">
      <label className="block">
        <span className="label">Objective: by the end they can</span>
        <input className="field" maxLength={TEXT_MAX} value={row.text} onChange={(e) => onChange({ text: e.target.value })} />
      </label>
      <label className="block">
        <span className="label">How you will know (what you see or hear in a lesson)</span>
        <input
          className="field"
          maxLength={TEXT_MAX}
          value={row.successCriteria ?? ""}
          onChange={(e) => onChange({ successCriteria: e.target.value })}
        />
      </label>
      <div className="flex flex-wrap items-center gap-3">
        <select
          className="field w-auto"
          aria-label="How big it is"
          value={row.estimatedEffort ?? "medium"}
          onChange={(e) => onChange({ estimatedEffort: e.target.value as PlanEffort })}
        >
          {(Object.keys(EFFORT_LABEL) as PlanEffort[]).map((k) => (
            <option key={k} value={k}>{EFFORT_LABEL[k]}</option>
          ))}
        </select>
        <label className="flex items-center gap-1 t-small">
          <input type="checkbox" checked={row.mandatory} onChange={(e) => onChange({ mandatory: e.target.checked })} />
          Required
        </label>
        <button type="button" className="btn btn-ghost btn-sm" onClick={onRemove}>
          Remove
        </button>
      </div>
    </li>
  );
}
