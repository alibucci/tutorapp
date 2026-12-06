import { NextResponse } from "next/server";
import { lessonFor } from "@/lib/access";
import { autoHomeworkAfter } from "@/lib/autoHomework";
import { canSkipDebrief } from "@/lib/debrief";
import { updateLesson } from "@/lib/store";

type Params = { params: Promise<{ id: string }> };

/**
 * The tutor goes on without a debrief (F10-T03, LI-03: a missing debrief is
 * handled explicitly). The lesson says so, the summary is written from the
 * recording alone and says that too, and the homework follows as it would
 * after a debrief. With no recording there is nothing to write from: the
 * lesson is marked, and nothing is made. A debrief saved later clears it.
 */
export async function POST(_request: Request, { params }: Params) {
  const { id } = await params;
  const found = await lessonFor(id);
  if (!found) {
    return NextResponse.json({ error: "No such lesson." }, { status: 404 });
  }
  if (!canSkipDebrief(found.lesson)) {
    return NextResponse.json(
      { error: "This lesson has a debrief already, or it cannot go on without one." },
      { status: 409 },
    );
  }
  const lesson = await updateLesson(id, (current) =>
    canSkipDebrief(current) ? { debriefSkipped: { at: new Date().toISOString() } } : null,
  );
  if (!lesson?.debriefSkipped) {
    return NextResponse.json({ error: "This lesson changed in the meantime." }, { status: 409 });
  }
  if (lesson.transcript.length > 0) autoHomeworkAfter(id);
  return NextResponse.json(lesson);
}
