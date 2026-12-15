import { AdminShell } from "@/components/admin/AdminShell";
import { IssuedLinks } from "@/components/IssuedLinks";
import { adminDestinations } from "@/lib/adminView";
import { requireAdmin } from "@/lib/auth";

/** Superadmin only. Nobody signs themselves up anywhere in this app. */
export default async function AdminLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const session = await requireAdmin();
  return (
    <AdminShell name={session.name} destinations={adminDestinations()}>
      <IssuedLinks>{children}</IssuedLinks>
    </AdminShell>
  );
}
