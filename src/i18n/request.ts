import { cookies } from "next/headers";
import { getRequestConfig } from "next-intl/server";
import { getSession } from "@/lib/auth";
import { getTutor } from "@/lib/store";
import { DEFAULT_LOCALE, LOCALE_COOKIE, isSelectableLocale } from "./locales";

/**
 * No `[locale]` route segment (the epic's own call: 19 existing routes,
 * no URL-localization requirement, a product already in production). The
 * interface locale is resolved per request instead: a signed-in tutor's own
 * `uiLocale` first, then the cookie the dropdown writes, then English.
 * Never touches teaching language, lesson content, timestamps or currency -
 * this is interface text only (epic's "preserve underlying values" rule).
 */
export default getRequestConfig(async () => {
  let locale: string | undefined;

  const session = await getSession();
  if (session?.role === "tutor") {
    const tutor = await getTutor(session.id);
    if (tutor?.uiLocale && isSelectableLocale(tutor.uiLocale)) locale = tutor.uiLocale;
  }

  if (!locale) {
    const cookieLocale = (await cookies()).get(LOCALE_COOKIE)?.value;
    if (cookieLocale && isSelectableLocale(cookieLocale)) locale = cookieLocale;
  }

  locale ??= DEFAULT_LOCALE;

  const messages = (await import(`../messages/${locale}.json`)).default;
  return { locale, messages };
});
