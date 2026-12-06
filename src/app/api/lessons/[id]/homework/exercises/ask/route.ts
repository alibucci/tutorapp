import { NextResponse } from "next/server";
import { lessonFor } from "@/lib/access";
import { ExerciseAskIn, askForGame } from "@/lib/exerciseAsk";
import { editBlocked } from "@/lib/exerciseEdit";
import { LIMIT, readJson } from "@/lib/http";
import { withUsage } from "@/lib/usage";

type Params = { params: Promise<{ id: string }> };

/**
 * The AI's version of one game, from the tutor's own words (F11-T04, D37).
 * Saves nothing: the tutor sees it in the edit form and keeps it with "Save
 * the game", which checks it again under the lesson's lock.
 */
export async function POST(request: Request, { params }: Params) {
  const { id } = await params;
  const found = await lessonFor(id);
  if (!found) return NextResponse.json({ error: "No such lesson." }, { status: 404 });
  const body = await readJson(request, LIMIT.small);
  if (body instanceof Response) return body;
  const parsed = ExerciseAskIn.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Say what to change, in a few words (up to 300 characters)." }, { status: 400 });
  }
  const blocked = editBlocked(found.lesson);
  if (blocked) return NextResponse.json({ error: blocked }, { status: 409 });
  const game = found.lesson.homework?.exercises?.[parsed.data.index];
  if (!game) return NextResponse.json({ error: "That game is no longer there." }, { status: 409 });

  const usage = {
    purpose: "regeneration",
    lessonId: id,
    studentId: found.student.id,
    tutorId: found.student.tutorId,
  } as const;
  try {
    const result = await withUsage(usage, () => askForGame(game, parsed.data.instruction, found.student));
    if ("error" in result) return NextResponse.json({ error: result.error }, { status: 502 });
    return NextResponse.json(result.draft);
  } catch (e) {
    console.error("[homework] ask", e);
    return NextResponse.json({ error: "The AI could not change it just now. Try again." }, { status: 502 });
  }
}
