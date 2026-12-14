import { fullBoardMessage, roomOn, updateCard } from "../plans";
import { TOPIC_MAX } from "../planShared";
import { OpsIn } from "../slideSave";
import { keepVersion } from "../slideRevisions";
import { saveSlideOps } from "../slideWrites";
import { updatePlan } from "../store";
import { copilotOpenTo, plansOpenTo } from "../tutorList";
import type { CopilotApproval, LessonPlan, PlanCard } from "../types";
import { approvalRevision } from "./revision";

/**
 * The single registry of everything the copilot may prepare (F07-T05, per
 * ARCH-F07). Every proposal names a kind that is listed here; an unregistered
 * kind is refused at execution, so no new capability can appear by accident.
 *
 * Risk classification decides what may run in this slice:
 * - read_only: an answer; nothing to execute (F07-T02).
 * - reversible: a lesson or slide change the tutor reviews, applies and can
 *   undo through the plan's own saves. These are the only executable kinds.
 * - consequential: sending to a family, publishing, deleting, reordering the
 *   plan, scheduling, or changing objectives/curriculum. They are registered
 *   and refused: no code path in this slice executes them. They need an
 *   approval flow and product decisions that do not exist yet.
 *
 * Each executable entry wraps an operation that already exists (the F03/F04
 * lesson builder's card, the F06 slide save, the card's own save). The copilot
 * never reimplements one.
 */

export type CopilotRisk = "read_only" | "reversible" | "consequential";

export type CopilotActionKind =
  | "create_lesson"
  | "edit_slides"
  | "edit_card"
  | "send_to_family"
  | "publish_lesson"
  | "delete_lesson"
  | "reorder_plan"
  | "schedule_change"
  | "curriculum_change";

export type CopilotActionDefinition = {
  kind: CopilotActionKind;
  /** What the tutor asked for, in a few words. */
  label: string;
  risk: CopilotRisk;
  /** Whether this slice may execute it. False for every consequential kind. */
  executable: boolean;
  /** What the tutor must see before it runs. Every executable action is a stored preview. */
  approval: "preview" | "auto";
  /** Plain words for a refused kind: what did not happen. */
  refusal?: string;
};

export const COPILOT_ACTIONS: readonly CopilotActionDefinition[] = [
  {
    kind: "create_lesson",
    label: "Draft a new lesson",
    risk: "reversible",
    executable: true,
    approval: "preview",
  },
  {
    kind: "edit_slides",
    label: "Change a lesson's slides",
    risk: "reversible",
    executable: true,
    approval: "preview",
  },
  {
    kind: "edit_card",
    label: "Change a lesson card's own fields",
    risk: "reversible",
    executable: true,
    approval: "preview",
  },
  {
    kind: "send_to_family",
    label: "Send something to a family",
    risk: "consequential",
    executable: false,
    approval: "preview",
    refusal: "Sending to a family is not available in this version. Nothing was sent.",
  },
  {
    kind: "publish_lesson",
    label: "Publish a lesson",
    risk: "consequential",
    executable: false,
    approval: "preview",
    refusal: "Publishing is not available in this version. Nothing was published.",
  },
  {
    kind: "delete_lesson",
    label: "Delete a lesson or card",
    risk: "consequential",
    executable: false,
    approval: "preview",
    refusal: "Deleting is not available in this version. Nothing was deleted.",
  },
  {
    kind: "reorder_plan",
    label: "Reorder the plan",
    risk: "consequential",
    executable: false,
    approval: "preview",
    refusal: "Reordering the plan is not available in this version. The plan is unchanged.",
  },
  {
    // FF-001: prepared from the tutor's words and applied only on their
    // Confirm, through copilot/schedule.ts and the settings page's own
    // scheduleService - never through a plan approval (it has no EXECUTE
    // entry here). The tutor can change it back the same way; nothing is sent
    // to the family.
    kind: "schedule_change",
    label: "Change the schedule",
    risk: "reversible",
    executable: true,
    approval: "preview",
  },
  {
    kind: "curriculum_change",
    label: "Change objectives or the curriculum",
    risk: "consequential",
    executable: false,
    approval: "preview",
    refusal:
      "Changing the plan's objectives or curriculum is not available in this version. The plan is unchanged.",
  },
];

const BY_KIND = new Map<string, CopilotActionDefinition>(COPILOT_ACTIONS.map((action) => [action.kind, action]));

/** The action for a kind, or null when the copilot has no such action. */
export function copilotAction(kind: string): CopilotActionDefinition | null {
  return BY_KIND.get(kind) ?? null;
}

/** Whether this slice may execute the kind: registered, executable, and never consequential. */
export function copilotActionAllowed(kind: string): boolean {
  const action = copilotAction(kind);
  return Boolean(action && action.executable && action.risk !== "consequential");
}

/** The kinds the copilot can actually prepare and apply in this slice. */
export const EXECUTABLE_COPILOT_KINDS = ["create_lesson", "edit_slides", "edit_card"] as const;
export type ExecutableCopilotKind = (typeof EXECUTABLE_COPILOT_KINDS)[number];

/** The registered kinds that are deliberately refused for now. */
export const REFUSED_COPILOT_KINDS = [
  "send_to_family",
  "publish_lesson",
  "delete_lesson",
  "reorder_plan",
  "curriculum_change",
] as const;

/**
 * Acting needs both pilots: the copilot's own, and the lesson-plan one the
 * existing builder and saves are behind. With only the copilot open, the turn
 * stays read-only (and an action request is a plain answer).
 */
export async function copilotActionsOpenTo(tutorId: string): Promise<boolean> {
  return (await copilotOpenTo(tutorId)) && (await plansOpenTo(tutorId));
}

export type CopilotExecutionInput = {
  /** The signed-in tutor whose ownership was just re-checked. */
  tutorId: string;
  /** The plan as it was read for this apply. */
  plan: LessonPlan;
  /** The stored approval, with the preview and the payload. */
  approval: CopilotApproval;
};

export type CopilotExecutionResult =
  | { ok: true; cardId?: string; already?: boolean }
  | { ok: false; status: number; error: string };

const refused = (status: number, error: string): CopilotExecutionResult => ({ ok: false, status, error });

/**
 * Run one registered action. This is the only door to a copilot write: it
 * looks the kind up, refuses anything unregistered or consequential, and then
 * calls the entry's execute. Nothing else executes a copilot action.
 */
export async function runCopilotAction(
  kind: string,
  input: CopilotExecutionInput,
): Promise<CopilotExecutionResult> {
  const action = copilotAction(kind);
  if (!action) return refused(403, "That action is not one the copilot can take. Nothing was changed.");
  if (!action.executable || action.risk === "consequential") {
    return refused(403, action.refusal ?? "That action is not available in this version. Nothing was changed.");
  }
  if (input.approval.kind !== kind) {
    return refused(409, "This proposal does not match the action. Nothing was changed.");
  }
  const execute = EXECUTE[kind as ExecutableCopilotKind];
  if (!execute) return refused(403, "That action is not available in this version. Nothing was changed.");
  return execute(input);
}

const EXECUTE: Record<ExecutableCopilotKind, (input: CopilotExecutionInput) => Promise<CopilotExecutionResult>> = {
  create_lesson: createLesson,
  edit_slides: editSlides,
  edit_card: editCard,
};

/**
 * Keep the drafted lesson: the card joins the plan's board with the plan's
 * own save, and its materials are kept as the lesson's first version. The
 * card's id makes a repeated keep a no-op rather than a second copy, and the
 * base revision is checked once more inside the plan's lock.
 */
async function createLesson({ tutorId, plan, approval }: CopilotExecutionInput): Promise<CopilotExecutionResult> {
  if (approval.payload.via !== "draft") return refused(409, "This proposal has no lesson to keep.");
  const card = approval.payload.card;
  if (plan.cards.some((c) => c.id === card.id)) return { ok: true, cardId: card.id, already: true };

  let added = false;
  let already = false;
  let reason: string | undefined;
  const saved = await updatePlan(plan.id, (current) => {
    if (current.tutorId !== tutorId) {
      reason = "No such plan.";
      return null;
    }
    if (current.cards.some((c) => c.id === card.id)) {
      already = true;
      return null;
    }
    if (approvalRevision(current) !== approval.baseRevision) {
      reason = "The plan changed since this preview. Nothing was changed.";
      return null;
    }
    if (roomOn(current) <= 0) {
      reason = fullBoardMessage(current);
      return null;
    }
    added = true;
    return { cards: [...current.cards, card] };
  });
  if (added && saved && card.materials) {
    await keepVersion({ tutorId, planId: plan.id, cardId: card.id }, card.materials, "built");
    return { ok: true, cardId: card.id };
  }
  if (already) return { ok: true, cardId: card.id, already: true };
  return refused(409, reason ?? "That lesson could not be added. Nothing was changed.");
}

/**
 * Apply the slide edits through the editor's own save: every operation is
 * checked against the slide the AI was shown, the lesson before the change is
 * kept as a version, and the worksheets and every other slide stay as they
 * are. The stored operations are parsed again here - a proposal record is not
 * trusted just because it is on the plan.
 */
async function editSlides({ plan, approval }: CopilotExecutionInput): Promise<CopilotExecutionResult> {
  if (approval.payload.via !== "slide-ops") return refused(409, "This proposal has no slide change to apply.");
  const parsed = OpsIn.safeParse({ ops: approval.payload.ops, ai: true });
  if (!parsed.success) return refused(409, "Those changes could not be read. Nothing was changed.");
  const saved = await saveSlideOps({
    plan,
    cardId: approval.payload.cardId,
    ops: parsed.data.ops,
    ai: true,
  });
  if (!saved.ok) return refused(saved.status, saved.error);
  return { ok: true, cardId: approval.payload.cardId, ...(saved.changed ? {} : { already: true }) };
}

/**
 * Change only the card fields the tutor named, through the card's own save.
 * The plan's objectives, the slides and the family's requirements are not
 * part of the patch.
 */
async function editCard({ plan, approval }: CopilotExecutionInput): Promise<CopilotExecutionResult> {
  if (approval.payload.via !== "card-fields") return refused(409, "This proposal has no card change to apply.");
  const { cardId, fields } = approval.payload;
  if (fields.topic !== undefined) {
    if (typeof fields.topic !== "string" || fields.topic.trim().length > TOPIC_MAX) {
      return refused(409, "That topic could not be read. Nothing was changed.");
    }
  }
  let changed = false;
  let stale = false;
  const done = await updateCard(plan.id, cardId, (card, current) => {
    // Re-check the base revision inside the plan's own lock, so a write that
    // landed between the approval read and this one cannot be overwritten.
    if (approvalRevision(current, cardId) !== approval.baseRevision) {
      stale = true;
      return null;
    }
    const patch: Partial<PlanCard> = {};
    if (fields.topic !== undefined) {
      const topic = fields.topic.replace(/\s+/g, " ").trim().slice(0, TOPIC_MAX);
      if (topic && topic !== card.topic) patch.topic = topic;
    }
    if (fields.goal !== undefined) {
      const goal = fields.goal.replace(/\s+/g, " ").trim().slice(0, 140);
      if (goal && goal !== card.goal) patch.goal = goal;
    }
    if (fields.words !== undefined) {
      const words = fields.words
        .map((word) => word.replace(/\s+/g, " ").trim().slice(0, 24))
        .filter(Boolean)
        .slice(0, 6);
      if (words.length && JSON.stringify(words) !== JSON.stringify(card.words)) patch.words = words;
    }
    if (!Object.keys(patch).length) return null;
    changed = true;
    return patch;
  });
  if (stale) return refused(409, "The plan changed since this preview. Nothing was changed. Preview it again.");
  if (!done) return refused(404, "No such lesson. Nothing was changed.");
  return { ok: true, cardId, ...(changed ? {} : { already: true }) };
}
