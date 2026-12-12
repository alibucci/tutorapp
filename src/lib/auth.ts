import {
  createHmac,
  randomBytes,
  randomUUID,
  scryptSync,
  timingSafeEqual,
} from "crypto";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { setupNeeded } from "./accountEmail";
import { getStudent, getTutor } from "./store";
import type { Tutor } from "./types";

/**
 * Sessions.
 *
 * Tutors and the superadmin ("staff") get a password and a signed cookie.
 * Each family (child and parent together) can have one username and password,
 * created by the tutor - or no account at all and just the private links.
 *
 * Family sessions live in a separate cookie on purpose. Every tutor page and
 * API route reads only the staff cookie through getSession(), so a child's
 * login cannot reach a tutor screen even if a check somewhere is sloppy.
 *
 * Nobody signs themselves up. The superadmin comes from the environment and
 * creates tutors; tutors create their own students and the family sign-ins.
 */

export type Role = "admin" | "tutor";
export type Session = {
  role: Role;
  id: string;
  name: string;
  /** Tutors only: the tutor's tokenVersion when this session was issued. */
  v?: number;
};

const COOKIE = "tutor_session";
const MAX_AGE_SECONDS = 60 * 60 * 24 * 14;

function secret(): string {
  const s = process.env.SESSION_SECRET;
  if (!s || s.length < 32) {
    throw new Error(
      "SESSION_SECRET is missing or too short. Put a long random string in .env.local.",
    );
  }
  return s;
}

// --- passwords -------------------------------------------------------------

export function hashPassword(password: string): string {
  const salt = randomBytes(16).toString("hex");
  const key = scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${key}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const [salt, key] = stored.split(":");
  if (!salt || !key) return false;
  const expected = Buffer.from(key, "hex");
  const actual = scryptSync(password, salt, expected.length);
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

// --- session cookie --------------------------------------------------------

function sign(payload: string): string {
  return createHmac("sha256", secret()).update(payload).digest("base64url");
}

function encode(session: Session): string {
  const body = Buffer.from(
    JSON.stringify({
      ...session,
      kind: "staff",
      exp: Date.now() + MAX_AGE_SECONDS * 1000,
    }),
  ).toString("base64url");
  return `${body}.${sign(body)}`;
}

function decode(token: string | undefined): Session | null {
  if (!token) return null;
  const [body, mac] = token.split(".");
  if (!body || !mac) return null;

  const expected = Buffer.from(sign(body));
  const actual = Buffer.from(mac);
  if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) {
    return null;
  }

  try {
    const claims = JSON.parse(Buffer.from(body, "base64url").toString()) as
      | (Session & { kind?: string; exp: number })
      | null;
    if (!claims || claims.exp < Date.now()) return null;
    // Both cookie kinds are signed with the same secret, so a valid signature
    // alone does not say which kind this is. Without these two checks a
    // family's own cookie, pasted into this one, read as a staff session.
    if (claims.kind !== "staff") return null;
    if (claims.role !== "admin" && claims.role !== "tutor") return null;
    return {
      role: claims.role,
      id: claims.id,
      name: claims.name,
      v: claims.v,
    };
  } catch {
    return null;
  }
}

export async function startSession(session: Session): Promise<void> {
  const jar = await cookies();
  jar.delete(FAMILY_COOKIE);
  jar.set(COOKIE, encode(session), {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: MAX_AGE_SECONDS,
  });
}

export async function endSession(): Promise<void> {
  const jar = await cookies();
  jar.delete(COOKIE);
  jar.delete(FAMILY_COOKIE);
}

/**
 * The signed cookie proves who issued it, not that the account is still good.
 *
 * A suspended tutor, a reset password or a self-service password change all
 * have to take effect now rather than in fourteen days, so a tutor session is
 * re-checked against the stored record. That is one small file read on a
 * request that almost always reads the store anyway.
 *
 * Admin sessions need no lookup - those credentials live in the environment.
 */
async function readStaffSession(): Promise<{ session: Session; tutor: Tutor | null } | null> {
  let session: Session | null;
  try {
    session = decode((await cookies()).get(COOKIE)?.value);
  } catch {
    return null;
  }
  if (!session) return null;
  if (session.role !== "tutor") return { session, tutor: null };

  const tutor = await getTutor(session.id);
  if (!tutor || !tutor.active || tutor.tokenVersion !== session.v) return null;

  // The name can change under an old cookie; trust the record.
  return { session: { ...session, name: tutor.name }, tutor };
}

/**
 * The signed-in administrator or tutor, for every page and API route.
 *
 * A tutor still without their own password or a confirmed email gets null
 * here, the same as nobody: everything fails closed in one place, and only
 * /welcome and the few routes it uses (through getSetupSession) let them in.
 */
export async function getSession(): Promise<Session | null> {
  const found = await readStaffSession();
  if (!found) return null;
  if (found.tutor && setupNeeded(found.tutor)) return null;
  return found.session;
}

/**
 * A tutor's session whatever is left to set up, for /welcome and the routes
 * it calls. The tutor record comes with it, re-read just now.
 */
export async function getSetupSession(): Promise<{ session: Session; tutor: Tutor } | null> {
  const found = await readStaffSession();
  return found?.tutor ? { session: found.session, tutor: found.tutor } : null;
}

// --- guards, used next to the data rather than in proxy.ts -----------------

export async function requireSession(): Promise<Session> {
  const session = await getSession();
  if (session) return session;
  // Signed in, but not finished: the one page they may see.
  if (await getSetupSession()) redirect("/welcome");
  redirect("/login");
}

export async function requireAdmin(): Promise<Session> {
  const session = await requireSession();
  if (session.role !== "admin") redirect("/");
  return session;
}

/**
 * Why the admin API said no, in words the admin can act on. The session cookie
 * is shared by every tab, so signing in as a tutor in one tab quietly turns an
 * admin page open in another into a tutor's: it still looks like the admin's.
 */
export function notAdminMessage(session: Session | null): string {
  return session
    ? `This browser is now signed in as ${session.name}, not as the administrator. Sign out, sign in as the administrator, and try again.`
    : "This browser is no longer signed in. Sign in as the administrator and try again.";
}

// --- the superadmin lives in the environment, not in the store -------------

export function adminCredentials(): { email: string; password: string } | null {
  const email = process.env.SUPERADMIN_EMAIL;
  const password = process.env.SUPERADMIN_PASSWORD;
  return email && password ? { email, password } : null;
}

export function checkAdmin(email: string, password: string): Session | null {
  const creds = adminCredentials();
  if (!creds) return null;

  const emailOk = email.trim().toLowerCase() === creds.email.toLowerCase();
  const passBuf = Buffer.from(password);
  const expectBuf = Buffer.from(creds.password);
  const passOk =
    passBuf.length === expectBuf.length && timingSafeEqual(passBuf, expectBuf);

  return emailOk && passOk
    ? { role: "admin", id: "superadmin", name: "Administrator" }
    : null;
}

/**
 * A password someone has to read off one screen and type on a phone.
 *
 * No capitals and none of the characters people confuse (0/o, 1/l/i), in
 * groups of four - "k7mp-q2xr-h9td". Twelve characters from 31 is about 59
 * bits, far more than an online guesser behind the login throttle can try.
 */
const READABLE = "abcdefghjkmnpqrstuvwxyz23456789";

export function temporaryPassword(): string {
  const bytes = randomBytes(12);
  const chars = Array.from(bytes, (b) => READABLE[b % READABLE.length]);
  return [0, 4, 8].map((i) => chars.slice(i, i + 4).join("")).join("-");
}

// --- family sessions (child and parent, one shared sign-in) -----------------

export type FamilySession = {
  /** The student's id. */
  id: string;
  v: number;
};

const FAMILY_COOKIE = "family_session";

function encodeFamily(session: FamilySession): string {
  const body = Buffer.from(
    JSON.stringify({ ...session, kind: "family", exp: Date.now() + MAX_AGE_SECONDS * 1000 }),
  ).toString("base64url");
  return `${body}.${sign(body)}`;
}

export async function startFamilySession(session: FamilySession): Promise<void> {
  const jar = await cookies();
  jar.delete(COOKIE);
  jar.set(FAMILY_COOKIE, encodeFamily(session), {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: MAX_AGE_SECONDS,
  });
}

/** Re-checked against the student record, like a tutor session. */
export async function getFamilySession(): Promise<FamilySession | null> {
  let claims: (FamilySession & { kind?: string; exp: number }) | null = null;
  try {
    const token = (await cookies()).get(FAMILY_COOKIE)?.value;
    if (!token) return null;
    const [body, mac] = token.split(".");
    if (!body || !mac) return null;
    const expected = Buffer.from(sign(body));
    const actual = Buffer.from(mac);
    if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) {
      return null;
    }
    claims = JSON.parse(Buffer.from(body, "base64url").toString());
  } catch {
    return null;
  }
  if (!claims || claims.kind !== "family" || claims.exp < Date.now()) return null;

  const student = await getStudent(claims.id);
  const login = student?.login;
  if (!login || student.archivedAt || login.tokenVersion !== claims.v) return null;
  return { id: claims.id, v: claims.v };
}

export async function requireFamily(): Promise<FamilySession> {
  const session = await getFamilySession();
  if (!session) redirect("/login");
  return session;
}

export { MIN_PASSWORD_LENGTH } from "./auth-constants";

// --- login throttling ------------------------------------------------------

/**
 * In-process, per identifier. Enough for a pilot on one server: it stops a
 * script, and it resets when the process does. A second server or a
 * determined attacker needs this moved into the store.
 *
 * Three limits, each for a different attack:
 * - `pair` (one account from one address) is strict. It is what a person
 *   mistyping hits, and it locks only them, only from there.
 * - `email` (one account from anywhere) caps guessing that account's password.
 *   It is looser, because it is also what a stranger could use to lock someone
 *   out - a strict per-account limit let anyone do that with ten bad tries.
 * - `ip` slows trying many accounts from one place, and stays loose because a
 *   whole school behind one NAT shares an address.
 *
 * And two for the links that set a password:
 * - `forgot` (one account) caps reset emails, so nobody can fill a tutor's
 *   inbox with them.
 * - `link` (one address) slows anyone trying made-up links. A link holds 256
 *   random bits, so this is about the noise, not the odds.
 */
const WINDOW_MS = 15 * 60 * 1000;
const LIMITS: Record<string, number> = { pair: 10, email: 50, ip: 60, forgot: 5, link: 30 };
const attempts = new Map<string, number[]>();

function limitFor(key: string): number {
  return LIMITS[key.split(":")[0]] ?? 10;
}

export function tooManyAttempts(key: string): boolean {
  const now = Date.now();
  const recent = (attempts.get(key) ?? []).filter((t) => now - t < WINDOW_MS);
  attempts.set(key, recent);
  return recent.length >= limitFor(key);
}

/**
 * Run the password check on a made-up account. Without it a login for a name
 * that does not exist answers in a few milliseconds and a real one in fifty,
 * which tells anyone which usernames are real.
 */
const DUMMY_HASH = hashPassword(randomBytes(12).toString("hex"));
export function burnPasswordCheck(password: string): void {
  verifyPassword(password, DUMMY_HASH);
}

export function recordAttempt(key: string): void {
  const now = Date.now();
  // Every new address or name adds an entry; drop the stale ones now and then
  // so the map cannot grow without end.
  if (attempts.size > 10_000) {
    for (const [k, times] of attempts) {
      if (times.every((t) => now - t >= WINDOW_MS)) attempts.delete(k);
    }
  }
  attempts.set(key, [...(attempts.get(key) ?? []).filter((t) => now - t < WINDOW_MS), now]);
}

/** The caller's address, as the proxy in front of the app passes it on. */
export function clientIp(request: Request): string {
  return (
    request.headers.get("x-forwarded-for")?.split(",")[0].trim() ??
    request.headers.get("x-real-ip") ??
    "unknown"
  );
}

export function clearAttempts(key: string): void {
  attempts.delete(key);
}

export { randomUUID };
