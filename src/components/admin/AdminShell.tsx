"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useState } from "react";
import type { AdminDestination } from "@/lib/adminView";

const svg = (path: React.ReactNode) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    {path}
  </svg>
);

/** One icon per Admin destination (screen 26 requirement 1), href-keyed so a reordered list still matches. */
const NAV_ICONS: Record<string, React.ReactNode> = {
  "/admin": svg(<><circle cx="9" cy="8" r="3.5" /><path d="M2.5 20c.8-3.5 3.4-5.5 6.5-5.5s5.7 2 6.5 5.5" /><path d="M16 4.6a3.5 3.5 0 0 1 0 6.8M18 14.8c1.9.7 3.1 2.6 3.5 5.2" /></>),
  "/admin/learning": svg(<><path d="M4 4.5A1.5 1.5 0 0 1 5.5 3H19v15H5.5A1.5 1.5 0 0 0 4 19.5z" /><path d="M4 19.5A1.5 1.5 0 0 0 5.5 21H19v-3" /></>),
  "/admin/usage": svg(<><rect x="3" y="3" width="18" height="18" rx="2" /><path d="M3 9h18M9 21V9" /></>),
  "/admin/partnerships": svg(<><path d="m11 13 2-2 4 4" /><path d="M7 12 3.5 8.5a2 2 0 0 1 0-3l1-1a2 2 0 0 1 3 0L11 8" /><path d="m13 8 3.5-3.5a2 2 0 0 1 3 0l1 1a2 2 0 0 1 0 3L17 12l-2.5 2.5a2 2 0 0 1-3 0L8 11" /></>),
  "/admin/billing": svg(<><rect x="2.5" y="5" width="19" height="14" rx="2" /><path d="M2.5 10h19" /><path d="M6 15h4" /></>),
};
const OUT_ICON = svg(<><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" /><path d="m16 17 5-5-5-5M21 12H9" /></>);

/** Which destination a path belongs to: Tutors and agencies also covers its detail subpages, the rest their whole subtree. */
function isCurrent(pathname: string, href: string): boolean {
  if (href === "/admin") {
    return pathname === "/admin" || pathname.startsWith("/admin/tutors") || pathname.startsWith("/admin/agencies");
  }
  return pathname === href || pathname.startsWith(`${href}/`);
}

/**
 * The Admin workspace frame (UI/UX V2 visual refresh, Dec 2026): a persistent
 * left sidebar with the five Admin destinations on a computer, collapsing to
 * a horizontal strip on a phone (the same `.v2-shell` pattern as TutorShell).
 * Superadmin only - the layout above this already calls requireAdmin().
 */
export function AdminShell({
  name,
  destinations,
  children,
}: {
  name: string;
  /** The five Admin destinations (screen 26 requirement 1), computed server-side. */
  destinations: AdminDestination[];
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const [leaving, setLeaving] = useState(false);

  async function signOut() {
    setLeaving(true);
    await fetch("/api/auth", { method: "DELETE" });
    router.push("/login");
    router.refresh();
  }

  return (
    <div className="ui-v2 v2-shell">
      <aside className="v2-side" aria-label="Main">
        <Link href="/admin" className="v2-brand" aria-label="Aloudli home">
          {/* eslint-disable-next-line @next/next/no-img-element -- a small static logo; next/image adds nothing here */}
          <img src="/brand/logo.png" alt="Aloudli" />
          <span className="t-eyebrow v2-admin-eyebrow">Administration</span>
        </Link>
        <nav className="v2-nav" aria-label="Admin">
          {destinations.map((item) => (
            <Link key={item.href} href={item.href} aria-current={isCurrent(pathname, item.href) ? "page" : undefined}>
              {NAV_ICONS[item.href]}
              <span>{item.label}</span>
            </Link>
          ))}
        </nav>
        <div className="v2-foot">
          <div className="v2-admin-me" title={`Signed in as ${name}`}>
            {name}
          </div>
          <nav className="v2-nav" aria-label="Account">
            <button type="button" onClick={() => void signOut()} disabled={leaving}>
              {OUT_ICON}
              <span>{leaving ? "Signing out…" : "Sign out"}</span>
            </button>
          </nav>
        </div>
      </aside>
      <div className="v2-main">
        <header className="v2-topbar">
          <Link href="/admin" className="v2-mobile-brand" aria-label="Aloudli home">
            {/* eslint-disable-next-line @next/next/no-img-element -- same static logo */}
            <img src="/brand/logo.png" alt="Aloudli" />
          </Link>
        </header>
        <main className="v2-content">{children}</main>
      </div>
    </div>
  );
}
