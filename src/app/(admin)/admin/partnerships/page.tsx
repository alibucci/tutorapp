import { WorkspaceLinks } from "@/components/admin/WorkspaceLinks";
import { partnershipCounts } from "@/lib/adminView";
import { requireAdmin } from "@/lib/auth";
import { billingEnabled, PARTNERS } from "@/lib/billing";

export const dynamic = "force-dynamic";
export const metadata = { title: "Partnerships" };

/**
 * Partnerships (UI/UX V2, Admin): how many learners each partner brought,
 * counted from the pilot records, and where the agreements live. Counts
 * only: no learner, family or payment detail. Agreements, commission and
 * the CRM stay in the workspace, never copied here.
 */
export default async function PartnershipsPage() {
  await requireAdmin();
  const on = billingEnabled();
  const counts = on ? await partnershipCounts() : [];

  return (
    <div className="v2-admin-layout">
      <div className="stack-lg min-w-0">
        <header>
          <h1 className="t-display">Partnerships</h1>
          <p className="t-body t-muted mt-2">Partners who bring families to Aloudli, and the learners each one brought.</p>
        </header>
        {!on ? (
          <p className="note note-quiet">Referrals are recorded with pilot billing, which is switched off on this server. Nothing is counted yet.</p>
        ) : (
          <div className="v2-admin-scroll">
            <table className="v2-admin-table">
              <thead>
                <tr>
                  <th scope="col">Partner</th>
                  <th scope="col">Learners referred</th>
                  <th scope="col">In trial</th>
                  <th scope="col">Paid</th>
                  <th scope="col">Past trial, unpaid</th>
                </tr>
              </thead>
              <tbody>
                {counts.map((c) => (
                  <tr key={c.partner}>
                    <th scope="row">{c.partner === "none" ? "No partner recorded" : PARTNERS[c.partner]}</th>
                    <td>{c.total}</td>
                    <td>{c.trial}</td>
                    <td>{c.paid}</td>
                    <td>{c.unpaid}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="t-caption t-muted">
          Counted from the pilot records when the page opened. Commission is worked out in the workspace from these counts, not here.
        </p>
      </div>
      <WorkspaceLinks keys={["agreement", "commission", "crm", "payments"]} />
    </div>
  );
}
