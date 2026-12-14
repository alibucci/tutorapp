"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useState } from "react";
import { StudentFinder, type FinderStudent } from "@/components/StudentFinder";
import { FaceIcon } from "@/components/ui";
import type { Face } from "@/lib/avatarLook";

/** `also`: other subtrees this item stands for, so it stays current there. */
type Item = { href: string; label: string; icon: React.ReactNode; also?: string[] };

const svg = (path: React.ReactNode) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    {path}
  </svg>
);

const ICONS = {
  home: svg(<path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z" />),
  plans: svg(<><path d="m12 3 9 5-9 5-9-5 9-5z" /><path d="m3 13 9 5 9-5" /></>),
  groups: svg(<><circle cx="9" cy="8" r="3.5" /><path d="M2.5 20c.8-3.5 3.4-5.5 6.5-5.5s5.7 2 6.5 5.5" /><path d="M16 4.6a3.5 3.5 0 0 1 0 6.8M18 14.8c1.9.7 3.1 2.6 3.5 5.2" /></>),
  library: svg(<><path d="M4 4.5A1.5 1.5 0 0 1 5.5 3H19v15H5.5A1.5 1.5 0 0 0 4 19.5z" /><path d="M4 19.5A1.5 1.5 0 0 0 5.5 21H19v-3" /></>),
  resources: svg(<path d="M3 6.5A1.5 1.5 0 0 1 4.5 5H9l2 2.5h8.5A1.5 1.5 0 0 1 21 9v9.5a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 18.5z" />),
  copilot: svg(<path d="M12 3c.6 4.6 2.4 6.4 7 7-4.6.6-6.4 2.4-7 7-.6-4.6-2.4-6.4-7-7 4.6-.6 6.4-2.4 7-7z" />),
  agency: svg(<><rect x="4" y="3" width="16" height="18" rx="1.5" /><path d="M9 7h1M14 7h1M9 11h1M14 11h1M10 21v-4h4v4" /></>),
  settings: svg(<><circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" /></>),
  help: svg(<><circle cx="12" cy="12" r="9" /><path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .8-1 1.5V14M12 17.2v.1" /></>),
  out: svg(<><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" /><path d="m16 17 5-5-5-5M21 12H9" /></>),
  plus: svg(<path d="M12 5v14M5 12h14" />),
};

/** Which item a path belongs to: Home only for "/", the others for their whole subtree. */
function isCurrent(pathname: string, href: string): boolean {
  if (href === "/") return pathname === "/";
  return pathname === href || pathname.startsWith(`${href}/`);
}

/**
 * The tutor's workspace frame (UI/UX V2): the sidebar with every place this
 * tutor may open, a top bar with Find a student and New lesson, and the page.
 * Which places show is decided on the server (feature flags, agency role);
 * this only draws them.
 */
export function TutorShell({
  name,
  face,
  open,
  students,
  children,
}: {
  name: string;
  /** The tutor's own drawn face or photo (FF-014); initials without one. */
  face: Face;
  open: { plans: boolean; resources: boolean; copilot: boolean; agency: boolean };
  students: FinderStudent[];
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const [leaving, setLeaving] = useState(false);

  const teaching: Item[] = [
    { href: "/", label: "Home", icon: ICONS.home },
    ...(open.plans
      ? [
          { href: "/plans", label: "Learning plans", icon: ICONS.plans },
          { href: "/groups", label: "Groups", icon: ICONS.groups },
          // One Resources place with Teaching resources and Lesson library as
          // its tabs (FF-010); the library keeps its own entry only for a
          // tutor without resources, who would otherwise lose it.
          ...(open.resources ? [] : [{ href: "/library", label: "Lesson library", icon: ICONS.library }]),
        ]
      : []),
    ...(open.resources
      ? [{ href: "/resources", label: "Resources", icon: ICONS.resources, also: open.plans ? ["/library"] : [] }]
      : []),
  ];
  const extra: Item[] = [
    ...(open.copilot ? [{ href: "/copilot", label: "Aloudli Copilot", icon: ICONS.copilot }] : []),
    ...(open.agency ? [{ href: "/agency", label: "Agency", icon: ICONS.agency }] : []),
  ];
  const foot: Item[] = [
    { href: "/account", label: "Settings", icon: ICONS.settings },
    { href: "/help", label: "Help", icon: ICONS.help },
  ];

  const link = (item: Item) => (
    <Link key={item.href} href={item.href} aria-current={[item.href, ...(item.also ?? [])].some((h) => isCurrent(pathname, h)) ? "page" : undefined}>
      {item.icon}
      <span>{item.label}</span>
    </Link>
  );

  async function signOut() {
    setLeaving(true);
    await fetch("/api/auth", { method: "DELETE" });
    router.push("/login");
    router.refresh();
  }

  return (
    <div className="ui-v2 v2-shell">
      <aside className="v2-side" aria-label="Main">
        <Link href="/" className="v2-brand" aria-label="Aloudli home">
          {/* eslint-disable-next-line @next/next/no-img-element -- a small static logo; next/image adds nothing here */}
          <img src="/brand/logo.png" alt="Aloudli" />
        </Link>
        <nav className="v2-nav" aria-label="Teaching">
          {teaching.map(link)}
          {extra.length > 0 && <div className="v2-sep" aria-hidden />}
          {extra.map(link)}
        </nav>
        <nav className="v2-nav v2-foot" aria-label="Account">
          {foot.map(link)}
          <button type="button" onClick={() => void signOut()} disabled={leaving}>
            {ICONS.out}
            <span>{leaving ? "Signing out…" : "Sign out"}</span>
          </button>
        </nav>
      </aside>
      <div className="v2-main">
        <header className="v2-topbar">
          <Link href="/" className="v2-mobile-brand" aria-label="Aloudli home">
            {/* eslint-disable-next-line @next/next/no-img-element -- same static logo */}
            <img src="/brand/logo.png" alt="Aloudli" />
          </Link>
          <StudentFinder students={students} />
          <Link href="/lesson/new" className="btn btn-primary btn-sm rounded-full v2-new">
            {ICONS.plus}
            New lesson
          </Link>
          <Link href="/account" className="v2-me-link" aria-label={`Your account: ${name}`} title="Settings">
            <FaceIcon face={face} className="v2-me" />
          </Link>
        </header>
        <main className="v2-content">{children}</main>
      </div>
    </div>
  );
}
