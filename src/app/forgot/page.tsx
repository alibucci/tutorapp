import { redirect } from "next/navigation";
import { ForgotForm } from "@/components/ForgotForm";
import { mailReady } from "@/lib/accountEmail";
import { getSession } from "@/lib/auth";

export const dynamic = "force-dynamic";

export const metadata = { title: "Forgot your password", robots: { index: false, follow: false } };

/** Tutors only: families get a new password from their tutor. */
export default async function ForgotPage() {
  if (await getSession()) redirect("/");
  return (
    <main data-density="comfortable" className="page flex flex-1 items-center justify-center py-14">
      <div className="w-full max-w-sm stack">
        <header>
          <p className="t-eyebrow">aloudli</p>
          <h1 className="t-display mt-2">Forgot your password?</h1>
        </header>
        {mailReady() ? (
          <ForgotForm />
        ) : (
          <p className="t-body t-muted">Ask your administrator: they can send you a link to choose a new one.</p>
        )}
        <p className="t-small t-muted">
          Children and parents: ask your tutor, who can make you a new password.
        </p>
      </div>
    </main>
  );
}
