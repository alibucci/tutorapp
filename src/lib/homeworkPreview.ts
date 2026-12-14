import type { Homework } from "./types";

/**
 * The tutor's homework preview (FF-013): which version of the homework the
 * frame shows, in words, and a key that changes whenever the stored homework
 * does. The frame always renders the stored homework - what the learner gets
 * now - never a copy made for the preview.
 */

/** Changes whenever what the learner would see changes, so the frame reloads. */
export function previewVersion(h: Homework): string {
  return [
    h.sentAt ?? "",
    h.takenBackAt ?? "",
    h.builtAt ?? "",
    h.imageFile ?? "",
    h.focus,
    h.exercises?.length ?? 0,
    h.read?.pages?.length ?? 0,
    h.results?.length ?? 0,
    h.answers ? 1 : 0,
    h.earlier?.length ?? 0,
    h.reading ? `${h.reading.title}|${h.reading.part}|${h.reading.doneAt ?? ""}` : "",
  ].join("|");
}

const DAY = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short" });

/** One line on which version this is: sent and when, rebuilt since, or not sent yet. */
export function previewNote(h: Homework, learner: string): string {
  if (!h.sentAt) {
    return h.takenBackAt
      ? `Taken back: not on ${learner}'s page now. This is how it looks if you send it again.`
      : `Not sent yet. This is how it will look when it is sent.`;
  }
  const sent = `Sent ${DAY.format(new Date(h.sentAt))}`;
  // Games may be rebuilt after sending, until the child starts (exercises route).
  if (h.builtAt && h.builtAt > h.sentAt) return `${sent}; the games were rebuilt after that, and ${learner} gets these.`;
  return `${sent}, exactly as ${learner} has it.`;
}
