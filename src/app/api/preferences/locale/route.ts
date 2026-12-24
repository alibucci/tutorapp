import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { LIMIT, readJson } from "@/lib/http";
import { getSession } from "@/lib/auth";
import { getTutor, updateTutor } from "@/lib/store";
import { LOCALE_COOKIE, isSelectableLocale } from "@/i18n/locales";

const MAX_AGE_SECONDS = 60 * 60 * 24 * 365;

/**
 * The language dropdown's one write path (multilingual epic, foundation
 * PR). No session required: a guest or a family link sets only the cookie,
 * same as the epic asks ("a safe browser-local preference for guest/family-
 * link users; do not require a new login"). A signed-in tutor's choice is
 * also saved on their account, so it survives a new device or browser.
 */
export async function POST(request: Request) {
  const parsed = await readJson<{ locale?: string }>(request, LIMIT.small);
  if (parsed instanceof Response) return parsed;
  const { locale } = parsed;

  if (!locale || !isSelectableLocale(locale)) {
    return NextResponse.json({ error: "Not a supported language." }, { status: 400 });
  }

  const session = await getSession();
  if (session?.role === "tutor") {
    const tutor = await getTutor(session.id);
    if (tutor) await updateTutor(tutor.id, { uiLocale: locale });
  }

  const jar = await cookies();
  jar.set(LOCALE_COOKIE, locale, {
    maxAge: MAX_AGE_SECONDS,
    path: "/",
    sameSite: "lax",
  });

  return NextResponse.json({ ok: true });
}
