import { NextResponse } from "next/server";
import { homeworkFor, lessonFor } from "@/lib/access";
import { LIMIT, readJson } from "@/lib/http";
import { usableFor } from "@/lib/resources";
import { cleanReadingInput, readingFrom } from "@/lib/sourceSteps";
import { getPlan, getResource, updateLesson } from "@/lib/store";
import { resourcesOpenTo } from "@/lib/tutorList";
import type { HomeworkReading } from "@/lib/types";

type Params = { params: Promise<{ id: string }> };

/** The lesson, for its own tutor with resources open. */
async function tutorLesson(id: string) {
  const found = await lessonFor(id);
  if (!found || found.session.role !== "tutor" || found.student.tutorId !== found.session.id) return null;
  return (await resourcesOpenTo(found.session.id)) ? found : null;
}

const NOT_FOUND = () => NextResponse.json({ error: "No such homework." }, { status: 404 });

/**
 * Set the homework's reading or watching task (D34): from a step of the
 * lesson's plan `{ stepId, note? }`, or from a resource `{ resourceId, part, note? }`.
 * An instruction only: nothing of the book or video is copied in.
 */
export async function PUT(request: Request, { params }: Params) {
  const { id } = await params;
  const found = await tutorLesson(id);
  if (!found?.lesson.homework) return NOT_FOUND();
  const body = await readJson<Record<string, unknown>>(request, LIMIT.small);
  if (body instanceof Response) return body;
  const input = cleanReadingInput(body);
  if (!input) return NextResponse.json({ error: "Check what to read or watch." }, { status: 400 });

  let reading: HomeworkReading | null = null;
  if (typeof body.stepId === "string") {
    const planId = found.lesson.planCard?.planId;
    const plan = planId ? await getPlan(planId) : null;
    const step = plan?.tutorId === found.session.id ? plan.sourceSteps?.find((s) => s.id === body.stepId) : undefined;
    const r = step ? await getResource(step.resourceId) : null;
    if (!plan || !step || !usableFor(r, plan)) return NextResponse.json({ error: "That step is not available for this lesson." }, { status: 400 });
    // The step's own note goes with it unless the tutor wrote one for this homework.
    reading = readingFrom(r, { part: step.part, note: input.note ?? step.note, stepId: step.id });
  } else if (typeof body.resourceId === "string") {
    const r = await getResource(body.resourceId);
    if (!usableFor(r, { tutorId: found.session.id, studentId: found.student.id })) {
      return NextResponse.json({ error: "That resource is not available for this child." }, { status: 400 });
    }
    if (!input.part) return NextResponse.json({ error: "Say which part: a chapter, pages or minutes." }, { status: 400 });
    reading = readingFrom(r, input);
  }
  if (!reading) return NextResponse.json({ error: "Choose a step or a resource." }, { status: 400 });

  const set = reading;
  const saved = await updateLesson(id, (l) => (l.homework ? { homework: { ...l.homework, reading: set } } : null));
  if (!saved?.homework) return NOT_FOUND();
  return NextResponse.json({ reading: saved.homework.reading });
}

/** Take the reading or watching task off the homework. */
export async function DELETE(_request: Request, { params }: Params) {
  const { id } = await params;
  const found = await tutorLesson(id);
  if (!found?.lesson.homework) return NOT_FOUND();
  await updateLesson(id, (l) => (l.homework ? { homework: { ...l.homework, reading: undefined } } : null));
  return NextResponse.json({ reading: null });
}

/**
 * Done or not, confirmed on its own (D34): `{ done: boolean, key? }`. The
 * child confirms on their own page; the tutor can confirm or undo it for them.
 * A parent's link cannot.
 */
export async function POST(request: Request, { params }: Params) {
  const { id } = await params;
  const body = await readJson<{ done?: unknown; key?: string }>(request, LIMIT.small);
  if (body instanceof Response) return body;
  if (typeof body.done !== "boolean") return NextResponse.json({ error: "Say done or not." }, { status: 400 });
  const found = await homeworkFor(id, typeof body.key === "string" ? body.key : null);
  if (!found || (found.viewer !== "child" && found.viewer !== "tutor") || !found.lesson.homework?.reading) return NOT_FOUND();
  // The child only confirms; undoing is the tutor's.
  if (found.viewer === "child" && !body.done) return NextResponse.json({ error: "Only your tutor can change this." }, { status: 403 });
  const by: HomeworkReading["doneBy"] = found.viewer === "tutor" ? "tutor" : "child";
  const done = body.done;
  const saved = await updateLesson(id, (l) => {
    const r = l.homework?.reading;
    if (!l.homework || !r) return null;
    const next: HomeworkReading = done ? { ...r, doneAt: r.doneAt ?? new Date().toISOString(), doneBy: r.doneBy ?? by } : { ...r, doneAt: undefined, doneBy: undefined };
    return { homework: { ...l.homework, reading: next } };
  });
  if (!saved?.homework?.reading) return NOT_FOUND();
  return NextResponse.json({ reading: saved.homework.reading });
}
