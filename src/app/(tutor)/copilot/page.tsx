import { CopilotScreen } from "@/components/copilot/CopilotScreen";
import { requireSession } from "@/lib/auth";

export const dynamic = "force-dynamic";

/** The teaching copilot as a page of its own (F07-T02/T03); the screen itself is CopilotScreen. */
export default async function CopilotPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const session = await requireSession();
  return <CopilotScreen session={session} query={await searchParams} base="/copilot" />;
}
