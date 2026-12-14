import Link from "next/link";
import { notFound } from "next/navigation";
import { ResourceFinder } from "@/components/resources/ResourceFinder";
import { ResourceLibrary } from "@/components/resources/ResourceLibrary";
import { agencyTenantsEnabled } from "@/lib/agency";
import { requireSession } from "@/lib/auth";
import { viewsOf } from "@/lib/resourceAccess";
import { nextLessonOf } from "@/lib/resourceDiscovery";
import { visibleLibraryOf, SHARED_RESOURCE_NOTE } from "@/lib/resources";
import { getAgency, getTutor, listGroups, listPlans, listStudents } from "@/lib/store";
import { plansOpenTo, resourcesOpenTo } from "@/lib/tutorList";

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
  const [resources, groups, students, library, plans] = await Promise.all([
    visibleLibraryOf(session.id),
    listGroups(session.id),
    listStudents(session.id),
    plansOpenTo(session.id),
    listPlans(session.id),
  ]);
  // Each learner's next planned lesson, to start a search from (FF-008).
  const learners = students
    .filter((s) => !s.archivedAt)
    .map((s) => {
      const next = nextLessonOf(plans, s.id);
      return { id: s.id, name: s.name, ...(next && { next: { topic: next.topic } }) };
    });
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
    <div className="stack-lg max-w-4xl">
      <header>
        <h1 className="t-display">Resources</h1>
        <p className="t-body t-muted mt-2">
          Your textbooks and worksheets. Attach one to a lesson and it is built from them.
          {share ? ` Resources you share with ${share.agencyName} appear for its tutors as a supplement only.` : ""}
        </p>
      </header>
      {library && (
        <nav className="v2-tabs" aria-label="Your materials">
          <Link href="/resources" aria-current="page">
            Teaching resources
          </Link>
          <Link href="/library">Lesson library</Link>
        </nav>
      )}
      <ResourceFinder learners={learners} />
      <ResourceLibrary
        resources={await viewsOf(resources, session.id)}
        groups={groups.filter((g) => !g.archivedAt).map((g) => ({ id: g.id, name: g.name }))}
        students={students.map((s) => ({ id: s.id, name: s.name }))}
        share={share}
      />
    </div>
  );
}
