import { NextResponse } from "next/server";
import { z } from "zod";
import {
  billingEnabled,
  correctReferral,
  pauseRecord,
  recordPayment,
  recordRefund,
  restoreRecord,
  type BillingRecord,
  type Outcome,
} from "@/lib/billing";
import { getSession } from "@/lib/auth";
import { LIMIT, readJson } from "@/lib/http";
import { newPaymentId } from "@/lib/billingService";
import { getBilling, logBillingEvent, updateBilling } from "@/lib/store";

const Day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const Body = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("payment"),
    reference: z.string().max(80),
    amount: z.number(),
    receivedOn: Day,
    /** The operator saw the money arrive: a screenshot or a parent's word is not enough. */
    verified: z.literal(true),
  }),
  z.object({
    action: z.literal("refund"),
    of: z.string().min(1).max(80),
    reference: z.string().max(80),
    amount: z.number(),
    receivedOn: Day,
    endAccess: z.boolean(),
  }),
  z.object({ action: z.literal("pause") }),
  z.object({ action: z.literal("restore") }),
  z.object({ action: z.literal("referral"), partner: z.enum(["cheerplay"]).nullable(), code: z.string().max(40).optional() }),
]);

/**
 * The operator's actions on one enrolled learner (E4/E5). Each is checked
 * against the record as it is under its lock, written whole, and logged.
 */
export async function POST(request: Request, { params }: { params: Promise<{ studentId: string }> }) {
  if (!billingEnabled()) return NextResponse.json({ error: "Not found." }, { status: 404 });
  const session = await getSession();
  if (session?.role !== "admin") return NextResponse.json({ error: "Not allowed." }, { status: 403 });
  const { studentId } = await params;
  if (!(await getBilling(studentId))) return NextResponse.json({ error: "This learner is not enrolled." }, { status: 404 });
  const raw = await readJson<unknown>(request, LIMIT.small);
  if (raw instanceof Response) return raw;
  const parsed = Body.safeParse(raw);
  if (!parsed.success) {
    const verified = parsed.error.issues.some((i) => i.path[0] === "verified");
    return NextResponse.json(
      { error: verified ? "Confirm you saw the money arrive before recording it." : "Check the form." },
      { status: 400 },
    );
  }
  const body = parsed.data;
  const by = "admin:superadmin";
  const now = Date.now();
  const id = newPaymentId();
  let outcome: Outcome | null = null;
  let before: BillingRecord | null = null;

  const saved = await updateBilling(studentId, (current) => {
    before = current;
    switch (body.action) {
      case "payment":
        outcome = recordPayment(current, { id, reference: body.reference, amount: body.amount, receivedOn: body.receivedOn, by, now });
        break;
      case "refund":
        outcome = recordRefund(current, { id, of: body.of, reference: body.reference, amount: body.amount, receivedOn: body.receivedOn, endAccess: body.endAccess, by, now });
        break;
      case "pause":
        outcome = pauseRecord(current, by, now);
        break;
      case "restore":
        outcome = restoreRecord(current, now);
        break;
      case "referral":
        outcome = correctReferral(current, { partner: body.partner, code: body.code?.trim() || undefined, by, now });
        break;
    }
    // The whole record, replaced: fields the action removed must go too.
    return outcome.ok ? withRemoved(current, outcome.record) : null;
  });
  const result = outcome as Outcome | null;
  if (!saved || !result) return NextResponse.json({ error: "This learner is not enrolled." }, { status: 404 });
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: 409 });

  const was = before as BillingRecord | null;
  const entry: Record<string, string | number | boolean | undefined> = {};
  if (body.action === "payment" || body.action === "refund") {
    Object.assign(entry, { paymentId: id, reference: body.reference.trim(), amount: body.amount, currency: "CNY", paidThrough: saved.paidThrough });
    if (body.action === "refund") Object.assign(entry, { refundOf: body.of, endAccess: body.endAccess });
  }
  if (body.action === "referral") {
    Object.assign(entry, {
      fromPartner: was?.referral?.partner,
      fromCode: was?.referral?.code,
      partner: body.partner ?? undefined,
      code: body.code?.trim() || undefined,
    });
  }
  await logBillingEvent({ event: body.action, studentId, by, ...entry });
  return NextResponse.json(saved);
}

/** updateRecord merges; a field the action took away is set to undefined so it is dropped. */
function withRemoved(current: BillingRecord, next: BillingRecord): Partial<BillingRecord> {
  const patch: Partial<BillingRecord> = { ...next };
  for (const key of Object.keys(current) as (keyof BillingRecord)[]) {
    if (!(key in next)) (patch as Record<string, unknown>)[key] = undefined;
  }
  return patch;
}
