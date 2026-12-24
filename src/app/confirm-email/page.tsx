import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import Link from "next/link";
import { ConfirmEmailButton } from "@/components/ConfirmEmailButton";
import { emailByConfirmToken } from "@/lib/accountEmail";

export const dynamic = "force-dynamic";

/** The link confirms an address until it is used: kept out of search and referrers. */
export const metadata: Metadata = {
  title: "Confirm your email",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

/**
 * Where the confirmation email's link opens. Opening it changes nothing: mail
 * services open links to check them, so only the button confirms.
 */
export default async function ConfirmEmailPage({
  searchParams,
}: {
  searchParams: Promise<{ token?: string }>;
}) {
  const { token = "" } = await searchParams;
  const found = await emailByConfirmToken(token);
  const t = await getTranslations("ConfirmEmailPage");

  return (
    <main data-density="comfortable" className="page flex flex-1 items-center justify-center py-14">
      <div className="w-full max-w-sm stack">
        {found ? (
          <>
            <header>
              <p className="t-eyebrow">aloudli</p>
              <h1 className="t-display mt-2">{t("title")}</h1>
              <p className="t-body t-muted mt-2">{found.kind === "first" ? t("firstBody") : t("changeBody")}</p>
              <p className="t-subtitle mt-2 break-all">{found.address}</p>
            </header>
            <ConfirmEmailButton token={token} />
            <p className="t-small t-muted">{t("notYou")}</p>
          </>
        ) : (
          <>
            <h1 className="t-display">{t("expiredTitle")}</h1>
            <p className="t-body t-muted">{t("expiredBody")}</p>
            <Link href="/login" className="btn btn-primary btn-lg btn-block">
              {t("signIn")}
            </Link>
          </>
        )}
      </div>
    </main>
  );
}
