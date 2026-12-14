import { accessOf, PARTNERS, refundable, type Access, type BillingPayment, type BillingTrial } from "./billing";
import { listBilling, listStudents, listTutors, readBillingEvents } from "./store";

/** One enrolled learner as the operator's page shows them (E1-E5). */
export type BillingRow = {
  id: string;
  learner: string;
  tutor: string;
  access: Access;
  partner: string | null;
  code: string | null;
  price: number;
  trial: BillingTrial | null;
  paidThrough: string | null;
  payments: (BillingPayment & { left: number })[];
  notices: { key: string; at: string; state: string }[];
  history: { at: string; event: string; detail: string }[];
};

/** Every enrolled learner, and who could still be enrolled. Operator only. */
export async function billingOverview(): Promise<{ rows: BillingRow[]; candidates: { id: string; label: string }[] }> {
  const now = Date.now();
  const [records, students, tutors, events] = await Promise.all([listBilling(), listStudents(), listTutors(), readBillingEvents()]);
  const studentById = new Map(students.map((s) => [s.id, s]));
  const tutorName = new Map(tutors.map((t) => [t.id, t.name]));

  const rows: BillingRow[] = records
    .map((r) => {
      const s = studentById.get(r.id);
      return {
        id: r.id,
        learner: s?.name ?? "A deleted learner",
        tutor: s ? (tutorName.get(s.tutorId) ?? "—") : "—",
        access: accessOf(r, now),
        partner: r.referral ? PARTNERS[r.referral.partner] : null,
        code: r.referral?.code ?? null,
        price: r.offer.priceCny,
        trial: r.trial ?? null,
        paidThrough: r.paidThrough ?? null,
        payments: r.payments.map((p) => ({ ...p, left: p.kind === "payment" ? refundable(r, p.id) : 0 })),
        notices: Object.entries(r.reminders).map(([key, v]) => ({ key: key.split("|").slice(1).join(" · "), at: v!.at, state: v!.state })),
        history: events
          .filter((e) => e.studentId === r.id)
          .slice(0, 30)
          .map((e) => ({ at: String(e.at), event: String(e.event), detail: detailOf(e) })),
      };
    })
    .sort((a, b) => a.learner.localeCompare(b.learner));

  const enrolled = new Set(records.map((r) => r.id));
  const candidates = students
    .filter((s) => !s.archivedAt && !enrolled.has(s.id))
    .map((s) => ({ id: s.id, label: `${s.name} — ${tutorName.get(s.tutorId) ?? "no tutor"}` }))
    .sort((a, b) => a.label.localeCompare(b.label));

  return { rows, candidates };
}

const SHANGHAI_DAY = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Shanghai" });

function detailOf(e: Record<string, unknown>): string {
  const bits: string[] = [];
  if (typeof e.amount === "number") bits.push(`¥${e.amount}`);
  if (typeof e.reference === "string") bits.push(`ref ${e.reference}`);
  if (typeof e.paidThrough === "string") bits.push(`paid through ${SHANGHAI_DAY.format(new Date(e.paidThrough))}`);
  if (typeof e.via === "string") bits.push(`from a ${e.via}`);
  if (typeof e.milestone === "string") bits.push(String(e.milestone));
  if (typeof e.channel === "string") bits.push(String(e.channel));
  if (typeof e.state === "string") bits.push(String(e.state));
  if (e.event === "referral") bits.push(`${e.fromPartner ?? "no partner"} ${e.fromCode ?? ""} → ${e.partner ?? "no partner"} ${e.code ?? ""}`.replace(/\s+/g, " "));
  else if (typeof e.code === "string") bits.push(`code ${e.code}`);
  if (e.endAccess === true) bits.push("access ended");
  return bits.join(" · ");
}
