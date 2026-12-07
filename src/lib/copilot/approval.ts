import { randomUUID } from "crypto";
import { getGroup, getPlan, getStudent, getTutor, logCopilotDecision, updatePlan } from "../store";
import type {
  CopilotApproval,
  CopilotApprovalPreview,
  CopilotApprovalStatus,
  CopilotProposal,
  LessonPlan,
} from "../types";
import {
  copilotAction,
  copilotActionAllowed,
  copilotActionsOpenTo,
  runCopilotAction,
} from "./registry";
import { approvalRevision } from "./revision";

/**
 * The copilot's approvals (F07-T05): a stored proposal with what the tutor
 * saw, the version of the plan it was read from, who asked, and what was
 * decided. This is the one record of a waiting change - F07-T03's off-board
 * draft is gone.
 *
 * The rules, from ARCH-F07 and F07-T05:
 * - nothing executes from a turn; the tutor applies a stored proposal, and
 *   only a pending one;
 * - every apply re-checks the signed-in tutor owns the plan and its student,
 *   both pilots are open, and the kind is registered and permitted. The
 *   stored requester is never the authorization;
 * - an approval is bound to the plan/card state the preview was read from.
 *   If anything changed, it is marked stale and refused with 409; nothing is
 *   written to the plan's contents;
 * - one apply per proposal: a repeated apply returns the same result, a
 *   repeated request with the same idempotency key is a replay, and a second
 *   write never happens;
 * - each decision and execution appends one audit line (data/audit/copilot.jsonl)
 *   with who, what, on which plan/card/student, the proposal and the decision.
 *
 * No send, publish, delete, reorder, schedule or objective change is
 * executable here: the registry classifies them and refuses them.
 */

export type CopilotApprovalOutcome =
  | { ok: true; cardId?: string; already?: boolean }
  | { ok: false; status: number; error: string; state?: CopilotApprovalStatus };

/**
 * One apply or discard at a time per proposal. The store's own lock makes a
 * single plan write safe; this stops two requests for the same proposal from
 * both seeing "pending" across the awaits that decide and write.
 */
const running = new Map<string, Promise<unknown>>();

function oneAtATime<T>(key: string, run: () => Promise<T>): Promise<T> {
  const previous = running.get(key) ?? Promise.resolve();
  const next = previous.then(run, run);
  const tail = next.catch(() => {});
  running.set(key, tail);
  void tail.then(() => {
    if (running.get(key) === tail) running.delete(key);
  });
  return next;
}

/** One audit line. Ids and decisions only: never a child's name or lesson content. */
async function audit(
  actorId: string,
  record: Pick<CopilotApproval, "id" | "kind" | "planId" | "cardId" | "studentId">,
  decision: "applied" | "discarded" | "rejected" | "stale" | "superseded" | "refused",
  opts: { cardId?: string; note?: string } = {},
): Promise<void> {
  const tutor = await getTutor(actorId);
  await logCopilotDecision({
    by: actorId,
    ...(tutor?.agencyId && { agencyId: tutor.agencyId }),
    action: record.kind,
    planId: record.planId,
    ...((opts.cardId ?? record.cardId) && { cardId: opts.cardId ?? record.cardId }),
    ...(record.studentId && { studentId: record.studentId }),
    proposalId: record.id,
    decision,
    ...(opts.note && { note: opts.note }),
  });
}

/** The waiting proposal for a plan, if there is one. Never more than one. */
export function pendingCopilotProposal(plan: Pick<LessonPlan, "copilotApprovals">): CopilotApproval | undefined {
  return (plan.copilotApprovals ?? []).find((row) => row.status === "pending");
}

/** The proposal as the tutor's chat card shows it: a view of the stored record. */
export function proposalView(record: CopilotApproval): CopilotProposal {
  return {
    id: record.id,
    kind: record.kind,
    planId: record.planId,
    ...(record.cardId && { cardId: record.cardId }),
    ...record.preview,
    state: record.status,
    request: record.request,
    idempotencyKey: record.idempotencyKey,
    apply:
      record.payload.via === "draft"
        ? { via: "draft", draftId: record.id }
        : record.payload.via === "slide-ops"
          ? { via: "slide-ops", cardId: record.payload.cardId, ops: record.payload.ops }
          : { via: "card-fields", cardId: record.payload.cardId, fields: record.payload.fields },
  };
}

/**
 * Store a proposal the copilot just prepared, replacing any waiting one
 * (which is kept as history, marked discarded, and audited as superseded).
 * The base revision is read from the plan the preview was built from, so an
 * apply is checked against what the tutor actually saw.
 */
export async function saveCopilotProposal(input: {
  tutorId: string;
  plan: LessonPlan;
  kind: CopilotApproval["kind"];
  request: string;
  preview: CopilotApprovalPreview;
  payload: CopilotApproval["payload"];
}): Promise<{ proposal?: CopilotProposal; error?: string }> {
  const now = new Date().toISOString();
  const record: CopilotApproval = {
    id: randomUUID(),
    kind: input.kind,
    planId: input.plan.id,
    ...(input.plan.studentId && { studentId: input.plan.studentId }),
    ...(input.payload.via !== "draft" && { cardId: input.payload.cardId }),
    requester: input.tutorId,
    request: input.request,
    preview: input.preview,
    baseRevision: approvalRevision(input.plan, input.payload.via !== "draft" ? input.payload.cardId : undefined),
    status: "pending",
    idempotencyKey: randomUUID(),
    createdAt: now,
    payload: input.payload,
  };
  const superseded: CopilotApproval[] = [];
  const saved = await updatePlan(input.plan.id, (current) => {
    if (current.tutorId !== input.tutorId) return null;
    const rows = (current.copilotApprovals ?? []).map((row) => {
      if (row.status !== "pending") return row;
      superseded.push(row);
      return { ...row, status: "discarded" as const, decidedAt: now };
    });
    return { copilotApprovals: [...rows, record] };
  });
  if (!saved) return { error: "That plan could not be read just now. Nothing was changed." };
  for (const row of superseded) {
    await audit(input.tutorId, row, "superseded", { note: "A newer proposal replaced this one before it was decided." });
  }
  return { proposal: proposalView(record) };
}

/** The plan and the child (or group) it is for still belong to this tutor now. */
async function ownsPlan(plan: LessonPlan, tutorId: string): Promise<boolean> {
  if (plan.tutorId !== tutorId) return false;
  if (plan.studentId) {
    const student = await getStudent(plan.studentId);
    return Boolean(student && !student.archivedAt && student.tutorId === tutorId);
  }
  if (plan.groupId) {
    const group = await getGroup(plan.groupId);
    return Boolean(group && !group.archivedAt && group.tutorId === tutorId);
  }
  return true;
}

function stateError(status: CopilotApprovalStatus): string {
  if (status === "stale") return "The plan changed since this preview. Nothing was changed. Preview it again.";
  if (status === "applied") return "This proposal was already applied.";
  if (status === "discarded") return "This proposal was discarded. Nothing was changed.";
  if (status === "rejected") return "This proposal was turned down. Nothing was changed.";
  return "This proposal is no longer waiting. Ask the copilot again.";
}

async function setStatus(
  planId: string,
  proposalId: string,
  status: Exclude<CopilotApprovalStatus, "pending">,
  appliedCardId?: string,
): Promise<boolean> {
  let changed = false;
  const now = new Date().toISOString();
  await updatePlan(planId, (current) => {
    const rows = current.copilotApprovals ?? [];
    if (!rows.some((row) => row.id === proposalId && row.status === "pending")) return null;
    changed = true;
    return {
      copilotApprovals: rows.map((row) =>
        row.id === proposalId
          ? { ...row, status, decidedAt: now, ...(appliedCardId && { appliedCardId }) }
          : row,
      ),
    };
  });
  return changed;
}

/** The same read for an apply and a discard: flags, plan, ownership, proposal. */
async function waiting(input: {
  tutorId: string;
  planId: string;
  proposalId: string;
}): Promise<
  | { plan: LessonPlan; record: CopilotApproval }
  | { outcome: CopilotApprovalOutcome }
> {
  if (!(await copilotActionsOpenTo(input.tutorId))) {
    return { outcome: { ok: false, status: 404, error: "Not found." } };
  }
  const plan = await getPlan(input.planId);
  if (!plan) return { outcome: { ok: false, status: 404, error: "No such plan." } };
  const record = (plan.copilotApprovals ?? []).find((row) => row.id === input.proposalId);
  if (!(await ownsPlan(plan, input.tutorId))) {
    if (record) await audit(input.tutorId, record, "refused", { note: "The signed-in tutor does not own this plan." });
    return { outcome: { ok: false, status: 404, error: "No such plan." } };
  }
  if (!record) {
    return { outcome: { ok: false, status: 404, error: "That proposal is no longer waiting. Ask the copilot again." } };
  }
  return { plan, record };
}

/**
 * Apply one waiting proposal. The order is deliberate: authorize, check the
 * base revision, execute through the registry, then record the decision. A
 * failed write leaves the proposal waiting and nothing on the plan changed.
 */
export async function applyCopilotProposal(input: {
  tutorId: string;
  planId: string;
  proposalId: string;
  idempotencyKey?: string;
}): Promise<CopilotApprovalOutcome> {
  return oneAtATime(`copilot:${input.planId}:${input.proposalId}`, async () => {
    const found = await waiting(input);
    if ("outcome" in found) return found.outcome;
    const { plan, record } = found;

    // The kind is checked even though it came from this module: a stored
    // record is data, and an unregistered or consequential action never runs.
    if (!copilotActionAllowed(record.kind)) {
      await audit(input.tutorId, record, "refused", { note: "That action is not executable in this version." });
      const action = copilotAction(record.kind);
      return {
        ok: false,
        status: 403,
        error: action?.refusal ?? "That action is not available in this version. Nothing was changed.",
      };
    }

    if (record.status === "applied") {
      if (input.idempotencyKey && input.idempotencyKey !== record.idempotencyKey) {
        return { ok: false, status: 409, error: "This proposal was already applied.", state: "applied" };
      }
      return { ok: true, ...(record.appliedCardId && { cardId: record.appliedCardId }), already: true };
    }
    if (record.status !== "pending") {
      return { ok: false, status: 409, error: stateError(record.status), state: record.status };
    }
    if (input.idempotencyKey && input.idempotencyKey !== record.idempotencyKey) {
      return { ok: false, status: 409, error: "That request was already used. Nothing was changed." };
    }
    // A key belongs to one proposal: the same request replayed against a
    // different proposal is refused rather than executed a second time.
    const reused = input.idempotencyKey
      ? (plan.copilotApprovals ?? []).some(
          (row) => row.id !== record.id && row.status === "applied" && row.idempotencyKey === input.idempotencyKey,
        )
      : false;
    if (reused) return { ok: false, status: 409, error: "That request was already used. Nothing was changed." };

    // Re-read just before writing. A newer turn may have replaced this
    // waiting proposal, and the plan may have moved while this request
    // waited. The decision is only taken against the latest state.
    const latest = await getPlan(plan.id);
    const current = latest?.copilotApprovals?.find((row) => row.id === record.id);
    if (!latest || !current) {
      return { ok: false, status: 404, error: "That proposal is no longer waiting. Ask the copilot again." };
    }
    if (current.status !== "pending") {
      return { ok: false, status: 409, error: stateError(current.status), state: current.status };
    }

    // The plan's owner and the requester must still agree; ownership alone is
    // not enough to apply a proposal someone else prepared.
    if (current.requester !== latest.tutorId) {
      await audit(input.tutorId, current, "refused", { note: "The proposal was prepared by another tutor." });
      return { ok: false, status: 409, error: "This proposal was prepared by another tutor. Nothing was changed." };
    }

    if (approvalRevision(latest, current.cardId) !== current.baseRevision) {
      await setStatus(latest.id, current.id, "stale");
      await audit(input.tutorId, current, "stale", { note: "The plan or lesson changed since the preview." });
      return {
        ok: false,
        status: 409,
        error: "The plan changed since this preview. Nothing was changed. Preview it again.",
        state: "stale",
      };
    }

    const executed = await runCopilotAction(current.kind, {
      tutorId: input.tutorId,
      plan: latest,
      approval: current,
    });
    if (!executed.ok) {
      await audit(input.tutorId, current, "refused", { note: executed.error });
      return { ok: false, status: executed.status, error: executed.error };
    }

    await setStatus(latest.id, current.id, "applied", executed.cardId);
    await audit(input.tutorId, current, "applied", {
      ...(executed.cardId && { cardId: executed.cardId }),
      ...(executed.already && { note: "Already applied; the same result was returned." }),
    });
    return { ok: true, ...(executed.cardId && { cardId: executed.cardId }), ...(executed.already && { already: true }) };
  });
}

/**
 * Put a waiting proposal away without touching the plan's contents. A
 * proposal already decided is refused: a decision is final, and the record
 * stays as history.
 */
export async function decideCopilotProposal(input: {
  tutorId: string;
  planId: string;
  proposalId: string;
  decision: "discard" | "reject";
}): Promise<CopilotApprovalOutcome> {
  return oneAtATime(`copilot:${input.planId}:${input.proposalId}`, async () => {
    const found = await waiting(input);
    if ("outcome" in found) return found.outcome;
    const { plan, record } = found;
    if (record.status !== "pending") {
      return { ok: false, status: 409, error: stateError(record.status), state: record.status };
    }
    const status = input.decision === "reject" ? "rejected" : "discarded";
    const changed = await setStatus(plan.id, record.id, status);
    if (!changed) {
      return { ok: false, status: 409, error: "This proposal was already decided. Nothing was changed." };
    }
    await audit(input.tutorId, record, status);
    return { ok: true };
  });
}
