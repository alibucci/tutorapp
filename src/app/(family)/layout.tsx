import Link from "next/link";
import { FaceIcon } from "@/components/ui";
import { faceOf } from "@/lib/avatarLook";
import { studentPhotosOpenTo } from "@/lib/tutorList";
import { FamilyTabs } from "@/components/FamilyTabs";
import { kidFont } from "@/lib/fonts";
import { requireFamily } from "@/lib/auth";
import { hasParent } from "@/lib/profile";
import { getStudent } from "@/lib/store";
import type { Metadata } from "next";

/** A family's own pages are not for search engines (F15-T04). */
export const metadata: Metadata = {
  title: "aloudli",
  robots: { index: false, follow: false },
  referrer: "same-origin",
};

/**
 * A family signed in: the child and the parent share the sign-in, so the top
 * of every page offers both of their pages, plus a way out. Same comfortable
 * reading density as the private links.
 */
export default async function FamilyLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const session = await requireFamily();
  const student = await getStudent(session.id);

  return (
    <div className={`ui-fam ${kidFont.variable}`}>
      <div className="v2-fam-wrap">
        <header className="v2-fam-head">
          <Link href="/me" aria-label="Home">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/brand/mark.png" alt="Aloudli" />
          </Link>
          <FamilyTabs studentName={student?.name ?? "Student"} parent={student ? hasParent(student) : true} />
          <Link href="/family/account" className="v2-fam-me-link" aria-label="Family account" title="Family account">
            <FaceIcon face={faceOf("student", student, student ? await studentPhotosOpenTo(student.tutorId) : false)} className="v2-fam-me" />
          </Link>
        </header>
        <main data-density="comfortable" className="flex-1">
          {children}
        </main>
      </div>
    </div>
  );
}
