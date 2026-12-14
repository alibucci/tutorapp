/**
 * Connected Workspace (UI/UX V2 cross-cutting Admin requirement): links from
 * the Admin screens to the Notion records operators work from. The links are
 * a server setting (ADMIN_NOTION_LINKS, JSON of key -> URL), never in this
 * public repository. A key with no link says "not linked"; nothing is
 * created, synced or read from Notion, and nothing at run time depends on it.
 */

export const WORKSPACE_RECORDS = {
  crm: "Partner CRM",
  agreement: "Partnership agreement",
  "operating-process": "Partnership operating process",
  onboarding: "Tutor onboarding checklist (O3)",
  "pilot-tracker": "Pilot onboarding and feedback tracker (O6)",
  payments: "Payment and subscription tracker (O4)",
  commission: "Commission reporting (O5)",
  "learning-eval": "Learning evaluation (F02/F12)",
  "cost-model": "Cost and usage model (V3)",
  decisions: "Decision log",
  tasks: "Tasks tracker",
} as const;
export type WorkspaceKey = keyof typeof WORKSPACE_RECORDS;

const ALLOWED = /^https:\/\/(app\.notion\.com|www\.notion\.so|notion\.so|docs\.google\.com|drive\.google\.com)\//;

/** The configured link for each key, or null. Bad JSON or a foreign host counts as not linked. */
export function workspaceLinks(raw = process.env.ADMIN_NOTION_LINKS): Partial<Record<WorkspaceKey, string>> {
  if (!raw?.trim()) return {};
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    console.error("[workspace] ADMIN_NOTION_LINKS is not JSON");
    return {};
  }
  if (!parsed || typeof parsed !== "object") return {};
  const out: Partial<Record<WorkspaceKey, string>> = {};
  for (const [key, url] of Object.entries(parsed as Record<string, unknown>)) {
    if (key in WORKSPACE_RECORDS && typeof url === "string" && ALLOWED.test(url)) out[key as WorkspaceKey] = url;
  }
  return out;
}
