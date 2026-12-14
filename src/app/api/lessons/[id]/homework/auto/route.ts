import { NextResponse } from "next/server";
import { lessonFor } from "@/lib/access";
import { attendanceHolds } from "@/lib/attendance";
import { runAutoHomework } from "@/lib/autoHomework";
import { LIMIT, readJson } from "@/lib/http";
import { updateLesson } from "@/lib/store";

type Params = { params: Promise<{ id: string }> };

/**
 * Make and send this lesson's homework now, if it has not gone yet: the
 * review page joins the server's own run, or tries again after a failure.
 *
 * `{ release: true }` is the tutor's own "Assign <name>'s homework" tap on a
 * child held for being marked absent (founder decision, 14 Dec 2026): it
 * lifts the hold, keeping the record that there was one, and runs the same
 * pipeline. Without it a held lesson is left as it is - the page opening is
 * not the tutor deciding.
 */
export async function POST(request: Request, { params }: Params) {
  const { id } = await params;
  const found = await lessonFor(id);
  if (!found) {
    return NextResponse.json({ error: "No such lesson." }, { status: 404 });
  }
  const body = await readJson<{ release?: unknown }>(request, LIMIT.small);
  if (body instanceof Response) return body;
  if (body.release === true && attendanceHolds(found.lesson)) {
    const releasedAt = new Date().toISOString();
    await updateLesson(id, (current) =>
      current.attendanceHeld && !current.attendanceHeld.releasedAt && !current.homework?.sentAt
        ? { attendanceHeld: { ...current.attendanceHeld, releasedAt } }
        : null,
    );
  }
  const result = await runAutoHomework(id);
  if (!result.ok) {
    return NextResponse.json({ error: result.error }, { status: result.status });
  }
  return NextResponse.json(result.value ?? null);
}
