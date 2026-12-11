import { NextResponse } from "next/server";
import {
  RESET_MINUTES,
  confirmedEmail,
  deliver,
  linkMessage,
  mailReady,
  newPasswordLink,
  passwordLinkUrl,
  tutorBySignIn,
} from "@/lib/accountEmail";
import { clientIp, recordAttempt, tooManyAttempts } from "@/lib/auth";
import { LIMIT, readJson } from "@/lib/http";
import { updateTutor } from "@/lib/store";

/** The same answer whether or not there is such an account. */
const SENT = {
  message:
    "If an account uses that email or login and has a confirmed email, a link to choose a new password is on its way. Look in spam if it is not there in a few minutes.",
};

/**
 * "Forgot password" for tutors. A link goes to the tutor's confirmed email,
 * never to the login, which is often no mailbox. The current password keeps
 * working until the link is used: a stranger asking must not lock anyone out.
 */
export async function POST(request: Request) {
  if (!mailReady()) {
    return NextResponse.json(
      { error: "This server cannot send email. Ask your administrator to reset your password." },
      { status: 404 },
    );
  }

  const parsed = await readJson<{ email?: unknown }>(request, LIMIT.small);
  if (parsed instanceof Response) return parsed;
  const name = typeof parsed.email === "string" ? parsed.email.trim().toLowerCase() : "";
  if (!name || name.length > 254) {
    return NextResponse.json({ error: "Type your email or login." }, { status: 400 });
  }

  const keys = [`forgot:${name}`, `ip:${clientIp(request)}`];
  if (keys.some(tooManyAttempts)) {
    return NextResponse.json(
      { error: "Too many requests. Wait fifteen minutes and try again." },
      { status: 429 },
    );
  }
  keys.forEach(recordAttempt);

  const tutor = await tutorBySignIn(name);
  const to = tutor?.active ? confirmedEmail(tutor) : null;
  if (tutor && to) {
    const { token, record } = newPasswordLink("reset", RESET_MINUTES * 60_000);
    await updateTutor(tutor.id, { passwordLink: record });
    // Not awaited: a real account must not answer slower than a made-up one.
    void deliver(
      linkMessage({
        to,
        subject: "Choose a new aloudli password",
        lead: "Someone asked to reset the password for your aloudli account. Open this link to choose a new one:",
        link: passwordLinkUrl(token),
        button: "Choose a new password",
        footer: `It works once, for ${RESET_MINUTES} minutes. If you did not ask, ignore this email - your password stays as it is.`,
      }),
    ).catch((e) => console.error("[forgot]", e));
  }
  return NextResponse.json(SENT);
}
