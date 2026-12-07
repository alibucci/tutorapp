import Link from "next/link";
import { notFound } from "next/navigation";
import { AgencyOversight } from "@/components/AgencyOversight";
import { agencyTenantsEnabled } from "@/lib/agency";
import { agencyOverview } from "@/lib/agencyOversight";
import { requireAdmin } from "@/lib/auth";

export const dynamic = "force-dynamic";
export const metadata = { title: "Agency oversight" };

type Params = { params: Promise<{ id: string }> };

/**
 * The superadmin's view of any one agency (F17-T03). Opened from the agency
 * cards on /admin; hidden while AGENCY_TENANTS is off. Archived agencies stay
 * readable, because their records are kept; the page marks them.
 */
export default async function AdminAgencyPage({ params }: Params) {
  const session = await requireAdmin();
  if (!agencyTenantsEnabled()) notFound();

  const { id } = await params;
  const result = await agencyOverview(session, id);
  if (!("overview" in result)) notFound();
  const { overview } = result;

  return (
    <div className="stack-lg">
      <header>
        <Link href="/admin" className="t-small t-muted">
          &larr; Administration
        </Link>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <h1 className="t-display">{overview.agency.name}</h1>
          {overview.agency.archivedAt && <span className="tag tag-warn">archived</span>}
        </div>
        <p className="t-body t-muted mt-2 max-w-[44rem]">
          Aggregate oversight for this agency. Counts and freshness only: no child is named, no
          private note is read, and no tutor is ranked. Unsupported metrics are marked &ldquo;not
          available&rdquo; rather than guessed.
        </p>
      </header>
      <AgencyOversight overview={overview} />
    </div>
  );
}
