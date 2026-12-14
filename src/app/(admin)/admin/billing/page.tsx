import { notFound } from "next/navigation";
import { BillingAdmin } from "@/components/admin/BillingAdmin";
import { billingEnabled, POLICY_VERSION } from "@/lib/billing";
import { billingOverview } from "@/lib/billingAdmin";
import { requireAdmin } from "@/lib/auth";
import { supportWechat } from "@/lib/billingCopy";

export const dynamic = "force-dynamic";
export const metadata = { title: "Pilot billing" };

/**
 * The pilot's commercial records (E1-E5), for the operator. Absent unless the
 * server switch PILOT_BILLING is on. Payments are entered by hand after the
 * money is seen to arrive; nothing here charges anyone.
 */
export default async function BillingPage() {
  await requireAdmin();
  if (!billingEnabled()) notFound();
  const { rows, candidates } = await billingOverview();

  return (
    <div className="stack-lg">
      <header>
        <h1 className="t-display">Pilot billing</h1>
        <p className="t-body t-muted mt-2">
          Learners in the CheerPlay pilot. A learner&apos;s 14-day trial starts at their first real processed lesson. Record a payment
          only after you have seen the money arrive; each one buys a calendar month from today, or from the end of the paid month
          still running. Rules in force: {POLICY_VERSION} (proposed defaults, not customer terms).
        </p>
        {!supportWechat() && (
          <p className="note note-warn mt-3">
            Parents are not shown a support WeChat ID yet: set SUPPORT_WECHAT on the server.
          </p>
        )}
      </header>
      <BillingAdmin rows={rows} candidates={candidates} />
    </div>
  );
}
