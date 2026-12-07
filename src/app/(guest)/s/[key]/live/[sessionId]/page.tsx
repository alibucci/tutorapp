import { notFound } from "next/navigation";
import { LiveStudent } from "@/components/LiveStudent";
import { isOpen } from "@/lib/liveSession";
import { childChecksOf, getLiveSession, studentInLesson } from "@/lib/liveSessions";
import { getLesson, getPlan, getStudentByKey } from "@/lib/store";

export const dynamic = "force-dynamic";
export const metadata = { title: "Live lesson" };

/**
 * The child's live lesson page (F05-T03), reached from their own private
 * link: `/s/<key>/live/<sessionId>`. The key is the identity, the code they
 * type is the session's password, and only the one check the tutor put in
 * front of the class is drawn - with no answers in the page. A tutor-device
 * session has no student page to join.
 */
export default async function LiveLessonPage({
  params,
}: {
  params: Promise<{ key: string; sessionId: string }>;
}) {
  const { key, sessionId } = await params;
  const session = await getLiveSession(sessionId);
  if (!session) notFound();
  const student = await getStudentByKey("studentKey", key);
  if (!student) notFound();
  const lesson = await getLesson(session.lessonId);
  if (!lesson || !studentInLesson(lesson, student.id)) notFound();

  // Tutor-device mode has no child device in the room: the lesson is run on
  // the tutor's screen, so this page says so instead of offering a join form.
  if (session.mode === "tutor_device") {
    return <p className="card card-pad t-body">This lesson runs on your tutor&apos;s device.</p>;
  }

  const plan = lesson.planCard ? await getPlan(lesson.planCard.planId) : null;
  const card = plan?.cards.find((c) => c.id === lesson.planCard?.cardId);
  return (
    <LiveStudent
      sessionId={sessionId}
      linkKey={key}
      checks={card ? childChecksOf(card) : []}
      initiallyOpen={isOpen(session)}
    />
  );
}
