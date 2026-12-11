import { NextResponse } from "next/server";
import { addressTaken, deliver, linkMessage } from "@/lib/accountEmail";
import { CONFIRM_HOURS, siteUrl } from "@/lib/email";
import { listTutors, updateTutor } from "@/lib/store";
import type { Tutor } from "@/lib/types";

const fresh = (sentAt: string | undefined) =>
  Boolean(sentAt) && Date.now() - Date.parse(sentAt!) < CONFIRM_HOURS * 3600_000;

/**
 * The link in the confirmation email. Opening it is the proof that the
 * mailbox is real and belongs to the tutor; it works without signing in,
 * since the link is often opened on a phone.
 *
 * Two kinds of link land here: a tutor's first address, sent from /welcome,
 * and a change of a confirmed one, sent from their account. A change also
 * tells the old address, so a stolen session cannot move the account quietly.
 */
export async function GET(request: Request) {
  const token = new URL(request.url).searchParams.get("token") ?? "";
  const go = (path: string) => NextResponse.redirect(`${siteUrl()}${path}`, 303);
  if (token.length < 20) return go("/welcome?email=expired");

  const tutors = await listTutors();
  const first = tutors.find((t) => t.noticeEmail?.token === token);
  const change = first ? undefined : tutors.find((t) => t.emailChange?.token === token);

  if (first && fresh(first.noticeEmail?.sentAt)) {
    const address = first.noticeEmail!.address;
    if (await addressTaken(address, first.id)) return go("/welcome?email=taken");
    await updateTutor(first.id, (current) => {
      // Replaced by another address since the link went out.
      if (current.noticeEmail?.token !== token) return null;
      return { noticeEmail: { address, confirmedAt: new Date().toISOString() } };
    });
    // /welcome lets a signed-in tutor straight on, and tells anyone else to sign in.
    return go("/welcome?email=confirmed");
  }

  if (change && fresh(change.emailChange?.sentAt)) {
    const address = change.emailChange!.address;
    if (await addressTaken(address, change.id)) return go("/account?email=taken");
    let previous: string | undefined;
    await updateTutor(change.id, (current: Tutor) => {
      if (current.emailChange?.token !== token) return null;
      previous = current.noticeEmail?.address;
      return {
        noticeEmail: { address, confirmedAt: new Date().toISOString() },
        emailChange: undefined,
      };
    });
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
    return go("/account?email=confirmed");
  }

  return go(change ? "/account?email=expired" : "/welcome?email=expired");
}
