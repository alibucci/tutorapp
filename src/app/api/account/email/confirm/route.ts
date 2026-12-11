import { NextResponse } from "next/server";
import { addressTaken, deliver, emailByConfirmToken, linkMessage } from "@/lib/accountEmail";
import { clientIp, recordAttempt, tooManyAttempts } from "@/lib/auth";
import { siteUrl } from "@/lib/email";
import { LIMIT, readJson } from "@/lib/http";
import { updateTutor } from "@/lib/store";

/**
 * Links mailed before the confirmation page existed point here. Opening a
 * link must never confirm anything by itself: mail services open every link
 * in a message to check it, seconds after it arrives, and that would confirm
 * any address typed into /welcome whether or not its owner ever saw it. So
 * this only forwards to the page, where a person presses the button.
 */
export async function GET(request: Request) {
  const token = new URL(request.url).searchParams.get("token") ?? "";
  return NextResponse.redirect(
    `${siteUrl()}/confirm-email?token=${encodeURIComponent(token)}`,
    303,
  );
}

/**
 * The button on /confirm-email. The token from the mailed link is the proof
 * that the mailbox is real and belongs to the tutor; it works without signing
 * in, since the link is often opened on a phone.
 *
 * Two kinds of link land here: a tutor's first address, sent from /welcome,
 * and a change of a confirmed one, sent from their account. A change also
 * tells the old address, so a stolen session cannot move the account quietly.
 */
export async function POST(request: Request) {
  const key = `link:${clientIp(request)}`;
  if (tooManyAttempts(key)) {
    return NextResponse.json(
      { error: "Too many attempts. Wait fifteen minutes and try again." },
      { status: 429 },
    );
  }
  const parsed = await readJson<{ token?: unknown }>(request, LIMIT.small);
  if (parsed instanceof Response) return parsed;
  const token = typeof parsed.token === "string" ? parsed.token : "";

  const found = await emailByConfirmToken(token);
  if (!found) {
    recordAttempt(key);
    return NextResponse.json(
      { error: "This link has expired or was already used." },
      { status: 410 },
    );
  }

  const { tutor, address, kind } = found;
  // /welcome lets a signed-in tutor straight on, and tells anyone else to sign in.
  const back = kind === "first" ? "/welcome" : "/account";
  if (await addressTaken(address, tutor.id)) {
    return NextResponse.json({ next: `${back}?email=taken` });
  }

  let previous: string | undefined;
  let applied = false;
  await updateTutor(tutor.id, (current) => {
    const confirmed = { address, confirmedAt: new Date().toISOString() };
    if (kind === "first") {
      // Replaced by another address since the link went out.
      if (current.noticeEmail?.token !== token) return null;
      applied = true;
      return { noticeEmail: confirmed };
    }
    if (current.emailChange?.token !== token) return null;
    applied = true;
    previous = current.noticeEmail?.address;
    return { noticeEmail: confirmed, emailChange: undefined };
  });
  if (!applied) {
    return NextResponse.json(
      { error: "This link has expired or was already used." },
      { status: 410 },
    );
  }

  if (previous && previous !== address) {
    void deliver(
      linkMessage({
        to: previous,
        subject: "Your aloudli email was changed",
        lead: `The email on your aloudli account is now ${address}. Password resets and notices go there from now on.`,
        link: `${siteUrl()}/login`,
        button: "Sign in to aloudli",
        footer: "If you did not do this, tell your administrator straight away.",
      }),
    ).catch((e) => console.error("[email change]", e));
  }
  return NextResponse.json({ next: `${back}?email=confirmed` });
}
