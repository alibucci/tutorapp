import { AppHeader } from "@/components/AppHeader";
import { IssuedLinks } from "@/components/IssuedLinks";
import { requireAdmin } from "@/lib/auth";
import { billingEnabled } from "@/lib/billing";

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
        links={[
          { href: "/admin/learning", label: "Learning" },
          { href: "/admin/usage", label: "Usage" },
          // The pilot's billing (E1-E5): only with PILOT_BILLING on.
          ...(billingEnabled() ? [{ href: "/admin/billing", label: "Billing" }] : []),
        ]}
      />
      <div className="page page-wide flex-1 py-8">
        <IssuedLinks>{children}</IssuedLinks>
      </div>
    </>
  );
}
