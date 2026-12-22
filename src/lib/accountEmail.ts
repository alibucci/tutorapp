import { createHash, randomBytes, randomUUID } from "crypto";
import { CONFIRM_HOURS, canEmail, deliverable, escapeHtml, sendEmail, siteUrl } from "./email";
import { getStudentByUsername, listTutors } from "./store";
import { USERNAME_PATTERN } from "./usernames";
import type { Tutor } from "./types";

/**
 * A tutor's own email and the links that set a password.
 *
 * The administrator makes the account and sends a link; the tutor opens it,
 * picks a password, and adds an email they then confirm. From then on that
 * address resets a forgotten password and signs them in alongside the login.
 * Nobody passes a password to anybody.
 */

/** A new independent tutor's or a prospective customer's demo invitation: long enough to reach someone over days, not a weekend. */
export const INVITE_HOURS_INDEPENDENT = 24 * 14;
/** An agency staff invitation, where the existing agency flow supports it: shorter, inside one organization (D-onboarding, 18 Dec 2026). */
export const INVITE_HOURS_AGENCY = 24 * 7;
/**
 * How long a self-service reset, or an administrator's reset of an already
 * active account, works: the person asking is at the screen now. Reissuing
 * an unused onboarding invite is not this - see inviteHoursFor.
 */
export const RESET_MINUTES = 60;

/**
 * Which invitation length a tutor's onboarding link gets: by agency
 * membership alone, read from the tutor's own record, never from the
 * caller. Absent agencyId (every tutor while AGENCY_TENANTS is off, and any
 * independent tutor once it is on) gets the independent length.
 */
export function inviteHoursFor(tutor: Pick<Tutor, "agencyId">): number {
  return tutor.agencyId ? INVITE_HOURS_AGENCY : INVITE_HOURS_INDEPENDENT;
}

/**
 * Whether this server can get a link to a mailbox. In development it always
 * can: the message goes to the server's console instead (see `deliver`).
 * In production without a mail key, asking for an email would lock every
 * tutor out, so it is not asked.
 */
export function mailReady(): boolean {
  return canEmail() || process.env.NODE_ENV !== "production";
}

type Message = { to: string; subject: string; text: string; html: string; headers?: Record<string, string> };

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
  const link = escapeHtml(input.link);
  return {
    to: input.to,
    subject: input.subject,
    text: `${input.lead}\n\n${input.link}\n\n${input.footer}`,
    // The link is also written out: each one is different, so a second
    // message never repeats the first word for word. Gmail folds repeated
    // text away under "...", and with it the only button in the message.
    html: wrapHtml(
      `<p style="margin:0 0 16px">${escapeHtml(input.lead)}</p><p style="margin:0 0 16px"><a href="${link}" style="color:#1f6f5c;font-weight:600">${escapeHtml(input.button)}</a></p><p style="margin:0 0 16px;font-size:13px;color:#78716c">Or open this link: <a href="${link}" style="color:#78716c;word-break:break-all">${link}</a></p><p style="margin:0;font-size:13px;color:#78716c">${escapeHtml(input.footer)}</p>`,
    ),
    // A new reference each time keeps Gmail from adding the message to an
    // older one with the same subject.
    headers: { "X-Entity-Ref-ID": randomUUID() },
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

/**
 * Whether a tutor login is free: no tutor or administrator answers to it, and,
 * for a login without an @, no family username either. Logins and family
 * usernames share the one sign-in form, so they must never be the same name.
 */
export async function loginTaken(login: string, exceptTutorId?: string): Promise<boolean> {
  const wanted = login.trim().toLowerCase();
  if (await addressTaken(wanted, exceptTutorId)) return true;
  return !wanted.includes("@") && Boolean(await getStudentByUsername(wanted));
}

/**
 * What is wrong with a login the administrator typed, or null. Either a short
 * name like a family username ("alibucci") or an address; the tutor's real
 * email is added and confirmed later, by the tutor.
 */
export function loginProblem(login: string): string | null {
  if (login.includes("@")) {
    return /\s/.test(login) || login.length > 254 ? "A login cannot have spaces in it." : null;
  }
  return USERNAME_PATTERN.test(login)
    ? null
    : "A login is 3-32 characters: lowercase letters, numbers, dot, dash or underscore.";
}

/**
 * What an email confirmation link would confirm, without confirming it: the
 * tutor, which address, and whether it is their first or a change. Null for a
 * link that is unknown, used, replaced or older than CONFIRM_HOURS.
 */
export async function emailByConfirmToken(
  token: string,
): Promise<{ tutor: Tutor; address: string; kind: "first" | "change" } | null> {
  if (token.length < 20) return null;
  const fresh = (sentAt: string | undefined) =>
    Boolean(sentAt) && Date.now() - Date.parse(sentAt!) < CONFIRM_HOURS * 3600_000;
  for (const tutor of await listTutors()) {
    const first = tutor.noticeEmail;
    if (first?.token === token && !first.confirmedAt) {
      return fresh(first.sentAt) ? { tutor, address: first.address, kind: "first" } : null;
    }
    const change = tutor.emailChange;
    if (change?.token === token) {
      return fresh(change.sentAt) ? { tutor, address: change.address, kind: "change" } : null;
    }
  }
  return null;
}

/** Loose on purpose: the confirmation link is the real check. */
export function looksLikeEmail(address: string): boolean {
  return address.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(address);
}

/**
 * How far ahead of an unused invitation's expiry the admin list and the
 * tutor's own page start flagging it (H246/D- onboarding reliability):
 * a reset is issued with the admin at the screen (RESET_MINUTES), so only
 * the long-lived invite link is worth a heads-up before it quietly expires.
 */
const INVITE_EXPIRY_WARNING_MS = 24 * 3600_000;

/** Whether an unused invitation link (not a reset) expires within the warning window. */
export function inviteExpiringSoon(
  tutor: Pick<Tutor, "passwordLink" | "mustChangePassword">,
  now = Date.now(),
): boolean {
  const link = tutor.passwordLink;
  if (!link || !tutor.mustChangePassword || link.kind !== "invite") return false;
  const msLeft = Date.parse(link.expiresAt) - now;
  return msLeft > 0 && msLeft <= INVITE_EXPIRY_WARNING_MS;
}

function hoursLeft(ms: number): string {
  const hours = Math.max(1, Math.round(ms / 3600_000));
  return `${hours}h`;
}

/** Where the account stands, in the administrator's words; null once it is the tutor's own. */
export function accountStatus(
  tutor: Pick<Tutor, "passwordLink" | "mustChangePassword" | "noticeEmail">,
  now = Date.now(),
): string | null {
  const link = tutor.passwordLink;
  // A link and no password of their own: the administrator's invitation or
  // reset. (A tutor's own "forgot password" link leaves their password as is.)
  if (link && tutor.mustChangePassword) {
    const msLeft = Date.parse(link.expiresAt) - now;
    const expired = msLeft <= 0;
    if (link.kind === "invite") {
      if (expired) return "invitation expired";
      return msLeft <= INVITE_EXPIRY_WARNING_MS
        ? `invitation not used yet — expires in ${hoursLeft(msLeft)}`
        : "invitation not used yet";
    }
    return expired ? "sign-in link expired" : "sign-in link not used yet";
  }
  if (tutor.mustChangePassword) return "password not changed yet";
  if (mailReady() && !confirmedEmail(tutor)) return "email not confirmed yet";
  return null;
}
