import { AgencyAdmin } from "@/components/AgencyAdmin";
import { TutorAdmin } from "@/components/TutorAdmin";
import { accountStatus } from "@/lib/accountEmail";
import { agencyTenantsEnabled } from "@/lib/agency";
import { requireAdmin } from "@/lib/auth";
import { listAgencies, listStudents, listSupportMessages, listTutors } from "@/lib/store";
import { SUPPORT_KINDS } from "@/lib/support";

const WHEN = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "UTC" });

export const dynamic = "force-dynamic";

export const metadata = { title: "Administration" };

export default async function AdminPage() {
  // F17-T05: the page is its own door, not only the admin layout's. The
  // layout still guards the group; this keeps the page safe if it moves.
  await requireAdmin();
  // Hidden and inert until Alibi opens AGENCY_TENANTS: the page reads exactly
  // as it always has, and no agency file is touched.
  const tenants = agencyTenantsEnabled();
  const [tutors, students, agencies, messages] = await Promise.all([
    listTutors(),
    listStudents(),
    tenants ? listAgencies() : Promise.resolve([]),
    listSupportMessages(),
  ]);
  const tutorById = new Map(tutors.map((t) => [t.id, t]));

  const counts = new Map<string, number>();
  for (const student of students) {
    counts.set(student.tutorId, (counts.get(student.tutorId) ?? 0) + 1);
  }

  const tutorRows = tutors.map((t) => ({
    id: t.id,
    name: t.name,
    email: t.email,
    active: t.active,
    agencyId: t.agencyId,
    agencyRole: t.agencyRole,
  }));
  const agencyOfTutor = new Map(tutorRows.map((t) => [t.id, t.agencyId]));
  const agencyRows = agencies.map((a) => ({
    id: a.id,
    name: a.name,
    createdAt: a.createdAt,
    archivedAt: a.archivedAt,
    tutors: tutorRows.filter((t) => t.agencyId === a.id),
    students: students
      .filter((s) => agencyOfTutor.get(s.tutorId) === a.id)
      .map((s) => ({ id: s.id, name: s.name, tutorId: s.tutorId })),
  }));

  return (
    <div className="stack-lg">
      <header>
        <h1 className="t-display">Tutors</h1>
        <p className="t-body t-muted mt-2">
          You create tutor accounts here. Tutors then add their own students,
          and each student gets their own private link for the child and the
          parent.
        </p>
      </header>

      <TutorAdmin
        tutors={tutors.map((t) => ({
          id: t.id,
          email: t.email,
          name: t.name,
          active: t.active,
          status: accountStatus(t),
          students: counts.get(t.id) ?? 0,
        }))}
      />

      {/* "Write to us" (support.ts): the inbox. Answer at the tutor's confirmed email. */}
      <section className="stack-sm" aria-labelledby="support-title">
        <h2 id="support-title" className="t-title">
          Written to us {messages.length > 0 && <span className="t-muted">({messages.length})</span>}
        </h2>
        {messages.length === 0 ? (
          <p className="empty">No messages from tutors yet.</p>
        ) : (
          <ul className="card rows">
            {messages.slice(0, 50).map((m) => {
              const tutor = tutorById.get(m.tutorId);
              const reply = tutor?.noticeEmail?.confirmedAt ? tutor.noticeEmail.address : undefined;
              return (
                <li key={m.id} className="row block py-3">
                  <p className="t-small t-muted">
                    {SUPPORT_KINDS.find((k) => k.id === m.kind)?.label} · {tutor?.name ?? "unknown tutor"} ·{" "}
                    {reply ? <a href={`mailto:${reply}`} className="underline">{reply}</a> : "no confirmed email"} ·{" "}
                    {WHEN.format(new Date(m.createdAt))} UTC{m.page ? ` · from ${m.page}` : ""}
                  </p>
                  <p className="mt-1 whitespace-pre-wrap">{m.text}</p>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {tenants && (
        <section className="stack-lg">
          <header>
            <h2 className="t-title">Agencies</h2>
            <p className="t-body t-muted mt-2">
              Agencies group tutors into one tenant. An agency admin may move a
              student between that agency&rsquo;s tutors; nobody reaches another
              agency&rsquo;s children. Archiving keeps every record and makes
              the agency inert.
            </p>
          </header>
          <AgencyAdmin agencies={agencyRows} tutors={tutorRows} />
        </section>
      )}
    </div>
  );
}
