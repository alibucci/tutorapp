import Link from "next/link";
import { AgencyAdmin } from "@/components/AgencyAdmin";
import { TutorAdmin } from "@/components/TutorAdmin";
import { WorkspaceLinks } from "@/components/admin/WorkspaceLinks";
import { adminOverview, directory, readDirectoryQuery } from "@/lib/adminView";
import { agencyTenantsEnabled } from "@/lib/agency";
import { requireAdmin } from "@/lib/auth";
import {
  listAgencies,
  listStudents,
  listSupportMessages,
  listTutors,
} from "@/lib/store";
import { SUPPORT_KINDS } from "@/lib/support";

const WHEN = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "UTC",
});
const DAY = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  timeZone: "UTC",
});

export const dynamic = "force-dynamic";

export const metadata = { title: "Administration" };

type Search = Record<string, string | undefined>;

const svg = (path: React.ReactNode) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    {path}
  </svg>
);
const PLUS_ICON = svg(<path d="M12 5v14M5 12h14" />);
const CHEVRON_ICON = svg(<path d="m9 6 6 6-6 6" />);
const WARN_ICON = svg(<><path d="M12 3.5 21.5 20h-19z" /><path d="M12 9.5v4.5M12 17v.1" /></>);
const MESSAGE_ICON = svg(<path d="M4 4.5h16v11H9l-4 3.5v-3.5H4z" />);
const STAT_ICONS = {
  tutors: svg(<><circle cx="9" cy="8" r="3.5" /><path d="M2.5 20c.8-3.5 3.4-5.5 6.5-5.5s5.7 2 6.5 5.5" /><path d="M16 4.6a3.5 3.5 0 0 1 0 6.8M18 14.8c1.9.7 3.1 2.6 3.5 5.2" /></>),
  clock: svg(<><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3.5 2" /></>),
  suspended: svg(<><circle cx="12" cy="12" r="9" /><path d="m5 5 14 14" /></>),
  learners: svg(<path d="M12 3 2 8l10 5 8-4v6M6 10.5V16c0 1.5 2.7 3 6 3s6-1.5 6-3v-5.5" />),
  lessons: svg(<><rect x="3.5" y="4.5" width="17" height="16" rx="2" /><path d="M3.5 9h17M8 3v3M16 3v3" /></>),
  agencies: svg(<><path d="M4 21V6.5L12 3l8 3.5V21" /><path d="M9 21v-6h6v6M9 10h.01M15 10h.01M9 14h.01M15 14h.01" /></>),
} as const;

/**
 * Tutors and agencies (UI/UX V2, screen 26): an overview of what is really on
 * the records, the tutor directory with search, filters, sorting and pages,
 * and agencies while AGENCY_TENANTS is open.
 */
export default async function AdminPage({
  searchParams,
}: {
  searchParams: Promise<Search>;
}) {
  // F17-T05: the page is its own door, not only the admin layout's. The
  // layout still guards the group; this keeps the page safe if it moves.
  await requireAdmin();
  const sp = await searchParams;
  // Hidden and inert until Alibi opens AGENCY_TENANTS: no agency file is touched.
  const tenants = agencyTenantsEnabled();
  const tab =
    sp.tab === "tutors" || sp.tab === "agencies"
      ? sp.tab === "agencies" && !tenants
        ? "overview"
        : sp.tab
      : "overview";
  const { overview, rows } = await adminOverview();

  const tabs = [
    { id: "overview", label: "Overview" },
    { id: "tutors", label: `Tutors (${rows.length})` },
    ...(tenants ? [{ id: "agencies", label: "Agencies" }] : []),
  ];

  return (
    <div className="stack-lg">
      <header className="v2-admin-head">
        <div>
          <h1 className="t-display">Tutors and agencies</h1>
          <p className="t-body t-muted mt-2">
            Nobody signs up on their own. Every account starts here.
          </p>
        </div>
        <Link href="/admin?tab=tutors" className="btn btn-primary">
          {PLUS_ICON}
          Invite tutor
        </Link>
      </header>
      <nav className="v2-tabs" aria-label="Tutors and agencies">
        {tabs.map((t) => (
          <Link
            key={t.id}
            href={t.id === "overview" ? "/admin" : `/admin?tab=${t.id}`}
            aria-current={tab === t.id ? "page" : undefined}
          >
            {t.label}
          </Link>
        ))}
      </nav>
      {tab === "overview" && <Overview overview={overview} />}
      {tab === "tutors" && <Tutors rows={rows} sp={sp} />}
      {tab === "agencies" && <Agencies />}
    </div>
  );
}

function Stat({
  value,
  label,
  href,
  icon,
}: {
  value: number | string;
  label: string;
  href?: string;
  icon: React.ReactNode;
}) {
  const body = (
    <>
      <span className="v2-admin-stat-icon">{icon}</span>
      <b>{value}</b>
      <span className="t-small t-muted">{label}</span>
    </>
  );
  return href ? (
    <Link href={href} className="v2-admin-stat">
      {body}
    </Link>
  ) : (
    <div className="v2-admin-stat">{body}</div>
  );
}

async function Overview({
  overview: o,
}: {
  overview: Awaited<ReturnType<typeof adminOverview>>["overview"];
}) {
  const messages = await listSupportMessages();
  const tutors = await listTutors();
  const tutorById = new Map(tutors.map((t) => [t.id, t]));
  return (
    <div className="v2-admin-layout">
      <div className="stack-lg min-w-0">
        <section aria-labelledby="counts-title" className="stack-sm">
          <h2 id="counts-title" className="t-title">
            On the records now
          </h2>
          <div className="v2-admin-stats">
            <Stat
              icon={STAT_ICONS.tutors}
              value={o.tutors.active}
              label="tutors ready"
              href="/admin?tab=tutors&status=active"
            />
            <Stat
              icon={STAT_ICONS.clock}
              value={o.tutors.setup}
              label="setting up"
              href="/admin?tab=tutors&status=setup"
            />
            <Stat
              icon={STAT_ICONS.suspended}
              value={o.tutors.suspended}
              label="suspended"
              href="/admin?tab=tutors&status=suspended"
            />
            <Stat
              icon={STAT_ICONS.learners}
              value={o.learners.active}
              label={`learners (${o.learners.archived} archived)`}
            />
            <Stat
              icon={STAT_ICONS.lessons}
              value={o.lessons.last7}
              label={`lessons in 7 days (${o.lessons.last30} in 30)`}
            />
            {o.agencies && (
              <Stat
                icon={STAT_ICONS.agencies}
                value={o.agencies.open}
                label={`agencies (${o.agencies.archived} archived)`}
                href="/admin?tab=agencies"
              />
            )}
            {o.pilot && (
              <Stat
                icon={STAT_ICONS.lessons}
                value={o.pilot.enrolled}
                label={`pilot learners · ${o.pilot.trial} trial · ${o.pilot.paid} paid · ${o.pilot.grace + o.pilot.paused} unpaid`}
                href="/admin/billing"
              />
            )}
          </div>
          <p className="t-caption t-muted">
            Counted from the records when the page opened. Lessons are taught
            lessons, not extra practice; a group lesson counts once.
          </p>
        </section>

        <section aria-labelledby="attention-title" className="stack-sm">
          <h2 id="attention-title" className="t-title v2-admin-section-title">
            <span className="v2-admin-section-icon v2-admin-section-icon-warn">{WARN_ICON}</span>
            Needs attention
          </h2>
          {o.attention.length === 0 ? (
            <p className="empty">Nothing needs you right now.</p>
          ) : (
            <ul className="card rows">
              {o.attention.map((a) => (
                <li key={a.href + a.text}>
                  <Link href={a.href} className="row row-link">
                    {a.text}
                    {CHEVRON_ICON}
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>

        {/* "Write to us" (support.ts): the inbox. Answer at the tutor's confirmed email. */}
        <section className="stack-sm" aria-labelledby="support-title">
          <h2 id="support-title" className="t-title v2-admin-section-title">
            <span className="v2-admin-section-icon">{MESSAGE_ICON}</span>
            Messages from tutors{" "}
            {messages.length > 0 && (
              <span className="t-muted">({messages.length})</span>
            )}
          </h2>
          {messages.length === 0 ? (
            <p className="empty">No messages from tutors yet.</p>
          ) : (
            <ul className="card rows">
              {messages.slice(0, 50).map((m) => {
                const tutor = tutorById.get(m.tutorId);
                const reply = tutor?.noticeEmail?.confirmedAt
                  ? tutor.noticeEmail.address
                  : undefined;
                return (
                  <li key={m.id} className="row block py-3">
                    <p className="t-small t-muted">
                      {SUPPORT_KINDS.find((k) => k.id === m.kind)?.label} ·{" "}
                      {tutor ? (
                        <Link
                          href={`/admin/tutors/${tutor.id}?section=onboarding`}
                          className="underline"
                        >
                          {tutor.name}
                        </Link>
                      ) : (
                        "unknown tutor"
                      )}{" "}
                      ·{" "}
                      {reply ? (
                        <a href={`mailto:${reply}`} className="underline">
                          {reply}
                        </a>
                      ) : (
                        "no confirmed email"
                      )}{" "}
                      · {WHEN.format(new Date(m.createdAt))} UTC
                      {m.page ? ` · from ${m.page}` : ""}
                    </p>
                    <p className="mt-1 whitespace-pre-wrap">{m.text}</p>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>
      <WorkspaceLinks
        keys={["crm", "onboarding", "pilot-tracker", "tasks", "decisions"]}
      />
    </div>
  );
}

function Tutors({
  rows,
  sp,
}: {
  rows: Awaited<ReturnType<typeof adminOverview>>["rows"];
  sp: Search;
}) {
  const query = readDirectoryQuery(sp);
  const found = directory(rows, query);
  const pageHref = (page: number) => {
    const p = new URLSearchParams({
      tab: "tutors",
      ...(query.q && { q: query.q }),
      status: query.status,
      sort: query.sort,
      page: String(page),
    });
    return `/admin?${p}`;
  };
  return (
    <div className="stack-lg">
      <TutorAdmin
        empty={
          rows.length === 0 ? "No tutors yet." : "No tutor matches this search."
        }
        filters={
          <div className="stack-sm">
            <form
              method="get"
              action="/admin"
              className="v2-admin-filters"
              role="search"
              aria-label="Find a tutor"
            >
              <input type="hidden" name="tab" value="tutors" />
              <label>
                <span className="label">Search</span>
                <input
                  name="q"
                  defaultValue={query.q}
                  className="field"
                  placeholder="Name, login or agency"
                />
              </label>
              <label>
                <span className="label">Status</span>
                <select
                  name="status"
                  defaultValue={query.status}
                  className="field"
                >
                  <option value="all">All</option>
                  <option value="active">Ready</option>
                  <option value="setup">Setting up</option>
                  <option value="suspended">Suspended</option>
                </select>
              </label>
              <label>
                <span className="label">Sort by</span>
                <select name="sort" defaultValue={query.sort} className="field">
                  <option value="name">Name</option>
                  <option value="students">Most learners</option>
                  <option value="recent">Latest lesson</option>
                </select>
              </label>
              <button className="btn btn-quiet">Show</button>
            </form>
            <p className="t-small t-muted" role="status">
              {found.total} {found.total === 1 ? "tutor" : "tutors"}
              {found.pages > 1 && ` · page ${found.page} of ${found.pages}`}
            </p>
          </div>
        }
        tutors={found.rows.map((r) => ({
          id: r.id,
          email: r.email,
          name: r.name,
          active: r.active,
          status: r.setup,
          students: r.students,
          detail: [
            r.agency,
            `${r.lessons30} ${r.lessons30 === 1 ? "lesson" : "lessons"} in 30 days`,
            r.lastLessonAt
              ? `last ${DAY.format(new Date(r.lastLessonAt))}`
              : "no lesson yet",
          ]
            .filter(Boolean)
            .join(" · "),
        }))}
      />
      {found.pages > 1 && (
        <nav className="flex flex-wrap gap-2" aria-label="Pages">
          {Array.from({ length: found.pages }, (_, i) => i + 1).map((n) => (
            <Link
              key={n}
              href={pageHref(n)}
              className="btn btn-quiet btn-sm"
              aria-current={n === found.page ? "page" : undefined}
            >
              {n}
            </Link>
          ))}
        </nav>
      )}
    </div>
  );
}

async function Agencies() {
  const [tutors, students, agencies] = await Promise.all([
    listTutors(),
    listStudents(),
    listAgencies(),
  ]);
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
    <section className="stack-lg">
      <p className="t-body t-muted">
        Agencies group tutors into one tenant. An agency admin may move a
        student between that agency&rsquo;s tutors; nobody reaches another
        agency&rsquo;s children. Archiving keeps every record and makes the
        agency inert.
      </p>
      <AgencyAdmin agencies={agencyRows} tutors={tutorRows} />
    </section>
  );
}
