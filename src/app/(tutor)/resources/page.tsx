import Link from "next/link";
import { notFound } from "next/navigation";
import { ResourceLibrary } from "@/components/resources/ResourceLibrary";
import { ChevronLeft } from "@/components/ui";
import { agencyTenantsEnabled } from "@/lib/agency";
import { requireSession } from "@/lib/auth";
import { viewsOf } from "@/lib/resourceAccess";
import { visibleLibraryOf, SHARED_RESOURCE_NOTE } from "@/lib/resources";
import { getAgency, getTutor, listGroups, listStudents } from "@/lib/store";
import { resourcesOpenTo } from "@/lib/tutorList";

export const dynamic = "force-dynamic";

/**
 * The tutor's own textbooks, worksheets and curricula (F09), for lessons to
 * be built from. Personal: nobody else's are here, and nobody else sees these
 * - except that a resource its owner shares with their agency is listed for
 * that agency's tutors too (F17-T04), as a supplement only. A tutor outside
 * the agency sees nothing of it.
 */
export default async function ResourcesPage() {
  const session = await requireSession();
  if (session.role !== "tutor" || !(await resourcesOpenTo(session.id))) notFound();
  const me = await getTutor(session.id);
  const agency = agencyTenantsEnabled() && me?.agencyId ? await getAgency(me.agencyId) : null;
  const [resources, groups, students] = await Promise.all([
    visibleLibraryOf(session.id),
    listGroups(session.id),
    listStudents(session.id),
  ]);
  const share =
    agency && !agency.archivedAt
      ? {
          agencyName: agency.name,
          canShare: Boolean(me?.active),
          canRevokeAny: me?.agencyRole === "admin",
          note: SHARED_RESOURCE_NOTE,
        }
      : undefined;

  return (
    <div className="stack-lg max-w-3xl">
      <header className="flex items-center gap-2 -ml-3">
        <Link href="/plans" aria-label="Back to plans" className="grid h-11 w-11 shrink-0 place-items-center rounded-[var(--radius)]">
          <ChevronLeft />
        </Link>
        <span>
          <h1 className="t-title">Resources</h1>
          <p className="t-small t-muted">
            Your textbooks and worksheets. Attach one to a lesson and it is built from them.
            {share ? ` Resources you share with ${share.agencyName} appear for its tutors as a supplement only.` : ""}
          </p>
        </span>
      </header>
      <ResourceLibrary
        resources={await viewsOf(resources, session.id)}
        groups={groups.filter((g) => !g.archivedAt).map((g) => ({ id: g.id, name: g.name }))}
        students={students.map((s) => ({ id: s.id, name: s.name }))}
        share={share}
      />
    </div>
  );
}
