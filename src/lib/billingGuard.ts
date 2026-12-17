import { accessOf, billingEnabled, PAUSE_EXEMPT_PURPOSES, type Access, type BillingRecord } from "./billing";
import { getBilling } from "./store";
import { usageNow } from "./usage";

/**
 * The server-side stop for a paused learner (E4), kept apart from the rest of
 * the billing service so the paid-call modules (llm, imageGen, speech,
 * pronounce) can use it without pulling in mail and notices.
 */

/** The learner's record and where they stand, or null for "not part of the pilot". */
export async function billingFor(studentId: string, now = Date.now()): Promise<{ record: BillingRecord; access: Access } | null> {
  if (!billingEnabled()) return null;
  const record = await getBilling(studentId);
  return record ? { record, access: accessOf(record, now) } : null;
}

export async function learnerPaused(studentId: string, now = Date.now()): Promise<boolean> {
  return (await billingFor(studentId, now))?.access.state === "paused";
}

/** What a tutor is told when paid work for a paused learner is refused. */
export const PAUSED_MESSAGE =
  "Paused: this learner's free trial or paid month has ended. Aloudli support restores it once the family's payment is confirmed.";

export class LearnerPaused extends Error {
  constructor() {
    super(PAUSED_MESSAGE);
    this.name = "LearnerPaused";
  }
}

/**
 * The HTTP status for a failed piece of paid work: 409 when the learner is
 * paused (a known state, not a server fault, so clients must not retry it as
 * one), the fallback otherwise. Checked by name as well, so an error that
 * crossed a bundle boundary still counts.
 */
export function failureStatus(e: unknown, fallback = 502): number {
  return e instanceof LearnerPaused || (e instanceof Error && e.name === "LearnerPaused") ? 409 : fallback;
}

/**
 * Called before every paid model, picture, speech and pronunciation call. The
 * learner and purpose come from the work's usage context, so a route that
 * forgot to check still cannot spend for a paused learner.
 */
export async function assertPaidWorkAllowed(): Promise<void> {
  if (!billingEnabled()) return;
  const { studentId, purpose } = usageNow();
  if (!studentId || (purpose && PAUSE_EXEMPT_PURPOSES.includes(purpose))) return;
  if (await learnerPaused(studentId)) throw new LearnerPaused();
}
