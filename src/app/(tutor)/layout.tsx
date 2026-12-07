import { redirect } from "next/navigation";
import { AppHeader } from "@/components/AppHeader";
import { OfflineSync } from "@/components/OfflineSync";
import { requireSession } from "@/lib/auth";
import { plansOpenTo, resourcesOpenTo, copilotOpenTo } from "@/lib/tutorList";

/**
 * The tutor's workspace. Default (compact) density: this is a tool someone is
 * in all day, and seeing more at once beats generous spacing.
 */
export default async function TutorLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const session = await requireSession();
  if (session.role === "admin") redirect("/admin");

  return (
    <>
      <AppHeader
        name={session.name}
        action={{ href: "/lesson/new", label: "New lesson" }}
        accountHref="/account"
        helpHref="/help"
        links={[
          ...((await plansOpenTo(session.id)) ? [{ href: "/plans", label: "Plans" }] : []),
          ...((await resourcesOpenTo(session.id)) ? [{ href: "/resources", label: "Resources" }] : []),
          ...((await copilotOpenTo(session.id)) ? [{ href: "/copilot", label: "Copilot" }] : []),
        ]}
      />
      <div className="page page-wide flex-1 py-8">
        <OfflineSync />
        {children}
      </div>
    </>
  );
}
