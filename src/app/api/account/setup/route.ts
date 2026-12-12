import { NextResponse } from "next/server";
import { setupNeeded } from "@/lib/accountEmail";
import { MIN_PASSWORD_LENGTH, getSetupSession, hashPassword, startSession } from "@/lib/auth";
import { LIMIT, readJson } from "@/lib/http";
import { updateTutor } from "@/lib/store";

/**
 * The first step of /welcome for an account made before invitation links:
 * the tutor signed in with the temporary password they were handed, and
 * picks their own before anything else opens. They have just typed the old
 * one, so it is not asked again.
 */
export async function POST(request: Request) {
  const found = await getSetupSession();
  if (!found?.tutor.mustChangePassword) {
    return NextResponse.json({ error: "Not allowed." }, { status: 403 });
  }

  const parsed = await readJson<{ password?: unknown }>(request, LIMIT.small);
  if (parsed instanceof Response) return parsed;
  const password = typeof parsed.password === "string" ? parsed.password : "";
  if (password.length < MIN_PASSWORD_LENGTH || password.length > 200) {
    return NextResponse.json(
      { error: `Use at least ${MIN_PASSWORD_LENGTH} characters.` },
      { status: 400 },
    );
  }

  const tutor = await updateTutor(found.tutor.id, (current) => ({
    passwordHash: hashPassword(password),
    mustChangePassword: false,
    passwordLink: undefined,
    // Signs out wherever else the handed-over password was used.
    tokenVersion: current.tokenVersion + 1,
  }));
  if (!tutor) return NextResponse.json({ error: "Not allowed." }, { status: 403 });

  await startSession({ role: "tutor", id: tutor.id, name: tutor.name, v: tutor.tokenVersion });
  return NextResponse.json({ next: setupNeeded(tutor) ? "/welcome" : "/" });
}
