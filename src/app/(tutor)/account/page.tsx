import Link from "next/link";
import { AvatarEditor } from "@/components/AvatarEditor";
import { faceOf } from "@/lib/avatarLook";
import { EmailNotices } from "@/components/EmailNotices";
import { PasswordForm } from "@/components/PasswordForm";
import { TelegramConnect } from "@/components/TelegramConnect";
import { TeachingForm } from "@/components/TeachingForm";
import { SignOutButton } from "@/components/account/SignOutButton";
import { SignOutOthers } from "@/components/account/SignOutOthers";
import { confirmedEmail, mailReady } from "@/lib/accountEmail";
import { accountSections, readAccountSection } from "@/lib/accountSections";
import { agencyTenantsEnabled } from "@/lib/agency";
import { requireSession } from "@/lib/auth";
import { canEmail } from "@/lib/email";
import { getAgency, getTutor } from "@/lib/store";
import { canNotify } from "@/lib/telegram";

export const dynamic = "force-dynamic";

export const metadata = { title: "Your account" };

/**
 * Account (UI/UX V2, prototype 19): a short menu beside one section at a
 * time, teaching preferences first. Every section shows what is really
 * saved and really connected; nothing here is a promise of a feature that
 * is not there.
 */
export default async function AccountPage({
  searchParams,
}: {
  searchParams: Promise<{ email?: string; section?: string }>;
}) {
  const { email, section: asked } = await searchParams;
  const session = await requireSession();
  const tutor = await getTutor(session.id);
  const agency = agencyTenantsEnabled() && tutor?.agencyId ? await getAgency(tutor.agencyId) : null;
  const opts = { agency: Boolean(agency) };
  // Back from an email link: open where the email is.
  const section = readAccountSection(asked ?? (email ? "notices" : undefined), opts);
  const sections = accountSections(opts);
  const face = faceOf("tutor", tutor ? { ...tutor, name: session.name } : null);

  return (
    <div className="stack-lg max-w-4xl">
      <header className="v2-group-card" style={{ gridTemplateColumns: "auto minmax(0, 1fr)" }}>
        <AvatarEditor
          endpoint="/api/avatar"
          name={session.name}
          face={face}
          photos={{ needsConsent: false }}
          frameClass="v2-who-avatar v2-avatar-lg"
          label="Change your picture"
        />
        <span className="min-w-0">
          <h1 className="t-title">{session.name}</h1>
          <span className="block t-small t-muted truncate">{tutor ? (confirmedEmail(tutor) ?? tutor.email) : null}</span>
        </span>
      </header>

      <div className="v2-settings">
        <nav className="v2-settings-menu" aria-label="Account">
          {sections.map((s) => (
            <Link
              key={s.id}
              href={s.id === "teaching" ? "/account" : `/account?section=${s.id}`}
              aria-current={section === s.id ? "page" : undefined}
            >
              {s.label}
            </Link>
          ))}
        </nav>

        <div className="stack min-w-0">
          {section === "teaching" && tutor && (
            <section className="card card-pad stack" aria-labelledby="teaching-title">
              <h2 id="teaching-title" className="t-subtitle">
                Teaching preferences
              </h2>
              <TeachingForm
                // Saved values in the key: a save starts the form again from them.
                key={JSON.stringify(tutor.teaching ?? {})}
                scope="tutor"
                endpoint="/api/account/teaching"
                saved={tutor.teaching}
              />
            </section>
          )}

          {section === "profile" && (
            <section className="card card-pad stack" aria-labelledby="profile-title">
              <h2 id="profile-title" className="t-subtitle">
                Personal profile
              </h2>
              <div className="flex items-center gap-4">
                <AvatarEditor
                  endpoint="/api/avatar"
                  name={session.name}
                  face={face}
                  photos={{ needsConsent: false }}
                  frameClass="v2-who-avatar v2-avatar-lg"
                  label="Change your picture"
                />
                <p className="t-small t-muted">
                  Your picture: an illustrated face, your own photo, or your initials. It shows in your workspace; families do not see it.
                </p>
              </div>
              <dl className="v2-facts">
                <dt>Name</dt>
                <dd>{session.name}</dd>
                <dt>Sign-in email</dt>
                <dd>
                  {tutor ? (confirmedEmail(tutor) ?? tutor.email) : "—"}{" "}
                  <Link href="/account?section=notices" className="t-small underline">
                    Change
                  </Link>
                </dd>
              </dl>
              <p className="t-small t-muted">
                To change your name,{" "}
                <Link href="/help?write=problem" className="underline">
                  write to us
                </Link>
                .
              </p>
            </section>
          )}

          {section === "notices" && (
            <>
              {mailReady() && tutor && (
                <EmailNotices
                  // Fresh state after a confirmation or a change elsewhere.
                  key={`${confirmedEmail(tutor)}-${tutor.emailChange?.address}-${tutor.emailNotices}`}
                  address={confirmedEmail(tutor)}
                  changing={tutor.emailChange?.address ?? null}
                  notices={tutor.emailNotices !== false}
                  canSend={canEmail()}
                  just={email === "confirmed" || email === "expired" || email === "taken" ? email : undefined}
                />
              )}
              {canNotify() && <TelegramConnect connectedTo={tutor?.telegram?.name} />}
              {!(mailReady() && tutor) && !canNotify() && (
                <p className="note note-quiet">No notices can be sent from this server yet.</p>
              )}
            </>
          )}

          {section === "security" && (
            <>
              <PasswordForm />
              <section className="card card-pad stack-sm" aria-labelledby="session-title">
                <h2 id="session-title" className="t-subtitle">
                  This browser
                </h2>
                <p className="t-small t-muted">Signing out here leaves you signed in on your other devices.</p>
                <SignOutButton />
              </section>
              <section className="card card-pad stack-sm" aria-labelledby="devices-title">
                <h2 id="devices-title" className="t-subtitle">
                  Other devices
                </h2>
                <SignOutOthers />
              </section>
            </>
          )}

          {section === "agency" && agency && tutor && (
            <section className="card card-pad stack" aria-labelledby="agency-title">
              <h2 id="agency-title" className="t-subtitle">
                Agency membership
              </h2>
              <dl className="v2-facts">
                <dt>Agency</dt>
                <dd>{agency.name}</dd>
                <dt>Your role</dt>
                <dd>{tutor.agencyRole === "admin" ? "Admin: sees the agency's counts" : "Member"}</dd>
              </dl>
              <p className="t-small t-muted">
                To leave the agency or change your role, ask its admin.
              </p>
              {tutor.agencyRole === "admin" && (
                <Link href="/agency" className="btn btn-quiet self-start">
                  Open the agency
                </Link>
              )}
            </section>
          )}
        </div>
      </div>
    </div>
  );
}
