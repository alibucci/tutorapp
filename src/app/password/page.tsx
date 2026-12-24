import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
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
  const t = await getTranslations("PasswordPage");

  return (
    <main data-density="comfortable" className="page flex flex-1 items-center justify-center py-14">
      <div className="w-full max-w-sm stack">
        {tutor ? (
          <>
            <header>
              <p className="t-eyebrow">aloudli</p>
              <h1 className="t-display mt-2">
                {tutor.passwordLink?.kind === "invite"
                  ? t("inviteTitle", { firstName: tutor.name.split(" ")[0] || tutor.name })
                  : t("resetTitle")}
              </h1>
              <p className="t-body t-muted mt-2">
                {tutor.passwordLink?.kind === "invite" ? t("inviteBody") : t("resetBody")}
              </p>
            </header>
            <SetPasswordForm token={token} login={tutor.email} />
          </>
        ) : (
          <>
            <h1 className="t-display">{t("expiredTitle")}</h1>
            <p className="t-body t-muted">{t("expiredBody")}</p>
            <Link href="/forgot" className="btn btn-primary btn-lg btn-block">
              {t("sendNewLink")}
            </Link>
            <Link href="/login" className="btn btn-quiet btn-block">
              {t("signIn")}
            </Link>
          </>
        )}
      </div>
    </main>
  );
}
