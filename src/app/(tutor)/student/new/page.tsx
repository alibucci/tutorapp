import { AddStudentForm } from "@/components/AddStudentForm";
import { HelpLink } from "@/components/HelpLink";
import { requireSession } from "@/lib/auth";
import { listStudents } from "@/lib/store";

export const metadata = { title: "Add student" };

/** F17-T05: its own session door, not only the tutor layout's. */
export default async function NewStudentPage() {
  const session = await requireSession();
  // Names only, for the same-name warning.
  const existingNames = (await listStudents(session.id)).map((s) => s.name);
  return (
    <div className="stack-lg v2-narrow">
      <header className="flex items-start justify-between gap-3">
        <div>
          <h1 className="t-display">Add a student</h1>
          <p className="t-body t-muted mt-2">
            Only the name is needed. Everything else can wait - fill it in on their page when you know it.
          </p>
        </div>
        <HelpLink topicId="T1" />
      </header>
      <AddStudentForm existingNames={existingNames} />
    </div>
  );
}
