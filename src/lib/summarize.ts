import { z } from "zod";
import { MODEL, MODEL_FAST, complete } from "./llm";
import { NAME_STAND_IN, maskNameDeep, unmaskNameDeep } from "./redact";
import type { ProfileSignal } from "./suggestions";
import type { Lesson, LessonSummary, Student } from "./types";
import { promptLabel, type DebriefConflict } from "./types";
import { hasDebrief } from "./debrief";

export { MODEL } from "./llm";

const Note = z.object({
  what: z.string(),
  evidence: z
    .string()
    .describe("A short quote or paraphrase from the lesson or debrief"),
});

const SummarySchema = z.object({
  covered: z.array(z.string()).describe("Topics and skills actually taught"),
  struggles: z.array(Note),
  improvements: z.array(Note),
  teachingSignals: z
    .array(
      z.object({
        correction: z
          .string()
          .describe("A correction the tutor made during the lesson"),
        concept: z.string().describe("The underlying concept it points at"),
      }),
    )
    .describe("Corrections the tutor made in the moment - the teaching signal"),
  whatMatters: z
    .string()
    .describe("The tutor's own judgement about what matters, in 1-2 sentences"),
  nextLesson: z.array(z.string()).describe("Concrete next steps"),
  homeworkFocus: z
    .string()
    .describe(
      "One short sentence to the learner, who reads it alone, taken from what they struggled with. To a child: the words a nine-year-old uses and no grammar words at all (no 'tense', 'verb', 'plural', 'past simple'), e.g. 'Tell me what you did yesterday: ate, swam, went.' To a teenager or adult: plain and direct, e.g. 'Link your words: \"a-cup-of\" not \"a. cup. of.\"' Empty string if nothing fits.",
    ),
  // Read in the same call as the rest, so suggestions cost no extra model
  // call. Never kept on the lesson: they become suggestions for the tutor to
  // accept or dismiss (suggestions.ts). Anything malformed is dropped whole
  // rather than failing the summary.
  profileSignals: z
    .array(
      z.object({
        kind: z.enum(["interest", "preference", "focus"]),
        value: z.string().describe("A few words: 'football', 'drawing before speaking', 'more speaking practice'"),
        said_by: z.enum(["tutor", "learner"]),
        evidence: z.string().describe("The words it rests on, quoted or closely paraphrased"),
      }),
    )
    .default([])
    .catch([])
    .describe(
      "Lasting things about the learner a tutor may want on their profile, ONLY where this lesson or debrief says so in words: an interest the learner showed ('interest'), how they like to learn ('preference'), or a change of focus the tutor asked for ('focus'). Never guessed, never a one-off mood, never health, feelings, family or anything personal. Usually an empty array.",
    ),
  // F10-T03 (LI-04): kept on the lesson apart from the summary, for the tutor
  // to check, so nothing that reads a summary passes them on. Malformed is
  // dropped whole rather than failing the summary.
  disagreements: z
    .array(
      z.object({
        what: z.string().describe("The point they disagree on, in a few words"),
        debrief: z.string().describe("What the debrief says about it, quoted or closely paraphrased"),
        lesson: z.string().describe("What the transcript shows instead, quoted or closely paraphrased"),
      }),
    )
    .default([])
    .catch([])
    .describe(
      "Where the debrief and the transcript say different things about the same point of THIS lesson: the debrief says something went well and the transcript shows it going wrong, or the debrief says a topic was covered and the transcript never reaches it. Each side in its own words; do not decide which is right. Only real contradictions about English and the lesson's content, never about the child's character or beliefs. Empty when they agree, when either says nothing on the point, or when there is no transcript or no debrief. Usually an empty array.",
    ),
});

const COMMON = `The debrief is the tutor's own short spoken reflection, recorded
straight after the lesson. It carries judgement the transcript cannot: where the
two disagree about what mattered, follow the debrief.

Quote or closely paraphrase real words for every evidence field. Never fabricate
evidence. An empty array is a correct answer when the source says nothing.

Where the debrief and the transcript contradict each other on a point, still
follow the debrief in the summary, and list the point under disagreements so the
tutor can check it.

When there is no debrief, everything comes from the transcript: write only
what it shows, and leave "whatMatters" to what the transcript itself makes
plain rather than standing in for the tutor's judgement.

This summary is for the tutor. Be direct and diagnostic.`;

const SYSTEM_TUTOR_ONLY = `You summarise one-to-one tutoring sessions.

Your input is TUTOR-ONLY audio: the transcript contains only what the tutor
said, so the student's turns are absent. Infer what the student did only from
what the tutor's words imply - corrections, restatements, praise,
re-explanations. Where the tutor's words do not support a conclusion, leave it
out rather than guessing.

${COMMON}`;

const SYSTEM_BOTH = `You summarise one-to-one tutoring sessions.

Both voices were recorded, so you have the student's own words. Lines are
labelled TUTOR and STUDENT; some are UNKNOWN because the labeller could not tell.

Use what the student actually said. When you report a misconception, quote the
student's own wording rather than the tutor's description of it - the wording is
the diagnosis. Where a line is UNKNOWN, do not attribute it to either person.

The labels come from a text-only pass over the transcript and are occasionally
wrong. If a line's label contradicts its obvious content, trust the content.

${COMMON}`;

/**
 * Shared by every model call that reads a lesson with a Character Development
 * card: the summary (below), the parent message and the skill proposals
 * (F09-T06 follow-up, H098) - anything that reads the lesson risks the same
 * trait judgement, not just the summary.
 */
export const CHARACTER_GUARD = `This lesson used a Character Development card - a values
story for English practice, not a grading topic (D28/D34). Never write a
judgement of the child's character, honesty, empathy, kindness or any other
trait - whether you think they showed it or lacked it. Write only about their
English: words used, how they retold the story, participation. If nothing
English-specific stood out, say so plainly in that field rather than filling
the gap with a trait judgement.`;

/** The system prompt for one lesson's summary - its own export so this choice is testable without a model call. */
export function summarySystem(lesson: Pick<Lesson, "kind" | "capture" | "planCard">): string {
  const base = lesson.kind === "intro" ? SYSTEM_INTRO : lesson.capture === "both" ? SYSTEM_BOTH : SYSTEM_TUTOR_ONLY;
  return lesson.planCard?.characterId ? `${base}\n\n${CHARACTER_GUARD}` : base;
}

export function formatMs(ms: number): string {
  const total = Math.floor(ms / 1000);
  const m = String(Math.floor(total / 60)).padStart(2, "0");
  const s = String(total % 60).padStart(2, "0");
  return `${m}:${s}`;
}

function speakerTag(seg: { speaker?: string }, student: Student): string {
  if (seg.speaker === "tutor") return "TUTOR";
  if (seg.speaker === "student") return student.name.toUpperCase();
  return "UNKNOWN";
}

const SYSTEM_INTRO = `You read a tutor's spoken notes about a child they have
not taught yet, and lay out what to work on.

There is no lesson here: the tutor is describing the child from a first
meeting, a trial, or what a parent told them. So:
- "covered" is what the child can already do, as far as the tutor can tell.
- "struggles" is what the tutor says the child finds hard. This is the most
  important field - the practice games are built from it - so be concrete:
  "past tense of irregular verbs", not "grammar".
- "improvements" will usually be empty. That is correct; do not invent any.
- "nextLesson" is where the tutor says they will start.

Everything is the tutor's own judgement rather than evidence from a recording,
so do not quote as though you heard it. Where the tutor did not say something,
leave it out.

${COMMON}`;

export function renderLesson(lesson: Lesson, student: Student): string {
  const both = lesson.capture === "both";
  const transcript = lesson.transcript.length
    ? lesson.transcript
        .map((s) =>
          both
            ? `[${formatMs(s.t)}] ${speakerTag(s, student)}: ${s.text}`
            : `[${formatMs(s.t)}] ${s.text}`,
        )
        .join("\n")
    : "(no lesson transcript captured)";

  // A debrief saved with every answer blank is no debrief either.
  const debrief = hasDebrief(lesson)
    ? lesson.debrief
        .map((a) => {
          return `Q: ${promptLabel(a.promptId)}\nA: ${a.text || "(no answer)"}`;
        })
        .join("\n\n")
    : lesson.debriefSkipped
      ? "(no debrief: the tutor went on without one)"
      : "(no debrief recorded)";

  return [
    `Lesson: ${lesson.title}`,
    `Student: ${student.name}`,
    ...(student.profile?.age ? [`Age: ${student.profile.age}`] : []),
    `Mode: ${lesson.mode}`,
    ...(lesson.groupId
      ? [
          `This was a group lesson. Only ${student.name}'s lines and the tutor's around them are shown; other children's are left out. Write only about ${student.name}, and never name another child.`,
        ]
      : []),
    "",
    both
      ? "=== LESSON TRANSCRIPT (both voices) ==="
      : "=== TUTOR AUDIO TRANSCRIPT ===",
    transcript,
    "",
    lesson.kind === "intro"
      ? "=== THE TUTOR'S NOTES ON THIS CHILD ==="
      : "=== 60-SECOND POST-LESSON DEBRIEF ===",
    debrief,
  ].join("\n");
}

/**
 * The summary, with what it heard about the learner alongside. The caller
 * stores the summary and hands `profileSignals` to suggestions.ts: they are
 * never saved on the lesson, so nothing that reads a summary sees them.
 * `disagreements` are kept on the lesson apart from the summary (`conflicts`)
 * for the same reason: the weekly note and the skill proposals read the
 * summary whole.
 */
export async function summarizeLesson(
  lesson: Lesson,
  student: Student,
): Promise<LessonSummary & { profileSignals: ProfileSignal[]; disagreements: DebriefConflict[] }> {
  // The summary is the tutor's, so the model is not told who the child is:
  // the name is masked in the header and the transcript alike, and put back
  // in the answer, so the tutor still reads it (redact.ts).
  const masked = maskNameDeep(lesson, student.name);
  const parsed = await complete({
    system: summarySystem(lesson),
    user: renderLesson(masked, { ...student, name: NAME_STAND_IN }),
    schema: SummarySchema,
    schemaName: "LessonSummary",
    effort: "low",
    // A busy hour at DeepSeek should cost polish, not the tutor's evening.
    timeoutMs: 75_000,
    fallbackModel: MODEL_FAST,
    outputLanguage: "English",
  });

  return { ...unmaskNameDeep(parsed, student.name), generatedAt: new Date().toISOString(), model: MODEL };
}
