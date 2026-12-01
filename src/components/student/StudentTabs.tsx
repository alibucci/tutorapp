import Link from "next/link";
import { STUDENT_TABS, tabHref, type StudentTab } from "@/lib/studentPage";

/**
 * The student page's four sections as links, not client-side tabs: each has
 * its own address (?tab=learning), the back button walks between them, and
 * only the open section's data is read on the server.
 */
export function StudentTabs({ studentId, current }: { studentId: string; current: StudentTab }) {
  return (
    <nav aria-label="Student sections" className="segmented segmented-fill">
      {STUDENT_TABS.map((t) => (
        <Link key={t.id} href={tabHref(studentId, t.id)} aria-current={t.id === current ? "page" : undefined}>
          {t.label}
        </Link>
      ))}
    </nav>
  );
}
