import { LIMIT, readJson } from "@/lib/http";
import { NextResponse } from "next/server";
import {
  accountStatus,
  confirmedEmail,
  inviteHoursFor,
  loginProblem,
  loginTaken,
  newPasswordLink,
  passwordLinkUrl,
} from "@/lib/accountEmail";
import { getSession, hashPassword, notAdminMessage } from "@/lib/auth";
import { randomBytes } from "crypto";
import { createTutor, listTutors, updateTutor } from "@/lib/store";

export async function GET() {
  const session = await getSession();
  if (session?.role !== "admin") {
    return NextResponse.json({ error: notAdminMessage(session) }, { status: 403 });
  }
  const tutors = await listTutors();
  // Never let a hash off the server.
  return NextResponse.json(
    tutors.map((t) => ({
      id: t.id,
      email: t.email,
      name: t.name,
      active: t.active,
      status: accountStatus(t),
      ownEmail: confirmedEmail(t),
      createdAt: t.createdAt,
    })),
  );
}

/**
 * A new tutor, and the link that lets them in.
 *
 * The account starts with a random password nobody is told. The tutor opens
 * the link, picks their own, and adds an email; the administrator never
 * knows a password and none travels through a chat.
 */
export async function POST(request: Request) {
  const session = await getSession();
  if (session?.role !== "admin") {
    return NextResponse.json({ error: notAdminMessage(session) }, { status: 403 });
  }

  const parsed = await readJson<{
    email?: string;
    name?: string;
  }>(request, LIMIT.small);
  if (parsed instanceof Response) return parsed;
  const login = parsed.email?.trim().toLowerCase() ?? "";
  const name = parsed.name?.trim() ?? "";
  if (!login || !name) {
    return NextResponse.json(
      { error: "Name and login are required." },
      { status: 400 },
    );
  }
  const problem = loginProblem(login);
  if (problem) {
    return NextResponse.json({ error: problem }, { status: 400 });
  }
  if (await loginTaken(login)) {
    return NextResponse.json(
      { error: "That login already belongs to an account." },
      { status: 409 },
    );
  }

  const created = await createTutor({
    email: login,
    name,
    passwordHash: hashPassword(randomBytes(24).toString("hex")),
  });
  const { token, record } = newPasswordLink("invite", inviteHoursFor(created) * 3600_000);
  const tutor = (await updateTutor(created.id, { passwordLink: record })) ?? created;

  // Shown once, so the administrator can pass it on.
  return NextResponse.json(
    {
      id: tutor.id,
      email: tutor.email,
      name: tutor.name,
      link: passwordLinkUrl(token),
      expiresAt: record.expiresAt,
    },
    { status: 201 },
  );
}
