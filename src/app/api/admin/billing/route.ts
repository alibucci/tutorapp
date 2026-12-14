import { NextResponse } from "next/server";
import { z } from "zod";
import { billingEnabled, newRecord, validCode } from "@/lib/billing";
import { getSession } from "@/lib/auth";
import { LIMIT, readJson } from "@/lib/http";
import { createBilling, getStudent, logBillingEvent } from "@/lib/store";

const Body = z.object({
  studentId: z.string().min(1).max(80),
  partner: z.enum(["cheerplay"]).nullable(),
  code: z.string().max(40).optional(),
});

/**
 * Enrol a learner in the pilot (E1/E5): the operator only, with the server
 * switch on. Absent while it is off, as if the door did not exist.
 */
export async function POST(request: Request) {
  if (!billingEnabled()) return NextResponse.json({ error: "Not found." }, { status: 404 });
  const session = await getSession();
  if (session?.role !== "admin") return NextResponse.json({ error: "Not allowed." }, { status: 403 });
  const raw = await readJson<unknown>(request, LIMIT.small);
  if (raw instanceof Response) return raw;
  const parsed = Body.safeParse(raw);
  if (!parsed.success) return NextResponse.json({ error: "Choose a learner." }, { status: 400 });
  const { studentId, partner } = parsed.data;
  const code = parsed.data.code?.trim() || undefined;
  if (code && !validCode(code)) return NextResponse.json({ error: "A code is letters, numbers and -." }, { status: 400 });
  const student = await getStudent(studentId);
  if (!student || student.archivedAt) return NextResponse.json({ error: "No such learner." }, { status: 404 });
  const by = "admin:superadmin";
  const record = await createBilling(newRecord({ studentId, by, now: new Date().toISOString(), partner: partner ?? undefined, code }));
  if (!record) return NextResponse.json({ error: "This learner is already enrolled." }, { status: 409 });
  await logBillingEvent({ event: "enrolled", studentId, by, partner: partner ?? undefined, code, offer: record.offer.version, price: record.offer.priceCny });
  return NextResponse.json(record, { status: 201 });
}
