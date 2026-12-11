import { redirect } from "next/navigation";
import { LoginForm } from "@/components/LoginForm";
import { getFamilySession, getSession, getSetupSession } from "@/lib/auth";

export const dynamic = "force-dynamic";

export const metadata = { title: "Sign in" };

export default async function LoginPage() {
  if (await getSession()) redirect("/");
  // Signed in with the account not finished yet: back to where it continues.
  if (await getSetupSession()) redirect("/welcome");
  if (await getFamilySession()) redirect("/me");
  return (
    <main
      data-density="comfortable"
      className="page flex flex-1 items-center justify-center py-14"
    >
      <div className="w-full max-w-sm">
        <LoginForm />
      </div>
    </main>
  );
}
