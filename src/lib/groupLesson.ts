import { QUICK_PROMPT, childPromptIds, type DebriefAnswer, type Lesson, type TranscriptSegment } from "./types";

/**
 * What one child's own lesson gets from a group lesson: their lines, with the
 * tutor's lines either side so the summary can see what was asked and corrected.
 * Other children's lines stay behind, so their mistakes reach neither this
 * child's summary nor these parents.
 */
export function linesForChild(
  transcript: TranscriptSegment[],
  studentId: string,
): TranscriptSegment[] {
  const out: TranscriptSegment[] = [];
  transcript.forEach((seg, i) => {
    const mine = seg.who === studentId;
    const prev = transcript[i - 1];
    // A tutor line straight after someone else's line - another child's, or
    // one nobody was labelled as saying - most likely answers or corrects
    // them. It goes with this child only when it answers this child; it may
    // still ask this child something, but that is not worth handing this
    // child another's mistake (SI-10).
    const answersSomeoneElse = Boolean(prev && prev.who !== "tutor" && prev.who !== studentId);
    const besideMine =
      seg.who === "tutor" &&
      (prev?.who === studentId || (transcript[i + 1]?.who === studentId && !answersSomeoneElse));
    if (!mine && !besideMine) return;
    out.push({ t: seg.t, text: seg.text, speaker: mine ? "student" : "tutor" });
  });
  return out;
}

/**
 * This child's answers, as the ordinary questions on their own lesson.
 *
 * The second id of each pair is the earlier debrief, with shared questions and
 * one about each child: one saved before the change must not lose its answers.
 */
export function debriefForChild(lesson: Lesson, studentId: string): DebriefAnswer[] {
  // Where the words came from goes along with them (F10-T03). The group
  // question's answer is about nobody in particular and stays behind.
  const answer = (promptId: string, id: string, earlier: string): DebriefAnswer => {
    const find = (key: string) => lesson.debrief.find((a) => a.promptId === key);
    const found = find(id) ?? find(earlier);
    return { promptId, text: found?.text ?? "", ...(found?.source && { source: found.source }) };
  };
  const ids = childPromptIds(studentId);
  // The one open question about this child (UI/UX V2): it reaches their lesson
  // as a Quick debrief's answer, which the summary reads like any other.
  const own = lesson.debrief.find((a) => a.promptId === ids.reflection);
  if (own?.text.trim()) {
    const reflection: DebriefAnswer = { promptId: QUICK_PROMPT.id, text: own.text, ...(own.source && { source: own.source }) };
    const earlier = [answer("covered", ids.worked, "covered"), answer("struggled", ids.hard, `c:${studentId}`), answer("next", ids.next, "next")];
    return [reflection, ...earlier.filter((a) => a.text.trim())];
  }
  return [
    answer("covered", ids.worked, "covered"),
    answer("struggled", ids.hard, `c:${studentId}`),
    answer("next", ids.next, "next"),
  ];
}
