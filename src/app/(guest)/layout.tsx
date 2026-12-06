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
    <main
      data-density="comfortable"
      className="page page-narrow flex-1 py-10 sm:py-14"
    >
      {children}
    </main>
  );
}
