import Link from "next/link";
import { tabHref } from "@/lib/studentPage";
import type { Student } from "@/lib/types";

/**
 * What to do with a student just added (UI/UX V2, Add student): prepare the
 * first lesson, make a learning plan where plans are open, and connect the
 * family - which lives in Settings, outside the Add student form. Shown until
 * the first lesson exists, then the lessons speak for themselves.
 */
export function FirstSteps({ student, plans }: { student: Student; plans: boolean }) {
  const first = student.name.split(/\s+/)[0];
  return (
    <section className="card card-pad space-y-3" aria-labelledby="first-steps">
      <h2 id="first-steps" className="t-subtitle font-semibold">
        Getting started with {first}
      </h2>
      <div className="v2-first-steps">
        <Link href={`/lesson/new?student=${encodeURIComponent(student.id)}`} className="btn btn-primary">
          Prepare the first lesson
        </Link>
        {plans && (
          <Link href="/plans" className="btn btn-quiet">
            Create a learning plan
          </Link>
        )}
        {!student.login && (
          <Link href={`${tabHref(student.id, "settings")}#settings-family`} className="btn btn-ghost">
            Connect the family
          </Link>
        )}
      </div>
    </section>
  );
}
