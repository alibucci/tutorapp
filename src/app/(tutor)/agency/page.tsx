import { notFound } from "next/navigation";
import { AgencyOversight } from "@/components/AgencyOversight";
import { agencyTenantsEnabled } from "@/lib/agency";
import { agencyOverview } from "@/lib/agencyOversight";
import { requireSession } from "@/lib/auth";
import { getTutor } from "@/lib/store";

export const dynamic = "force-dynamic";
export const metadata = { title: "Agency" };

/**
 * The agency admin's overview (F17-T03).
 *
 * Hidden while AGENCY_TENANTS is off, and 404 for anyone who is not an agency
 * admin of an agency: the read door in agencyOverview is the same one F17-T02
 * uses. A member sees nothing here, and another tenant's admin never learns
 * this page exists.
 */
export default async function AgencyPage() {
  const session = await requireSession();
  if (session.role !== "tutor" || !agencyTenantsEnabled()) notFound();

  const me = await getTutor(session.id);
  if (!me || me.agencyRole !== "admin" || !me.agencyId) notFound();

  const result = await agencyOverview(session, me.agencyId);
  if (!("overview" in result)) notFound();
  const { overview } = result;

  return (
    <div className="stack-lg">
      <header>
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="t-display">{overview.agency.name}</h1>
          {overview.agency.archivedAt && <span className="tag tag-warn">archived</span>}
        </div>
        <p className="t-body t-muted mt-2 max-w-[44rem]">
          Counts and statuses for this agency&rsquo;s tutors: learners, groups, planned lessons,
          assignments already handed in and plan objectives. Aggregate only &mdash; no child is
          named, no tutor is ranked, and nothing is inferred from attendance.
        </p>
      </header>
      <AgencyOversight overview={overview} />
    </div>
  );
}
