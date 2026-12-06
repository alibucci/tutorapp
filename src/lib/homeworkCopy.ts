import { maskName } from "./redact";
import type { Lesson, Student } from "./types";

/**
 * Send a homework to another child (F11-T04, D37: "reassign to a different
 * student: a separate, independently personalized copy, its own
 * learning-history entry").
 *
 * The other child gets a new extra-homework lesson of their own, built for
 * them from what this homework practised: their level, their interests, their
 * kinds of game. Nothing of the first child's comes with it: not their
 * answers, notes, mistakes or name. Only the "what to practise" line is
 * carried, with the first child's name taken out.
 */

/** Longest "what to practise" line, as for extra homework (practice route). */
export const COPY_REQUEST_MAX = 300;

/** Why this homework cannot go to another child, or null when it can. */
export function copyBlocked(lesson: Pick<Lesson, "homework" | "module" | "planCard" | "review">): string | null {
  if (lesson.module?.storyId || lesson.planCard?.storyId) {
    return "A story follows each child's own programme, so it is not sent on.";
  }
  if (lesson.review) return "A Smart Review is made from one child's memory, so it is not sent on.";
  if (!lesson.homework?.exercises?.length) return "There are no games to send yet.";
  return null;
}

/**
 * What the other child's homework practises, in the tutor's words: the
 * request for extra homework, else the topic of the games. Null when there
 * is nothing to say.
 */
export function copyRequest(
  lesson: Pick<Lesson, "kind" | "request" | "homework" | "title">,
  from: Pick<Student, "name">,
): string | null {
  const topics = [...new Set((lesson.homework?.exercises ?? []).map((e) => e.topic?.trim()).filter(Boolean))];
  const said = lesson.kind === "practice" && lesson.request?.trim() ? lesson.request.trim() : topics.join("; ");
  const clean = maskName(said, from.name, "the learner").replace(/\s+/g, " ").trim();
  if (clean.length < 4) return null;
  return clean.length <= COPY_REQUEST_MAX ? clean : `${clean.slice(0, COPY_REQUEST_MAX - 1)}…`;
}

/**
 * The tip the other child reads: this homework's tip, with this child's name
 * changed to theirs. Without a tip, what it practises.
 */
export function copyTip(
  lesson: Pick<Lesson, "homework">,
  from: Pick<Student, "name">,
  to: Pick<Student, "name">,
  fallback: string,
): string {
  const tip = lesson.homework?.focus?.trim();
  return tip ? maskName(tip, from.name, to.name.trim().split(/\s+/)[0] || "you") : fallback;
}
