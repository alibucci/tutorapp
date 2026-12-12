/**
 * "Write to us" (UI/UX V2, Help): a tutor's message to the aloudli team,
 * either something that is not working or a suggestion. Alibi's decision of
 * 11 Dec 2026: an in-product form, no support email address or chat ID shown.
 *
 * Only what the tutor typed, the kind, and which page they wrote from are
 * kept. No student record, transcript or private note is ever attached; the
 * page address has its record ids taken out, so it says which screen, not
 * which child. The team answers at the tutor's sign-in email.
 *
 * Pure, so `scripts/support.test.mjs` can hold it to its word.
 */

export const SUPPORT_KINDS = [
  { id: "problem", label: "Something isn't working" },
  { id: "idea", label: "A suggestion" },
] as const;

export type SupportKind = (typeof SUPPORT_KINDS)[number]["id"];

export type SupportMessage = {
  id: string;
  tutorId: string;
  kind: SupportKind;
  text: string;
  /** The screen it was sent from, ids taken out: "/student/:id". */
  page?: string;
  createdAt: string;
};

export const SUPPORT_MIN = 5;
export const SUPPORT_MAX = 2000;
/** Messages a tutor can send in an hour: enough for anyone, not for a loop. */
export const SUPPORT_PER_HOUR = 5;

export const isSupportKind = (v: unknown): v is SupportKind => SUPPORT_KINDS.some((k) => k.id === v);

/** A page address with every record id replaced, and nothing after the path. */
export function screenOf(page: unknown): string | undefined {
  if (typeof page !== "string" || !page.startsWith("/") || page.startsWith("//")) return undefined;
  const path = page.split(/[?#]/)[0].slice(0, 200);
  return path
    .split("/")
    .map((part) => (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(part) || /^(?=.*\d)(?=.*[A-Za-z])[A-Za-z0-9_-]{16,}$/.test(part) ? ":id" : part))
    .join("/");
}

/** The form's body, checked: what to save, or what is wrong with it. */
export function readSupportMessage(
  body: unknown,
): { kind: SupportKind; text: string; page?: string } | { error: string } {
  const b = (body ?? {}) as { kind?: unknown; text?: unknown; page?: unknown };
  if (!isSupportKind(b.kind)) return { error: "Choose what it is about." };
  const text = typeof b.text === "string" ? b.text.trim() : "";
  if (text.length < SUPPORT_MIN) return { error: "Write a few words first." };
  if (text.length > SUPPORT_MAX) return { error: `Keep it under ${SUPPORT_MAX} characters.` };
  const page = screenOf(b.page);
  return { kind: b.kind, text, ...(page && { page }) };
}

/** Whether this tutor may send another now, given what they sent before. */
export function mayWrite(previous: Pick<SupportMessage, "createdAt">[], now: Date): boolean {
  const hourAgo = now.getTime() - 3_600_000;
  return previous.filter((m) => Date.parse(m.createdAt) > hourAgo).length < SUPPORT_PER_HOUR;
}
