import Link from "next/link";
import { redirect } from "next/navigation";
import { WelcomeSetup } from "@/components/WelcomeSetup";
import { confirmedEmail, mailReady, setupNeeded } from "@/lib/accountEmail";
import { getSession, getSetupSession } from "@/lib/auth";

export const dynamic = "force-dynamic";

export const metadata = { title: "Set up your account", robots: { index: false, follow: false } };

const NOTES = {
  confirmed: { ok: true, text: "Email confirmed." },
  expired: { ok: false, text: "That link has expired or was replaced by a newer one. Send a new one below." },
  taken: { ok: false, text: "That address is already used by another account. Use a different one." },
} as const;

/**
 * The one page a tutor sees until their account is theirs: their own
 * password (accounts from before invitation links only), then an email they
 * confirm. Every other page and API refuses them until both are done
 * (getSession in auth.ts), so this cannot be skipped by typing another URL.
 */
export default async function WelcomePage({
  searchParams,
}: {
  searchParams: Promise<{ email?: string }>;
}) {
  const { email } = await searchParams;
  const note = email === "confirmed" || email === "expired" || email === "taken" ? NOTES[email] : undefined;

  const session = await getSession();
  if (session) redirect(session.role === "admin" ? "/admin" : "/");

  const found = await getSetupSession();
  if (!found) {
    // The confirmation link, opened on a phone that is not signed in.
    if (!note) redirect("/login");
    return (
      <Frame>
        <h1 className="t-display">{note.ok ? "Email confirmed" : "Link not valid"}</h1>
        <p className="t-body t-muted">
          {note.ok
            ? "That is all. Sign in with your email or login and the password you chose."
            : "Sign in, and you can send a new link from there."}
        </p>
        <Link href="/login" className="btn btn-primary btn-lg btn-block">
          Sign in
        </Link>
      </Frame>
    );
  }

  const { tutor } = found;
  // Finished in another tab a moment ago.
  if (!setupNeeded(tutor)) redirect("/");

  return (
    <Frame>
      <WelcomeSetup
        // Fresh state whenever the record moves on a step.
        key={`${tutor.mustChangePassword}-${tutor.noticeEmail?.address ?? ""}-${Boolean(confirmedEmail(tutor))}`}
        name={tutor.name}
        login={tutor.email}
        needsPassword={tutor.mustChangePassword}
        needsEmail={mailReady() && !confirmedEmail(tutor)}
        pending={tutor.noticeEmail && !tutor.noticeEmail.confirmedAt ? tutor.noticeEmail.address : null}
        note={note && !note.ok ? note.text : undefined}
      />
    </Frame>
  );
}

function Frame({ children }: { children: React.ReactNode }) {
  return (
    <main data-density="comfortable" className="page flex flex-1 items-center justify-center py-14">
      <div className="w-full max-w-sm stack">{children}</div>
    </main>
  );
}
