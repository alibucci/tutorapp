import { NextResponse } from "next/server";
import { hashToken, setupNeeded, tutorByPasswordToken } from "@/lib/accountEmail";
import {
  MIN_PASSWORD_LENGTH,
  clientIp,
  hashPassword,
  recordAttempt,
  startSession,
  tooManyAttempts,
} from "@/lib/auth";
import { LIMIT, readJson } from "@/lib/http";
import { updateTutor } from "@/lib/store";

/**
 * A password chosen from a link: the administrator's invitation or reset,
 * or the tutor's own "forgot password". The link is the proof; it works once,
 * and using it signs the tutor in here and out everywhere else.
 */
export async function POST(request: Request) {
  const key = `link:${clientIp(request)}`;
  if (tooManyAttempts(key)) {
    return NextResponse.json(
      { error: "Too many attempts. Wait fifteen minutes and try again." },
      { status: 429 },
    );
  }

  const parsed = await readJson<{ token?: unknown; password?: unknown }>(request, LIMIT.small);
  if (parsed instanceof Response) return parsed;
  const token = typeof parsed.token === "string" ? parsed.token : "";
  const password = typeof parsed.password === "string" ? parsed.password : "";

  if (password.length < MIN_PASSWORD_LENGTH) {
    return NextResponse.json(
      { error: `Use at least ${MIN_PASSWORD_LENGTH} characters.` },
      { status: 400 },
    );
  }
  if (password.length > 200) {
    return NextResponse.json({ error: "That password is too long." }, { status: 400 });
  }

  const tutor = await tutorByPasswordToken(token);
  if (!tutor) {
    recordAttempt(key);
    return NextResponse.json(
      { error: "This link has expired or was already used." },
      { status: 410 },
    );
  }

  const hash = hashToken(token);
  let applied = false;
  const updated = await updateTutor(tutor.id, (current) => {
    // Used or replaced between the read and now: two tabs, one link.
    if (current.passwordLink?.tokenHash !== hash || !current.active) return null;
    applied = true;
    return {
      passwordHash: hashPassword(password),
      mustChangePassword: false,
      passwordLink: undefined,
      tokenVersion: current.tokenVersion + 1,
    };
  });
  if (!updated || !applied) {
    return NextResponse.json(
      { error: "This link has expired or was already used." },
      { status: 410 },
    );
  }

  await startSession({ role: "tutor", id: updated.id, name: updated.name, v: updated.tokenVersion });
  return NextResponse.json({ next: setupNeeded(updated) ? "/welcome" : "/" });
}
