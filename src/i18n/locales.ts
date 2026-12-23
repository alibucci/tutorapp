/**
 * The epic's founder-confirmed rollout order (Epic — Aloudli Multilingual
 * Website & Interface Localization). `complete` is the only thing that
 * controls what the dropdown offers: a locale with no message catalog yet
 * must never be offered as if it were supported (the epic's own rule).
 * Adding a finished locale later is exactly one line here, not a redesign.
 */
export type LocaleInfo = { code: string; nativeName: string; complete: boolean };

export const LOCALES: readonly LocaleInfo[] = [
  { code: "en", nativeName: "English", complete: true },
  { code: "zh-CN", nativeName: "简体中文", complete: false },
  { code: "ru", nativeName: "Русский", complete: false },
  { code: "es", nativeName: "Español", complete: false },
  { code: "fr", nativeName: "Français", complete: false },
  { code: "de", nativeName: "Deutsch", complete: false },
] as const;

export const DEFAULT_LOCALE = "en";

export const LOCALE_COOKIE = "NEXT_LOCALE";

export function isSelectableLocale(code: string): boolean {
  return LOCALES.some((l) => l.code === code && l.complete);
}
