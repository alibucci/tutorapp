import { LIMIT, readJson } from "@/lib/http";
import { NextResponse } from "next/server";
import { randomBytes } from "crypto";
import { RESET_MINUTES, inviteHoursFor, newPasswordLink, passwordLinkUrl } from "@/lib/accountEmail";
import { getSession, hashPassword, notAdminMessage } from "@/lib/auth";
import { getTutor, updateTutor } from "@/lib/store";

type Params = { params: Promise<{ id: string }> };

export async function PATCH(request: Request, { params }: Params) {
  const session = await getSession();
  if (session?.role !== "admin") {
    return NextResponse.json({ error: notAdminMessage(session) }, { status: 403 });
  }

  const { id } = await params;
  const parsed = await readJson<{
    active?: boolean;
    resetPassword?: boolean;
  }>(request, LIMIT.small);
  if (parsed instanceof Response) return parsed;
  const body = parsed;

  const current = await getTutor(id);
  if (!current) {
    return NextResponse.json({ error: "No such tutor." }, { status: 404 });
  }

  if (body.resetPassword) {
    // The old password stops working and every session ends now; the link
    // is the only way back in. A link that was not used yet is replaced, so
    // this is also how to send an invitation again - at its own invitation
    // length, not a reset's: an account only ever carries an unused "invite"
    // kind here while it is still mid-onboarding (using one clears it).
    const kind = current.passwordLink?.kind === "invite" ? "invite" : "reset";
    const validForMs = kind === "invite" ? inviteHoursFor(current) * 3600_000 : RESET_MINUTES * 60_000;
    const { token, record } = newPasswordLink(kind, validForMs);
    const tutor = await updateTutor(id, {
      passwordHash: hashPassword(randomBytes(24).toString("hex")),
      passwordLink: record,
      mustChangePassword: true,
      tokenVersion: current.tokenVersion + 1,
    });
    if (!tutor) {
      return NextResponse.json({ error: "No such tutor." }, { status: 404 });
    }
    return NextResponse.json({ link: passwordLinkUrl(token), expiresAt: record.expiresAt });
  }

  if (typeof body.active === "boolean") {
    // A suspension has to take effect now, not when the cookie expires.
    const tutor = await updateTutor(id, {
      active: body.active,
      tokenVersion: current.tokenVersion + 1,
    });
    if (!tutor) {
      return NextResponse.json({ error: "No such tutor." }, { status: 404 });
    }
    return NextResponse.json({ active: tutor.active });
  }

  return NextResponse.json({ error: "Nothing to change." }, { status: 400 });
}
