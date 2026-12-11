import { createHash, randomBytes } from "crypto";
import { canEmail, deliverable, escapeHtml, sendEmail, siteUrl } from "./email";
import { listTutors } from "./store";
import type { Tutor } from "./types";

/**
 * A tutor's own email and the links that set a password.
 *
 * The administrator makes the account and sends a link; the tutor opens it,
 * picks a password, and adds an email they then confirm. From then on that
 * address resets a forgotten password and signs them in alongside the login.
 * Nobody passes a password to anybody.
 */

/** How long the administrator's link works: long enough to reach someone over a weekend. */
export const INVITE_HOURS = 72;
/** How long a self-service reset works: the person asking is at the screen now. */
export const RESET_MINUTES = 60;

/**
 * Whether this server can get a link to a mailbox. In development it always
 * can: the message goes to the server's console instead (see `deliver`).
 * In production without a mail key, asking for an email would lock every
 * tutor out, so it is not asked.
 */
export function mailReady(): boolean {
  return canEmail() || process.env.NODE_ENV !== "production";
}

type Message = { to: string; subject: string; text: string; html: string };

/**
 * Send it, or in development, print it. Test accounts live on addresses that
 * can never get mail (*.test), and a developer without a mail key still has
 * to get through the email step: the link in the console does that.
 */
export async function deliver(message: Message): Promise<boolean> {
  if (canEmail() && deliverable(message.to)) return sendEmail(message);
  if (process.env.NODE_ENV === "production") return false;
  console.log(`[email:dev] to ${message.to}: ${message.subject}\n${message.text}\n`);
  return true;
}

export const wrapHtml = (body: string) =>
  `<div style="font-family:-apple-system,Segoe UI,Roboto,sans-serif;font-size:16px;line-height:1.5;color:#1c1917;max-width:32rem">${body}</div>`;

/** A short email with one link in it, in text and HTML. */
export function linkMessage(input: {
  to: string;
  subject: string;
  lead: string;
  link: string;
  button: string;
  footer: string;
}): Message {
  return {
    to: input.to,
    subject: input.subject,
    text: `${input.lead}\n\n${input.link}\n\n${input.footer}`,
    html: wrapHtml(
      `<p style="margin:0 0 16px">${escapeHtml(input.lead)}</p><p style="margin:0 0 16px"><a href="${escapeHtml(input.link)}" style="color:#1f6f5c;font-weight:600">${escapeHtml(input.button)}</a></p><p style="margin:0;font-size:13px;color:#78716c">${escapeHtml(input.footer)}</p>`,
    ),
  };
}

/** The tutor's own address, once they have opened the link sent to it. */
export function confirmedEmail(tutor: Pick<Tutor, "noticeEmail">): string | null {
  return tutor.noticeEmail?.confirmedAt ? tutor.noticeEmail.address : null;
}

/**
 * What is still missing before the tutor may use the app: their own password,
 * then a confirmed email. Until both are there the session reaches only
 * /welcome, which asks for them.
 */
export function setupNeeded(tutor: Pick<Tutor, "mustChangePassword" | "noticeEmail">): boolean {
  return tutor.mustChangePassword || (mailReady() && !confirmedEmail(tutor));
}

// --- password links ------------------------------------------------------------

/** Kept as a hash, like a password: the data folder alone cannot open an account. */
export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

/** A new link's secret and the record that remembers it. */
export function newPasswordLink(
  kind: "invite" | "reset",
  validForMs: number,
): { token: string; record: NonNullable<Tutor["passwordLink"]> } {
  const token = randomBytes(32).toString("base64url");
  return {
    token,
    record: {
      tokenHash: hashToken(token),
      expiresAt: new Date(Date.now() + validForMs).toISOString(),
      kind,
    },
  };
}

export function passwordLinkUrl(token: string): string {
  return `${siteUrl()}/password?token=${encodeURIComponent(token)}`;
}

/** The active tutor a live link belongs to, or null for a used, replaced or old one. */
export async function tutorByPasswordToken(token: string): Promise<Tutor | null> {
  if (token.length < 20 || token.length > 200) return null;
  const hash = hashToken(token);
  const tutor = (await listTutors()).find((t) => t.passwordLink?.tokenHash === hash);
  if (!tutor?.passwordLink || !tutor.active) return null;
  return Date.parse(tutor.passwordLink.expiresAt) > Date.now() ? tutor : null;
}

// --- signing in by either name -------------------------------------------------

/**
 * The tutor a sign-in name belongs to: the login first, then a confirmed
 * address. An address waiting for its link signs nobody in.
 */
export async function tutorBySignIn(name: string): Promise<Tutor | null> {
  const wanted = name.trim().toLowerCase();
  if (!wanted) return null;
  const tutors = await listTutors();
  return (
    tutors.find((t) => t.email === wanted) ??
    tutors.find((t) => confirmedEmail(t)?.toLowerCase() === wanted) ??
    null
  );
}

/**
 * Whether an address already names someone else: another tutor's login or
 * confirmed email, or the administrator's. Two accounts answering to one
 * name would make signing in a coin toss.
 */
export async function addressTaken(address: string, exceptTutorId?: string): Promise<boolean> {
  const wanted = address.trim().toLowerCase();
  const admin = process.env.SUPERADMIN_EMAIL?.trim().toLowerCase();
  if (admin && wanted === admin) return true;
  return (await listTutors()).some(
    (t) =>
      t.id !== exceptTutorId &&
      (t.email === wanted || confirmedEmail(t)?.toLowerCase() === wanted),
  );
}

/** Loose on purpose: the confirmation link is the real check. */
export function looksLikeEmail(address: string): boolean {
  return address.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(address);
}

/** Where the account stands, in the administrator's words; null once it is the tutor's own. */
export function accountStatus(
  tutor: Pick<Tutor, "passwordLink" | "mustChangePassword" | "noticeEmail">,
): string | null {
  const link = tutor.passwordLink;
  // A link and no password of their own: the administrator's invitation or
  // reset. (A tutor's own "forgot password" link leaves their password as is.)
  if (link && tutor.mustChangePassword) {
    const expired = Date.parse(link.expiresAt) <= Date.now();
    if (link.kind === "invite") return expired ? "invitation expired" : "invitation not used yet";
    return expired ? "sign-in link expired" : "sign-in link not used yet";
  }
  if (tutor.mustChangePassword) return "password not changed yet";
  if (mailReady() && !confirmedEmail(tutor)) return "email not confirmed yet";
  return null;
}
