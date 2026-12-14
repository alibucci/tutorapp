import { notFound } from "next/navigation";
import Link from "next/link";
import { CopilotChat } from "@/components/copilot/CopilotChat";
import type { Session } from "@/lib/auth";
import { pendingCopilotProposal, proposalView } from "@/lib/copilot/approval";
import { copilotPlanFor } from "@/lib/copilot/context";
import { buildIntelligenceBrief } from "@/lib/copilot/intelligence";
import { todayCard } from "@/lib/plans";
import { listCopilotConversations, listLessons, listStudents } from "@/lib/store";
import { copilotIntelligenceOpenTo, copilotOpenTo, plansOpenTo } from "@/lib/tutorList";

/**
 * The teaching copilot's screen (F07-T02/T03), for the full page and the side
 * panel alike. The teaching copilot, for the tutors on COPILOT_TUTORS. Unset:
 * the page is not found, like any other closed pilot.
 *
 * The screen is server-rendered from the store; the send is one POST to
 * /api/copilot. A conversation id in the URL is only a conversation this
 * tutor owns and whose student is still one of theirs.
 *
 * When the lesson-plan pilot is open too, the page also has the child's plan:
 * the lessons an edit can be about, the next one planned as the default, and
 * any proposal the copilot prepared and the tutor has not decided on yet
 * (F07-T05: the stored approval, not a separate draft).
 */
export async function CopilotScreen({
  session,
  query,
  base,
}: {
  session: Session;
  query: { [key: string]: string | string[] | undefined };
  /** Where the copilot lives: the full page, or the side panel (UI/UX V2). */
  base: "/copilot" | "/copilot-panel";
}) {
  if (!(await copilotOpenTo(session.id))) notFound();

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
      ...(conversation.archivedAt && { archived: true }),
    }));

  const wantedConversation = typeof query.conversation === "string" ? query.conversation : undefined;
  const conversation = wantedConversation
    ? conversations.find((row) => row.id === wantedConversation)
    : undefined;
  // A conversation id that is not this tutor's, or is about an archived child,
  // is the same "not found" as one that never existed.
  if (wantedConversation && !conversation) notFound();

  const wantedStudent = typeof query.student === "string" ? query.student : undefined;
  // A shortcut's question, put in the box only: the tutor reads it and sends it themselves.
  const ask = typeof query.ask === "string" ? query.ask.trim().slice(0, 300) : "";
  if (wantedStudent && !students.some((student) => student.id === wantedStudent)) notFound();

  const studentId = conversation?.studentId ?? wantedStudent ?? students[0]?.id ?? "";
  const selected = all.find((row) => row.id === conversation?.id);

  // What the copilot may act on (F07-T03): the child's plan, which the
  // lesson-plan pilot owns, and its editable lessons. A Bible story or
  // Character Development card is rebuilt whole from its card, so it is not
  // offered here.
  const plan = await copilotPlanFor(session.id, studentId);
  const actionable = Boolean(plan) && (await plansOpenTo(session.id));
  const editable = plan ? plan.cards.filter((card) => !card.story && !card.character) : [];
  const lessons = editable.slice(0, 24).map((card) => ({
    id: card.id,
    topic: card.topic || "Untitled lesson",
    slides: card.materials?.slides.length ?? 0,
  }));
  const next = plan ? todayCard(plan) : undefined;
  const lessonId = editable.some((card) => card.id === next?.id) ? next!.id : editable[0]?.id;
  // A proposal the copilot prepared and the tutor has not decided on yet.
  const pending = plan ? pendingCopilotProposal(plan) : undefined;
  const draft = pending ? proposalView(pending) : undefined;
  // A schedule change this chat prepared and the tutor has not decided on (FF-001).
  const pendingSchedule = selected?.scheduleProposals?.findLast((p) => p.state === "pending");

  // F07-T04: the evidence panel is built from records only, with no model call
  // and nothing stored. It needs both pilots: the copilot's and learning's.
  const intelligenceOpen = await copilotIntelligenceOpenTo(session.id);
  const selectedStudent = students.find((student) => student.id === studentId);
  const intelligence =
    intelligenceOpen && selectedStudent
      ? await buildIntelligenceBrief({
          student: selectedStudent,
          plan,
          lessons: await listLessons(studentId),
        })
      : undefined;

  if (!students.length) {
    return (
      <div className="stack-lg max-w-3xl">
        <header className="space-y-2">
          <h1 className="t-display">Copilot</h1>
          <p className="t-body t-muted">
            The copilot answers questions about one of your students. Add a student first.
          </p>
        </header>
        <Link href="/student/new" className="btn btn-primary" target={base === "/copilot-panel" ? "_top" : undefined}>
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
      lessons={actionable ? lessons : []}
      {...(actionable && lessonId && { lessonId })}
      actionable={actionable}
      {...(draft && { initialProposal: draft })}
      {...(pendingSchedule && { initialSchedule: pendingSchedule })}
      {...(ask && { initialQuestion: ask })}
      {...(intelligence && { intelligence })}
      intelligenceOpen={intelligenceOpen}
      base={base}
    />
  );
}
