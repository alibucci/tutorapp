import { LIMIT, readJson } from "@/lib/http";
import { NextResponse } from "next/server";
import { lessonFor } from "@/lib/access";
import { NAME_STAND_IN, maskNameDeep, unmaskNameDeep } from "@/lib/redact";
import { TRANSCRIPT_CLEARED } from "@/lib/retention";
import { updateLesson, updateStudent } from "@/lib/store";
import { applySkillChanges, proposeSkillChanges } from "@/lib/skills";
import type { SkillChange } from "@/lib/types";
import { withUsage } from "@/lib/usage";

type Params = { params: Promise<{ id: string }> };

/** Ask the model what this lesson changes. Writes nothing. */
export async function POST(_request: Request, { params }: Params) {
  const { id } = await params;
  const found = await lessonFor(id);
  if (!found) {
    return NextResponse.json({ error: "No such lesson." }, { status: 404 });
  }
  const { lesson, student } = found;
  if (!lesson.summary) {
    return NextResponse.json(
      { error: "Generate the lesson summary first." },
      { status: 400 },
    );
  }
  if (lesson.transcriptClearedAt) {
    return NextResponse.json({ error: TRANSCRIPT_CLEARED }, { status: 409 });
  }

  try {
    // Proposals are for the tutor: the model reads the lesson without the
    // child's name, and the name is put back in what it proposes (redact.ts).
    const masked = {
      ...student,
      name: NAME_STAND_IN,
      skills: maskNameDeep(student.skills, student.name),
    };
    const changes = await withUsage(
      { purpose: "skills", lessonId: lesson.id, studentId: student.id, tutorId: student.tutorId },
      () => proposeSkillChanges(maskNameDeep(lesson, student.name), masked),
    );
    return NextResponse.json({ changes: unmaskNameDeep(changes, student.name) });
  } catch (e) {
    const message = e instanceof Error ? e.message : "Could not read the lesson.";
    return NextResponse.json({ error: message }, { status: 502 });
  }
}

/** The tutor accepted a set of changes - this is what reaches the student. */
export async function PUT(request: Request, { params }: Params) {
  const { id } = await params;
  const found = await lessonFor(id);
  if (!found) {
    return NextResponse.json({ error: "No such lesson." }, { status: 404 });
  }
  const { lesson, student } = found;

  const parsed = await readJson<{ changes: SkillChange[] }>(request, LIMIT.medium);
  if (parsed instanceof Response) return parsed;
  const { changes } = parsed;
  // Under the student's lock: homework results write to the same skills.
  const saved = await updateStudent(student.id, (current) => ({
    skills: applySkillChanges(current.skills, changes ?? [], lesson.id),
  }));
  const skills = saved?.skills ?? [];
  await updateLesson(lesson.id, { skillsAppliedAt: new Date().toISOString() });

  return NextResponse.json({ skills });
}
