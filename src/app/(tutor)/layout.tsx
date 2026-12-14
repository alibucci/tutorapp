import { redirect } from "next/navigation";
import { OfflineSync } from "@/components/OfflineSync";
import { TutorShell } from "@/components/TutorShell";
import { agencyTenantsEnabled } from "@/lib/agency";
import { requireSession } from "@/lib/auth";
import { faceOf } from "@/lib/avatarLook";
import { getTutor, listStudents } from "@/lib/store";
import { plansOpenTo, resourcesOpenTo, copilotOpenTo } from "@/lib/tutorList";

/**
 * The tutor's workspace, in the V2 design: a sidebar of the places this tutor
 * may open, and the page. Default (compact) density: this is a tool someone is
 * in all day, and seeing more at once beats generous spacing.
 */
export default async function TutorLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const session = await requireSession();
  if (session.role === "admin") redirect("/admin");

  // The agency overview is only for an agency admin, and only while the
  // feature is open. Everyone else's nav looks exactly as it did.
  const tenants = agencyTenantsEnabled();
  const me = await getTutor(session.id);
  const agencyAdmin = Boolean(tenants && me?.agencyRole === "admin" && me?.agencyId);

  const [plans, resources, copilot, students] = await Promise.all([
    plansOpenTo(session.id),
    resourcesOpenTo(session.id),
    copilotOpenTo(session.id),
    listStudents(session.id),
  ]);

  return (
    <TutorShell
      name={session.name}
      face={faceOf("tutor", me ? { ...me, name: session.name } : null)}
      open={{ plans, resources, copilot, agency: agencyAdmin }}
      students={students.map((s) => ({ id: s.id, name: s.name }))}
    >
      <OfflineSync />
      {children}
    </TutorShell>
  );
}
