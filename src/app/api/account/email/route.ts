import { randomBytes } from "crypto";
import { NextResponse } from "next/server";
import {
  addressTaken,
  confirmedEmail,
  deliver,
  linkMessage,
  looksLikeEmail,
  mailReady,
} from "@/lib/accountEmail";
import { getSession, getSetupSession, verifyPassword } from "@/lib/auth";
import { CONFIRM_HOURS, canEmail, deliverable, sendEmail, siteUrl } from "@/lib/email";
import { LIMIT, readJson } from "@/lib/http";
import { noticeAddress } from "@/lib/notices";
import { getTutor, updateTutor } from "@/lib/store";

/** One link a minute: a typo resent in a loop would only bounce. */
const RESEND_AFTER_MS = 60_000;

function off() {
  return NextResponse.json({ error: "Email is not set up on this server." }, { status: 404 });
}

/**
 * The tutor's own address. Nothing is sent to it but a link: it counts once
 * the tutor opens that link, which proves the mailbox is real and theirs.
 *
 * First time (from /welcome, before the app opens): no password asked, the
 * tutor has just chosen one. Changing a confirmed address asks for the
 * password, since whoever holds the address can reset it; and the old
 * address keeps working until the new one is confirmed.
 */
export async function PUT(request: Request) {
  if (!mailReady()) return off();
  const found = await getSetupSession();
  if (!found) return NextResponse.json({ error: "Not allowed." }, { status: 403 });
  const { tutor } = found;

  const body = await readJson<{ address?: unknown; password?: unknown }>(request, LIMIT.small);
  if (body instanceof Response) return body;
  const address = typeof body.address === "string" ? body.address.trim().toLowerCase() : "";
  if (!looksLikeEmail(address) || (process.env.NODE_ENV === "production" && !deliverable(address))) {
    return NextResponse.json({ error: "That does not look like an email address." }, { status: 400 });
  }

  const current = confirmedEmail(tutor);
  if (current) {
    const password = typeof body.password === "string" ? body.password : "";
    if (!password || !verifyPassword(password, tutor.passwordHash)) {
      return NextResponse.json({ error: "That is not your current password." }, { status: 401 });
    }
    if (address === current.toLowerCase()) {
      return NextResponse.json({ error: "That is the address you already have." }, { status: 400 });
    }
  }
  if (await addressTaken(address, tutor.id)) {
    return NextResponse.json(
      { error: "That address is already used by another account." },
      { status: 409 },
    );
  }

  const pending = current ? tutor.emailChange : tutor.noticeEmail;
  if (
    pending?.address === address &&
    pending.sentAt &&
    Date.now() - Date.parse(pending.sentAt) < RESEND_AFTER_MS
  ) {
    return NextResponse.json(
      { error: "A link was sent a moment ago. Give it a minute, and look in spam." },
      { status: 429 },
    );
  }

  const token = randomBytes(24).toString("base64url");
  const sent = await deliver(
    linkMessage({
      to: address,
      subject: current ? "Confirm your new email for aloudli" : "Confirm your email for aloudli",
      lead: current
        ? "Open this link to make this your aloudli email, in place of the one you have now. You will press one button there to confirm:"
        : "Open this link and press the button there to confirm your email for aloudli. You will use it if you forget your password, and get homework notices on it:",
      link: `${siteUrl()}/confirm-email?token=${token}`,
      button: "Confirm this address",
      footer: `It works for ${CONFIRM_HOURS} hours. If you did not ask for this, ignore this email.`,
    }),
  );
  if (!sent) {
    return NextResponse.json({ error: "Could not send the link. Try again in a minute." }, { status: 502 });
  }
  const sentAt = new Date().toISOString();
  await updateTutor(
    tutor.id,
    current
      ? { emailChange: { address, token, sentAt } }
      : // Before the first one is confirmed, a new address simply replaces it.
        { noticeEmail: { address, token, sentAt } },
  );
  return NextResponse.json({ address, confirmed: false });
}

/** Homework notices by email on or off. The address stays either way. */
export async function PATCH(request: Request) {
  if (!canEmail()) return off();
  const tutor = await signedInTutor();
  if (!tutor) return NextResponse.json({ error: "Not allowed." }, { status: 403 });
  const body = await readJson<{ notices?: unknown }>(request, LIMIT.small);
  if (body instanceof Response) return body;
  if (typeof body.notices !== "boolean") {
    return NextResponse.json({ error: "Nothing to change." }, { status: 400 });
  }
  await updateTutor(tutor.id, { emailNotices: body.notices ? undefined : false });
  return NextResponse.json({ notices: body.notices });
}

/** Drop an address change still waiting for its link. */
export async function DELETE() {
  const tutor = await signedInTutor();
  if (!tutor) return NextResponse.json({ error: "Not allowed." }, { status: 403 });
  await updateTutor(tutor.id, { emailChange: undefined });
  return NextResponse.json({ ok: true });
}

/** A test message to the confirmed address. */
export async function POST() {
  if (!canEmail()) return off();
  const tutor = await signedInTutor();
  if (!tutor) return NextResponse.json({ error: "Not allowed." }, { status: 403 });
  const address = noticeAddress(tutor);
  if (!address) {
    return NextResponse.json(
      { error: "Homework notices by email are switched off. Switch them on first." },
      { status: 400 },
    );
  }

  const sent = await sendEmail(
    linkMessage({
      to: address,
      subject: "Test message from aloudli",
      lead: 'This is how homework notices will reach you. If this landed in spam, mark it "not spam" so the next ones arrive in your inbox.',
      link: `${siteUrl()}/account`,
      button: "Your account",
      footer: "You get these because notices by email are on in your account.",
    }),
  );
  if (!sent) {
    return NextResponse.json({ error: "Could not send it. Try again in a minute." }, { status: 502 });
  }
  return NextResponse.json({ sentTo: address });
}

async function signedInTutor() {
  const session = await getSession();
  if (session?.role !== "tutor") return null;
  return getTutor(session.id);
}
