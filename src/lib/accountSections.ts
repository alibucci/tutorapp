/**
 * The Account page's own menu (UI/UX V2, prototype 19). Only the sections
 * that have something real behind them today: no subscription page until
 * there is billing to show, and agency membership only for a member.
 */
export const ACCOUNT_SECTIONS = [
  { id: "teaching", label: "Teaching preferences" },
  { id: "profile", label: "Personal profile" },
  { id: "notices", label: "Notifications" },
  { id: "security", label: "Privacy & security" },
  { id: "agency", label: "Agency membership" },
] as const;
export type AccountSection = (typeof ACCOUNT_SECTIONS)[number]["id"];

/** The sections this tutor has, in menu order. */
export function accountSections(opts: { agency: boolean }): (typeof ACCOUNT_SECTIONS)[number][] {
  return ACCOUNT_SECTIONS.filter((s) => s.id !== "agency" || opts.agency);
}

/** An unknown or unavailable section opens the first one. */
export function readAccountSection(raw: string | undefined, opts: { agency: boolean }): AccountSection {
  return accountSections(opts).find((s) => s.id === raw)?.id ?? "teaching";
}
