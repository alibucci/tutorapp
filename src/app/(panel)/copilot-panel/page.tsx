import { CopilotScreen } from "@/components/copilot/CopilotScreen";
import { requireSession } from "@/lib/auth";

export const dynamic = "force-dynamic";

/**
 * The teaching copilot in the side panel (UI/UX V2, prototype 15): the same
 * screen and the same checks as /copilot, opened beside the page the tutor is
 * on, with that page's student already chosen.
 */
export default async function CopilotPanelPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const session = await requireSession();
  return <CopilotScreen session={session} query={await searchParams} base="/copilot-panel" />;
}
