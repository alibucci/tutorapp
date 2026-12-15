import { AppHeader } from "@/components/AppHeader";
import { IssuedLinks } from "@/components/IssuedLinks";
import { requireAdmin } from "@/lib/auth";
import { adminDestinations } from "@/lib/adminView";

/** Superadmin only. Nobody signs themselves up anywhere in this app. */
export default async function AdminLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const session = await requireAdmin();
  return (
    <>
      {/* Straight to the admin home: going by "/" passes through the tutor layout,
          and leaving this layout would lose a sign-in link still on screen. */}
      <AppHeader
        name={session.name}
        context="Administration"
        homeHref="/admin"
        // The five Admin destinations (UI/UX V2, screen 26); the first is home.
        links={adminDestinations().slice(1)}
      />
      <div className="page page-wide flex-1 py-8">
        <IssuedLinks>{children}</IssuedLinks>
      </div>
    </>
  );
}
