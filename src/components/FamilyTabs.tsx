"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

/** Child and parent share one sign-in; this is how each finds their page. */
export function FamilyTabs({
  studentName,
  parent = true,
}: {
  studentName: string;
  /** False for an adult learner, who signs in for themselves. */
  parent?: boolean;
}) {
  const path = usePathname();
  const tabs = [
    { href: "/me", label: studentName.trim().split(/\s+/)[0] || studentName, on: path.startsWith("/me") },
    ...(parent ? [{ href: "/family", label: "Parent", on: path === "/family" }] : []),
  ];
  return (
    <nav aria-label="Pages" className="v2-fam-tabs">
      {tabs.map((tab) => (
        <Link
          key={tab.href}
          href={tab.href}
          aria-current={tab.on ? "page" : undefined}
        >
          {tab.label}
        </Link>
      ))}
    </nav>
  );
}
