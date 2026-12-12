import { LIMIT, readJson } from "@/lib/http";
import { NextResponse } from "next/server";
import { setupNeeded, tutorBySignIn } from "@/lib/accountEmail";
import {
  burnPasswordCheck,
  checkAdmin,
  clearAttempts,
  clientIp,
  endSession,
  recordAttempt,
  startFamilySession,
  startSession,
  tooManyAttempts,
  verifyPassword,
} from "@/lib/auth";
import { getStudentByUsername } from "@/lib/store";

/** Throttle per account and per source, so one does not mask the other. */
function keys(request: Request, email: string): string[] {
  const ip = clientIp(request);
  const account = email.trim().toLowerCase();
  return [`pair:${account}|${ip}`, `email:${account}`, `ip:${ip}`];
}

export async function POST(request: Request) {
  const parsed = await readJson<{
    email?: string;
    password?: string;
  }>(request, LIMIT.small);
  if (parsed instanceof Response) return parsed;
  const body = parsed;
  // Phones add a trailing space after autocomplete, and capitalise the first
  // letter of a username. Neither should cost anyone a sign-in.
  const email = body.email?.trim() ?? "";
  const password = body.password ?? "";

  if (!email || !password) {
    return NextResponse.json(
      { error: "Email or username, and password, are required." },
      { status: 400 },
    );
  }

  const throttleKeys = keys(request, email);
  if (throttleKeys.some(tooManyAttempts)) {
    return NextResponse.json(
      { error: "Too many attempts. Wait fifteen minutes and try again." },
      { status: 429 },
    );
  }

  const admin = checkAdmin(email, password);
  if (admin) {
    throttleKeys.forEach(clearAttempts);
    await startSession(admin);
    return NextResponse.json({ role: admin.role, next: "/admin" });
  }

  // The login the administrator gave, or the tutor's own confirmed address.
  // A login without an @ looks like a family username; the two never share a
  // name (loginTaken, and the family logins route), so the order is safe.
  const tutor = await tutorBySignIn(email);

  // No tutor and no @: a family's username.
  if (!tutor && !email.includes("@")) {
    const found = await getStudentByUsername(email);
    // An archived child keeps their username, so nobody else takes it, but it
    // no longer signs anyone in.
    const student = found?.archivedAt ? null : found;
    const login = student?.login;
    if (!student || !login) burnPasswordCheck(password);
    if (!student || !login || !verifyPassword(password, login.passwordHash)) {
      throttleKeys.forEach(recordAttempt);
      return NextResponse.json(
        { error: "That username and password do not match." },
        { status: 401 },
      );
    }
    throttleKeys.forEach(clearAttempts);
    await startFamilySession({ id: student.id, v: login.tokenVersion });
    return NextResponse.json({ role: "family", next: "/me" });
  }

  if (!tutor || !tutor.active) burnPasswordCheck(password);
  // Same message either way: do not reveal which accounts exist.
  if (!tutor || !tutor.active || !verifyPassword(password, tutor.passwordHash)) {
    throttleKeys.forEach(recordAttempt);
    return NextResponse.json(
      { error: "That email and password do not match." },
      { status: 401 },
    );
  }

  throttleKeys.forEach(clearAttempts);
  await startSession({
    role: "tutor",
    id: tutor.id,
    name: tutor.name,
    v: tutor.tokenVersion,
  });
  return NextResponse.json({
    role: "tutor",
    // Still on a password someone else knows, or no confirmed email yet:
    // /welcome is the only page open to them until both are done.
    next: setupNeeded(tutor) ? "/welcome" : "/",
  });
}

export async function DELETE() {
  await endSession();
  return NextResponse.json({ ok: true });
}
