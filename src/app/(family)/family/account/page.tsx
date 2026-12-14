import { notFound } from "next/navigation";
import { FamilySignOut } from "@/components/FamilySignOut";
import { requireFamily } from "@/lib/auth";
import { lessonTimesText } from "@/lib/lessonTimes";
import { hasParent } from "@/lib/profile";
import { getStudent, getTutor } from "@/lib/store";

export const dynamic = "force-dynamic";

export const metadata = { title: "Family account" };

/**
 * The family account (UI/UX V2, prototype 25): who signs in, which child, the
 * tutor and their usual lesson time, how the weekly note arrives, and the
 * way out. Read-only: the tutor changes the sign-in and the times.
 */
export default async function FamilyAccount() {
  const session = await requireFamily();
  const student = await getStudent(session.id);
  if (!student) notFound();
  const tutor = await getTutor(student.tutorId);
  const parent = hasParent(student);
  const first = student.name.trim().split(/\s+/)[0] || student.name;
  const when = student.lessonTimes ? lessonTimesText(student.lessonTimes) : "";

  return (
    <div className="stack">
      <header className="stack-sm">
        <h1 className="t-display">{parent ? "Family account" : "Your account"}</h1>
        <p className="t-body t-muted">{parent ? `One sign-in for ${first} and for you.` : "Your sign-in and your lessons."}</p>
      </header>
      <div className="v2-fam-rows">
        {student.login && (
          <div>
            <span>
              <span className="block t-small t-muted">Signs in as</span>
              <b>{student.login.username}</b>
            </span>
          </div>
        )}
        <div>
          <span>
            <span className="block t-small t-muted">{parent ? "Child" : "Learner"}</span>
            <b>{student.name}</b>
          </span>
          {student.profile?.level && <span className="v2-fam-pill">{student.profile.level}</span>}
        </div>
        {tutor && (
          <div>
            <span>
              <span className="block t-small t-muted">Tutor</span>
              <b>{tutor.name}</b>
            </span>
            {when && <span className="t-small t-muted text-right">{when}</span>}
          </div>
        )}
      </div>
      {parent && (
        <section className="card card-pad stack-sm">
          <h2 className="t-title">Weekly notes</h2>
          <p className="t-small t-muted">
            Once a week, on the Parent tab. {tutor?.name ?? "The tutor"} reads and approves every note first. Nothing is
            emailed &mdash; the note lives on that page.
          </p>
        </section>
      )}
      <section className="card card-pad stack-sm">
        <h2 className="t-title">Keep it one tap away</h2>
        <p className="t-small t-muted">
          On your phone: Share &rarr; Add to Home Screen. It opens straight on {parent ? `${first}'s` : "your"} page.
        </p>
      </section>
      <p className="t-small t-muted">Forgot the password? Ask {tutor?.name ?? "your tutor"} to reset it.</p>
      <FamilySignOut />
    </div>
  );
}
