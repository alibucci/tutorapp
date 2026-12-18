import Link from "next/link";
import { notFound } from "next/navigation";
import { TutorAccountActions } from "@/components/admin/TutorAccountActions";
import { WorkspaceLinks } from "@/components/admin/WorkspaceLinks";
import { confirmedEmail } from "@/lib/accountEmail";
import { featureAccess, readTutorSection, TUTOR_SECTIONS, tutorProfile } from "@/lib/adminView";
import { requireAdmin } from "@/lib/auth";
import { getAgency, getTutor } from "@/lib/store";
import { SUPPORT_KINDS } from "@/lib/support";

export const dynamic = "force-dynamic";

export const metadata = { title: "Tutor" };

const DAY = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
const SHORT = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });

const PILOT: Record<string, string> = { waiting: "pilot · waiting", trial: "pilot · trial", grace: "pilot · grace", paid: "pilot · paid", paused: "pilot · paused" };

/**
 * One tutor (UI/UX V2, screen 29), in six sections. Learners are pseudonyms
 * unless the operator asks for names (?names=1); counts only, never what a
 * child said, wrote or answered.
 */
export default async function TutorPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  // F17-T05: the page is its own superadmin door, not only the layout's.
  await requireAdmin();
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  const tutor = await getTutor(id);
  if (!tutor) notFound();

  const section = readTutorSection(sp.section);
  const names = sp.names === "1";
  const profile = await tutorProfile(tutor, { names });
  const agency = tutor.agencyId ? await getAgency(tutor.agencyId).catch(() => null) : null;
  const confirmed = confirmedEmail(tutor);
  const href = (s: string, n = names) => `/admin/tutors/${tutor.id}?section=${s}${n ? "&names=1" : ""}`;

  return (
    <div className="stack-lg">
      <header>
        <Link href="/admin?tab=tutors" className="t-small t-muted touch-link">
          ← Tutors
        </Link>
        <h1 className="t-display mt-2">{tutor.name}</h1>
        <p className="t-body t-muted mt-2">
          {tutor.email}
          {confirmed && confirmed !== tutor.email && ` · ${confirmed}`}
          {agency && ` · ${agency.name}`}
          {" · "}
          {!tutor.active ? <span className="tag tag-warn">suspended</span> : profile.setup ? <span className="tag tag-info">{profile.setup}</span> : <span className="tag tag-done">ready</span>}
        </p>
      </header>

      <nav className="v2-tabs" aria-label="Tutor sections">
        {TUTOR_SECTIONS.map((s) => (
          <Link key={s.id} href={href(s.id)} aria-current={section === s.id ? "page" : undefined}>
            {s.label}
          </Link>
        ))}
      </nav>

      {section === "overview" && (
        <div className="v2-admin-layout">
          <div className="stack-lg min-w-0">
            <div className="v2-admin-stats">
              <Stat value={profile.totals.learners} label={`learners (${profile.totals.archived} archived)`} />
              <Stat value={profile.totals.lessons} label="lessons taught" />
              <Stat value={`${profile.totals.homeworkDone} / ${profile.totals.homeworkSent}`} label="homework done / sent" />
              <Stat value={profile.messages.length} label="messages to us" />
            </div>
            <section className="stack-sm" aria-labelledby="attn-title">
              <h2 id="attn-title" className="t-title">
                Needs attention
              </h2>
              {profile.attention.length === 0 ? (
                <p className="empty">Nothing needs you for this tutor.</p>
              ) : (
                <ul className="card rows">
                  {profile.attention.map((a) => (
                    <li key={a} className="row">
                      {a}
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>
          <WorkspaceLinks keys={["crm", "agreement", "onboarding"]} />
        </div>
      )}

      {section === "learners" && (
        <section className="stack-sm" aria-labelledby="learners-title">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 id="learners-title" className="t-title">
              Learners ({profile.totals.learners})
            </h2>
            <Link href={href("learners", !names)} className="btn btn-quiet btn-sm">
              {names ? "Hide names" : "Show names"}
            </Link>
          </div>
          <p className="t-caption t-muted">
            {names ? "Names are on screen. Hide them before sharing this screen." : "Shown without names. Each label stays the same for the same learner."}
          </p>
          {profile.learners.length === 0 ? (
            <p className="empty">No learners yet.</p>
          ) : (
            <div className="v2-admin-scroll">
              <table className="v2-admin-table">
                <thead>
                  <tr>
                    <th scope="col">Learner</th>
                    <th scope="col">Lessons</th>
                    <th scope="col">Last lesson</th>
                    <th scope="col">Homework done / sent</th>
                    <th scope="col">On record</th>
                  </tr>
                </thead>
                <tbody>
                  {profile.learners.map((l) => (
                    <tr key={l.id} className={l.archived ? "t-muted" : undefined}>
                      <th scope="row">
                        {l.label}
                        {l.archived && " · archived"}
                      </th>
                      <td>{l.lessons}</td>
                      <td>{l.lastLessonAt ? SHORT.format(new Date(l.lastLessonAt)) : "—"}</td>
                      <td>
                        {l.homeworkDone} / {l.homeworkSent}
                      </td>
                      <td>
                        {[l.signIn ? "sign-in" : "no sign-in", l.consentOnRecord && "consent", l.pilot && PILOT[l.pilot]].filter(Boolean).join(" · ")}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {section === "activity" && (
        <section className="stack-sm" aria-labelledby="activity-title">
          <h2 id="activity-title" className="t-title">
            The last four weeks
          </h2>
          <div className="v2-admin-scroll">
            <table className="v2-admin-table">
              <thead>
                <tr>
                  <th scope="col">Week from</th>
                  <th scope="col">Lessons taught</th>
                  <th scope="col">Homework sent</th>
                </tr>
              </thead>
              <tbody>
                {profile.weeks.map((w) => (
                  <tr key={w.from}>
                    <th scope="row">{SHORT.format(new Date(w.from))}</th>
                    <td>{w.lessons}</td>
                    <td>{w.homeworkSent}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="t-caption t-muted">Counted from the lesson records: a group lesson counts once, extra practice is not a lesson.</p>
        </section>
      )}

      {section === "access" && (
        <section className="stack-sm" aria-labelledby="access-title">
          <h2 id="access-title" className="t-title">
            Feature access
          </h2>
          <p className="t-small t-muted">Read from the server&rsquo;s lists. Nothing can be switched here: Alibi opens and closes these on the server.</p>
          <ul className="card rows">
            {featureAccess(tutor).map((f) => (
              <li key={f.variable} className="row flex flex-wrap items-baseline justify-between gap-2">
                <span className="min-w-0">
                  <span className="block font-medium">{f.name}</span>
                  <span className="block t-caption t-muted">{f.reason}</span>
                </span>
                <span className={f.on ? "tag tag-done" : "tag"}>{f.on ? "on" : "off"}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {section === "onboarding" && (
        <div className="v2-admin-layout">
          <div className="stack-lg min-w-0">
            <section className="stack-sm" aria-labelledby="setup-title">
              <h2 id="setup-title" className="t-title">
                Setup
              </h2>
              <ul className="card rows">
                <li className="row">Account made {DAY.format(new Date(tutor.createdAt))}</li>
                <li className="row">{profile.setup ? `Still to do: ${profile.setup}` : "Password set and email confirmed."}</li>
                <li className="row">
                  {profile.totals.learners + profile.totals.archived === 0 ? "No learner added yet." : `First learners added; ${profile.totals.lessons} ${profile.totals.lessons === 1 ? "lesson" : "lessons"} taught.`}
                </li>
              </ul>
            </section>
            <section className="stack-sm" aria-labelledby="msg-title">
              <h2 id="msg-title" className="t-title">
                Written to us ({profile.messages.length})
              </h2>
              {profile.messages.length === 0 ? (
                <p className="empty">Nothing from this tutor.</p>
              ) : (
                <ul className="card rows">
                  {profile.messages.map((m) => (
                    <li key={m.id} className="row">
                      {SUPPORT_KINDS.find((k) => k.id === m.kind)?.label} · {SHORT.format(new Date(m.createdAt))}
                      {m.page ? ` · from ${m.page}` : ""}
                    </li>
                  ))}
                </ul>
              )}
              <p className="t-caption t-muted">
                The messages themselves are in the <Link href="/admin#support-title" className="underline">inbox</Link>.
              </p>
            </section>
          </div>
          <WorkspaceLinks keys={["onboarding", "operating-process"]} />
        </div>
      )}

      {section === "account" && (
        <section className="stack-sm" aria-labelledby="acct-title">
          <h2 id="acct-title" className="t-title">
            Account &amp; security
          </h2>
          <TutorAccountActions id={tutor.id} name={tutor.name} login={tutor.email} active={tutor.active} learners={profile.totals.learners} />
        </section>
      )}
    </div>
  );
}

function Stat({ value, label }: { value: number | string; label: string }) {
  return (
    <div className="v2-admin-stat">
      <b>{value}</b>
      <span className="t-small t-muted">{label}</span>
    </div>
  );
}
