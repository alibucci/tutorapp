import { z } from "zod";
import type { Lesson, ShownSlide } from "./types";

/**
 * Which slides were shown during a lesson (F10-T02, LI-02): a delivery
 * signal, kept apart from what was taught.
 *
 * The slide window opened in the app (deck.ts) reports a slide once it has
 * stayed on screen for a few seconds, and on which screen. The server keeps
 * it on the lesson taught from that card - only while that lesson is
 * running, so a tutor going through the slides the evening before records
 * nothing. A slide flicked past is not reported; a slide shown is not taught.
 * A saved offline file reports nothing, so a lesson taught from it has no
 * record and says "not known", never "not shown".
 *
 * Pure: the route (plans/[id]/cards/[cardId]/shown) does the reading and the
 * writing.
 */

/** How long a slide stays on screen before it counts as shown. */
export const SHOWN_AFTER_MS = 5_000;
/** At most this many slides are kept per lesson. */
export const SHOWN_MAX = 300;
/** A lesson takes reports from when it is created until this long after it ended (the last few are on their way). */
export const LATE_MS = 10 * 60_000;
/** A lesson never ended still takes reports for this long after it was created, and no longer. */
export const OPEN_MS = 6 * 60 * 60_000;

export const ShownIn = z.object({
  slides: z
    .array(z.object({ id: z.string().min(1).max(80), screen: z.enum(["class", "tutor"]) }))
    .min(1)
    .max(50),
});
export type ShownInput = z.infer<typeof ShownIn>;

/**
 * Whether this lesson is the one running from this card now, so what the
 * slides show belongs to it. Null when it is; otherwise why not.
 */
export function notRunning(
  lesson: Pick<Lesson, "planCard" | "createdAt" | "endedAt"> | null,
  ref: { planId: string; cardId: string },
  now: number,
): string | null {
  if (!lesson?.planCard || lesson.planCard.planId !== ref.planId || lesson.planCard.cardId !== ref.cardId) {
    return "No lesson from these slides is running.";
  }
  if (lesson.endedAt) {
    return now - Date.parse(lesson.endedAt) > LATE_MS ? "The lesson has ended." : null;
  }
  return now - Date.parse(lesson.createdAt) > OPEN_MS ? "No lesson from these slides is running." : null;
}

/**
 * The lesson's shown slides with these added: each slide once, at the first
 * time it was shown, and on the class's screen once it was there at all.
 * Only slides the lesson has. Null when nothing changes.
 */
export function withShown(
  list: readonly ShownSlide[] | undefined,
  incoming: ShownInput["slides"],
  slideIds: ReadonlySet<string>,
  now: string,
): ShownSlide[] | null {
  const out = [...(list ?? [])];
  let changed = false;
  for (const s of incoming) {
    if (!slideIds.has(s.id)) continue;
    const at = out.findIndex((x) => x.id === s.id);
    if (at < 0) {
      if (out.length >= SHOWN_MAX) continue;
      out.push({ id: s.id, at: now, screen: s.screen });
      changed = true;
    } else if (s.screen === "class" && out[at].screen !== "class") {
      out[at] = { ...out[at], screen: "class" };
      changed = true;
    }
  }
  return changed ? out : null;
}
