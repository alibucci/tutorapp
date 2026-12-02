import Link from "next/link";
import { notFound } from "next/navigation";
import { ResourceLibrary } from "@/components/resources/ResourceLibrary";
import { ChevronLeft } from "@/components/ui";
import { requireSession } from "@/lib/auth";
import { viewsOf } from "@/lib/resourceAccess";
import { libraryOf } from "@/lib/resources";
import { listGroups, listStudents } from "@/lib/store";
import { resourcesOpenTo } from "@/lib/tutorList";

export const dynamic = "force-dynamic";

/**
 * The tutor's own textbooks, worksheets and curricula (F09), for lessons to
 * be built from. Personal: nobody else's are here, and nobody else sees these.
 */
export default async function ResourcesPage() {
  const session = await requireSession();
  if (session.role !== "tutor" || !(await resourcesOpenTo(session.id))) notFound();
  const [resources, groups, students] = await Promise.all([
    libraryOf(session.id).then(viewsOf),
    listGroups(session.id),
    listStudents(session.id),
  ]);

  return (
    <div className="stack-lg max-w-3xl">
      <header className="flex items-center gap-2 -ml-3">
        <Link href="/plans" aria-label="Back to plans" className="grid h-11 w-11 shrink-0 place-items-center rounded-[var(--radius)]">
          <ChevronLeft />
        </Link>
        <span>
          <h1 className="t-title">Resources</h1>
          <p className="t-small t-muted">Your textbooks and worksheets. Attach one to a lesson and it is built from them.</p>
        </span>
      </header>
      <ResourceLibrary
        resources={resources}
        groups={groups.filter((g) => !g.archivedAt).map((g) => ({ id: g.id, name: g.name }))}
        students={students.map((s) => ({ id: s.id, name: s.name }))}
      />
    </div>
  );
}
