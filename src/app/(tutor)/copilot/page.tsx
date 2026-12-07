import { notFound } from "next/navigation";
import Link from "next/link";
import { CopilotChat } from "@/components/copilot/CopilotChat";
import { requireSession } from "@/lib/auth";
import { listCopilotConversations, listStudents } from "@/lib/store";
import { copilotOpenTo } from "@/lib/tutorList";

export const dynamic = "force-dynamic";

/**
 * The teaching copilot (F07-T02), for the tutors on COPILOT_TUTORS. Unset:
 * the page is not found, like any other closed pilot.
 *
 * The screen is server-rendered from the store; the send is one POST to
 * /api/copilot. A conversation id in the URL is only a conversation this
 * tutor owns and whose student is still one of theirs.
 */
export default async function CopilotPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const session = await requireSession();
  if (!(await copilotOpenTo(session.id))) notFound();

  const query = await searchParams;
  const students = await listStudents(session.id);

  // Two children with the same name are told apart in the picker by when they
  // were added; picking one is by id, so the copilot never has to guess.
  const nameCount = new Map<string, number>();
  for (const student of students) nameCount.set(student.name, (nameCount.get(student.name) ?? 0) + 1);
  const options = students.map((student) => ({
    id: student.id,
    name:
      (nameCount.get(student.name) ?? 0) > 1
        ? `${student.name} (added ${student.createdAt.slice(0, 10)})`
        : student.name,
  }));

  const all = await listCopilotConversations(session.id);
  const conversations = all
    .filter((conversation) => students.some((student) => student.id === conversation.studentId))
    .map((conversation) => ({
      id: conversation.id,
      title: conversation.title,
      studentId: conversation.studentId,
      studentName:
        options.find((student) => student.id === conversation.studentId)?.name ?? "Student",
    }));

  const wantedConversation = typeof query.conversation === "string" ? query.conversation : undefined;
  const conversation = wantedConversation
    ? conversations.find((row) => row.id === wantedConversation)
    : undefined;
  // A conversation id that is not this tutor's, or is about an archived child,
  // is the same "not found" as one that never existed.
  if (wantedConversation && !conversation) notFound();

  const wantedStudent = typeof query.student === "string" ? query.student : undefined;
  if (wantedStudent && !students.some((student) => student.id === wantedStudent)) notFound();

  const studentId = conversation?.studentId ?? wantedStudent ?? students[0]?.id ?? "";
  const selected = all.find((row) => row.id === conversation?.id);

  if (!students.length) {
    return (
      <div className="stack-lg max-w-3xl">
        <header className="space-y-2">
          <h1 className="t-display">Copilot</h1>
          <p className="t-body t-muted">
            The copilot answers questions about one of your students. Add a student first.
          </p>
        </header>
        <Link href="/student/new" className="btn btn-primary">
          Add a student
        </Link>
      </div>
    );
  }

  return (
    <CopilotChat
      // A new conversation starts with fresh state.
      key={conversation?.id ?? `student-${studentId}`}
      students={options}
      studentId={studentId}
      conversations={conversations}
      conversationId={conversation?.id}
      messages={selected?.messages ?? []}
    />
  );
}
