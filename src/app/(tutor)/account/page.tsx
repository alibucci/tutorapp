import { EmailNotices } from "@/components/EmailNotices";
import { PasswordForm } from "@/components/PasswordForm";
import { TelegramConnect } from "@/components/TelegramConnect";
import { TeachingForm } from "@/components/TeachingForm";
import { requireSession } from "@/lib/auth";
import { confirmedEmail, mailReady } from "@/lib/accountEmail";
import { canEmail } from "@/lib/email";
import { getTutor } from "@/lib/store";
import { canNotify } from "@/lib/telegram";

export const dynamic = "force-dynamic";

export const metadata = { title: "Your account" };

export default async function AccountPage({
  searchParams,
}: {
  searchParams: Promise<{ email?: string }>;
}) {
  const { email } = await searchParams;
  const session = await requireSession();
  const tutor = await getTutor(session.id);

  return (
    <div className="stack-lg" style={{ maxWidth: "26rem" }}>
      <header>
        <p className="t-eyebrow">Your account</p>
        <h1 className="t-display mt-2">{session.name}</h1>
      </header>
      <PasswordForm />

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

      {tutor && (
        <section className="card card-pad space-y-3">
          <h2 className="font-semibold">How you teach</h2>
          <TeachingForm
            // Saved values in the key: a save starts the form again from them.
            key={JSON.stringify(tutor.teaching ?? {})}
            scope="tutor"
            endpoint="/api/account/teaching"
            saved={tutor.teaching}
          />
        </section>
      )}
    </div>
  );
}
