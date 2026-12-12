import type { Metadata } from "next";
import Link from "next/link";
import { SetPasswordForm } from "@/components/SetPasswordForm";
import { tutorByPasswordToken } from "@/lib/accountEmail";

export const dynamic = "force-dynamic";

/**
 * The link is the key to an account until it is used: search engines are
 * asked not to keep it, and it is never sent on to another site as a referrer.
 */
export const metadata: Metadata = {
  title: "Choose a password",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

/** Where the administrator's invitation and every reset link open. */
export default async function PasswordPage({
  searchParams,
}: {
  searchParams: Promise<{ token?: string }>;
}) {
  const { token = "" } = await searchParams;
  const tutor = await tutorByPasswordToken(token);

  return (
    <main data-density="comfortable" className="page flex flex-1 items-center justify-center py-14">
      <div className="w-full max-w-sm stack">
        {tutor ? (
          <>
            <header>
              <p className="t-eyebrow">aloudli</p>
              <h1 className="t-display mt-2">
                {tutor.passwordLink?.kind === "invite" ? `Welcome, ${tutor.name.split(" ")[0] || tutor.name}` : "Choose a new password"}
              </h1>
              <p className="t-body t-muted mt-2">
                {tutor.passwordLink?.kind === "invite"
                  ? "Choose the password you will sign in with. Only you will know it."
                  : "Your old password stops working, and you are signed out everywhere else."}
              </p>
            </header>
            <SetPasswordForm token={token} login={tutor.email} />
          </>
        ) : (
          <>
            <h1 className="t-display">This link no longer works</h1>
            <p className="t-body t-muted">
              It has expired, was already used, or a newer one replaced it. Ask
              your administrator for a new link, or if you have a confirmed
              email, ask for one yourself.
            </p>
            <Link href="/forgot" className="btn btn-primary btn-lg btn-block">
              Send me a new link
            </Link>
            <Link href="/login" className="btn btn-quiet btn-block">
              Sign in
            </Link>
          </>
        )}
      </div>
    </main>
  );
}
