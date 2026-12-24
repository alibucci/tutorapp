"use client";

import { useLocale, useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { LOCALES } from "@/i18n/locales";

/**
 * The language dropdown (multilingual epic, foundation PR): native-language
 * names, keyboard accessible (a native <select>), and never offers a locale
 * with no finished catalog - the epic's own rule against advertising an
 * incomplete one as supported. A locale still being built shows disabled,
 * so the switch is visibly ready for the next PR's work without pretending
 * it is done.
 */
export function LanguageSwitcher() {
  const locale = useLocale();
  const t = useTranslations("LanguageSwitcher");
  const router = useRouter();
  const [busy, setBusy] = useState(false);

  async function choose(code: string) {
    if (code === locale || busy) return;
    setBusy(true);
    await fetch("/api/preferences/locale", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ locale: code }),
    });
    router.refresh();
    setBusy(false);
  }

  return (
    <label className="inline-flex items-center gap-2 t-small">
      <span className="sr-only">{t("label")}</span>
      <select
        value={locale}
        onChange={(e) => choose(e.target.value)}
        disabled={busy}
        aria-label={t("label")}
        className="field w-auto py-1"
      >
        {LOCALES.map((l) => (
          <option key={l.code} value={l.code} disabled={!l.complete}>
            {l.complete ? l.nativeName : t("comingSoon", { language: l.nativeName })}
          </option>
        ))}
      </select>
    </label>
  );
}
