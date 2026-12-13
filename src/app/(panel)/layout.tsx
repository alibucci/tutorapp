import { redirect } from "next/navigation";
import { PanelLinks } from "@/components/copilot/PanelLinks";
import { requireSession } from "@/lib/auth";

/**
 * Pages shown inside a side panel of the tutor's workspace (UI/UX V2): no
 * sidebar of their own - the page around them already has one. The same
 * signed-in tutor, the same checks as the workspace.
 */
export default async function PanelLayout({ children }: { children: React.ReactNode }) {
  const session = await requireSession();
  if (session.role === "admin") redirect("/admin");
  return (
    <main className="ui-v2 v2-panel-page">
      <PanelLinks />
      {children}
    </main>
  );
}
