import { kidFont } from "@/lib/fonts";
import type { Metadata } from "next";

/**
 * A private link is the key to one child's page (F15-T04): search engines are
 * asked not to keep it, and the address is never sent to another site as a
 * referrer - only the site's own pages see where a request came from.
 */
export const metadata: Metadata = {
  title: "Tutor",
  robots: { index: false, follow: false },
  referrer: "same-origin",
};

/**
 * Students and parents.
 *
 * Comfortable density: a family reads one page, once, usually on a phone. No
 * navigation on purpose - a link grants one page and there is nowhere else to
 * go, so a nav bar would only offer dead ends.
 */
export default function GuestLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <div className={`ui-fam ${kidFont.variable}`}>
      <div className="v2-fam-wrap">
        <header className="v2-fam-head">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/brand/mark.png" alt="Aloudli" />
        </header>
        <main data-density="comfortable" className="flex-1">
          {children}
        </main>
      </div>
    </div>
  );
}
