import { tutorLine } from "@/lib/billingService";

/** The tutor's line about a pilot learner's trial (E2): what is coming, on the learner's page. */
export async function TutorBillingNote({ studentId }: { studentId: string }) {
  const note = await tutorLine(studentId);
  if (!note) return null;
  return (
    <p className={note.tone === "warn" ? "note note-warn" : "note"} role="status">
      {note.text}
    </p>
  );
}
