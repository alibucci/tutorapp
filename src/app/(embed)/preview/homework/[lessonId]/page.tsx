import { notFound } from "next/navigation";
import { QuestPage } from "@/components/QuestPage";
import { lessonFor } from "@/lib/access";

export const dynamic = "force-dynamic";

/**
 * The homework as the child sees it, for the tutor's review page to show in
 * a frame (FF-013). Only the lesson's own tutor (lessonFor): the child and
 * the parent use their own pages. Nothing answered here is saved - the game
 * runs as a preview, and the server refuses a tutor's answers and scores.
 */
export default async function HomeworkPreview({ params }: { params: Promise<{ lessonId: string }> }) {
  const { lessonId } = await params;
  const found = await lessonFor(lessonId);
  if (!found) notFound();
  return <QuestPage lessonId={lessonId} backHref={`/lesson/${lessonId}/review`} embedded />;
}
