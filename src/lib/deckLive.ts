import type { LiveCheck } from "./types";

/**
 * Live check slides inside the deck (F05 LI-01..LI-07).
 *
 * The deck (deck.ts) is one self-contained HTML page with a little plain
 * script, and it must keep working saved for a lesson without internet. The
 * check slides are drawn by the script below, which the deck embeds as is.
 * This file owns that script; deck.ts owns everything else on the page.
 *
 * The contract between them, in the page:
 *
 *   window.AloudliLive = {
 *     // Draw slide `s` (deck JSON, layout "check") into `box` of document `doc`.
 *     // role "tutor": the tutor's window - answers, hints, controls, who answered.
 *     // role "child": the shared screen - the task only, never an answer the
 *     //   tutor has not revealed, never a name, never another child's answer.
 *     draw(doc, box, s, role) {},
 *     // The tutor's window moved to another slide, or the child window closed.
 *     leave() {},
 *   }
 *
 * deck.ts calls draw() for every slide whose layout is "check" and draws
 * nothing else in that box. Both windows redraw on every change through
 * the deck's own draw(); AloudliLive may ask for that with
 * window.AloudliDeck.redraw().
 *
 * Saving: when the deck was opened in the app, `DeckLive` below is in the
 * page as window.ALOUDLI_LIVE; the script posts each answer to its endpoint,
 * where it is marked (marking.ts) and kept (PlanCard.live). In a saved
 * offline pack it is absent: checks still play and give feedback in the room,
 * nothing is recorded, and the tutor is told so.
 */
export type DeckLive = {
  /** Where answers are sent: POST, JSON. */
  endpoint: string;
  /** Who can be named as having answered: the plan's learners. Tutor's window only. */
  learners: { id: string; name: string }[];
};

/** The script embedded in the deck. Empty until F05-T02 fills it. */
export const LIVE_SCRIPT = "";

/** The checks of a card, by id: what the endpoint marks against. */
export function checksOf(slides: { check?: LiveCheck }[]): Map<string, LiveCheck> {
  const out = new Map<string, LiveCheck>();
  for (const s of slides) if (s.check) out.set(s.check.id, s.check);
  return out;
}
