"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { searchHelp, type HelpEntry } from "@/lib/help";

/** The Help Center's search: titles, steps and tips of what this tutor can see. */
export function HelpSearch({ entries }: { entries: HelpEntry[] }) {
  const t = useTranslations("HelpSearch");
  const [query, setQuery] = useState("");
  const hits = searchHelp(entries, query);
  const typed = query.trim().length > 1;
  return (
    <div className="space-y-3">
      <input
        type="search"
        className="field v2-help-search"
        placeholder={t("placeholder")}
        aria-label={t("ariaLabel")}
        value={query}
        onChange={(e) => setQuery(e.target.value)}
      />
      {typed &&
        (hits.length ? (
          <ul className="card rows" aria-label={t("resultsAriaLabel")}>
            {hits.slice(0, 12).map((e) => (
              <li key={e.href}>
                <Link
                  href={e.href}
                  className="row row-link py-3"
                  // A chapter of the whole-cycle film sits in the folded steps: open them first.
                  onClick={() => e.href.startsWith("/help#") && document.getElementById("core-steps")?.setAttribute("open", "")}
                >
                  <span className="min-w-0 flex-1">
                    <span className="block font-medium">{e.title}</span>
                    <span className="block t-caption t-muted">{e.where}</span>
                  </span>
                  <span aria-hidden className="t-muted">→</span>
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <p className="note note-quiet">{t("noResults", { query: query.trim() })}</p>
        ))}
    </div>
  );
}
