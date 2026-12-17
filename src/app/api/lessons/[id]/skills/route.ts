import { LIMIT, readJson } from "@/lib/http";
import { NextResponse } from "next/server";
import { failureStatus } from "@/lib/billingGuard";
import { lessonFor } from "@/lib/access";
import { NAME_STAND_IN, maskNameDeep, unmaskNameDeep } from "@/lib/redact";
import { TRANSCRIPT_CLEARED } from "@/lib/retention";
import { updateLesson, updateStudent } from "@/lib/store";
import { SkillChangesIn, UndoIn, actorName, applyMemoryWrite, tutorActor, type WriteResult } from "@/lib/memoryPolicy";
import { proposeSkillChanges } from "@/lib/skills";
import { levelCandidate, raiseSuggestions } from "@/lib/suggestions";
import { learningCoreOpenTo } from "@/lib/tutorList";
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
  // A group's shared lesson is filed under its first child only for access;
  // what it holds is nobody's until it is split per child (SI-10).
  if (lesson.kind === "group") {
    return NextResponse.json({ error: "A group lesson is reviewed per child, after the split." }, { status: 409 });
  }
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
    return NextResponse.json({ error: message }, { status: failureStatus(e) });
  }
}

/**
 * The tutor accepted a set of changes - this is what reaches the student.
 * The changes came from the model by way of the browser, so they are checked
 * to be skill changes and nothing else; the authority is the tutor's session.
 */
export async function PUT(request: Request, { params }: Params) {
  const { id } = await params;
  const found = await lessonFor(id);
  if (!found) {
    return NextResponse.json({ error: "No such lesson." }, { status: 404 });
  }
  const { lesson, student, session } = found;

  const raw = await readJson<unknown>(request, LIMIT.medium);
  if (raw instanceof Response) return raw;
  const parsed = SkillChangesIn.safeParse(raw);
  if (!parsed.success) return NextResponse.json({ error: "Check the changes." }, { status: 400 });
  // Suggestions are part of the learner's memory: the same tutors see them.
  const learning = await learningCoreOpenTo(student.tutorId);
  // Under the student's lock: homework results write to the same skills.
  let result: WriteResult | undefined;
  const saved = await updateStudent(student.id, (current) => {
    result = applyMemoryWrite(
      current,
      { kind: "lesson_changes", lessonId: lesson.id, changes: parsed.data.changes, lesson },
      tutorActor(session, "accepted"),
    );
    if (!result.patch || !learning) return result.patch;
    // The tutor's word just moved some skills: the level rule may now have
    // something to say. A suggestion only - it changes nothing by itself.
    const after = { ...current, ...result.patch };
    const candidate = levelCandidate(after);
    const suggestions = candidate && raiseSuggestions(after, [candidate]);
    return suggestions ? { ...result.patch, suggestions } : result.patch;
  });
  if (result?.outcome === "refused") return NextResponse.json({ error: result.reason }, { status: 403 });
  const skills = saved?.skills ?? [];
  if (result?.outcome === "applied") {
    await updateLesson(lesson.id, { skillsAppliedAt: new Date().toISOString(), skillsUndone: undefined });
  }

  return NextResponse.json({ skills });
}

/**
 * Take this lesson's accepted changes back: the lesson was with another
 * child, or should never have counted. Its observations are kept aside with
 * the reason, and what it set goes back where nobody has changed it since.
 */
export async function DELETE(request: Request, { params }: Params) {
  const { id } = await params;
  const found = await lessonFor(id);
  if (!found) {
    return NextResponse.json({ error: "No such lesson." }, { status: 404 });
  }
  const { lesson, student, session } = found;
  const raw = await readJson<unknown>(request, LIMIT.small);
  if (raw instanceof Response) return raw;
  const parsed = UndoIn.safeParse(raw);
  if (!parsed.success) return NextResponse.json({ error: "Say in a few words why." }, { status: 400 });

  let result: WriteResult | undefined;
  const saved = await updateStudent(student.id, (current) => {
    result = applyMemoryWrite(current, { kind: "lesson_undo", lessonId: lesson.id, reason: parsed.data.reason }, tutorActor(session));
    return result.patch;
  });
  if (result?.outcome === "refused") return NextResponse.json({ error: result.reason }, { status: 403 });
  // Cleared even when nothing was left to undo, so a half-finished undo can be finished.
  await updateLesson(lesson.id, {
    skillsAppliedAt: undefined,
    skillsUndone: { at: new Date().toISOString(), by: actorName(tutorActor(session)), reason: parsed.data.reason },
  });
  return NextResponse.json({ skills: saved?.skills ?? [] });
}
