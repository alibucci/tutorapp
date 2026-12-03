import { drawnLayout } from "./deckCompose";
import { hiddenOn, repeatsWithin } from "./deckQuality";
import { leaksToScreen } from "./lessonCheck";
import { LAYOUT_LABEL } from "./planShared";
import { applySlideOps, OpIn, sameSlide, sameTeaching } from "./slideSave";
import { draftOf, fieldsOf, slideHash } from "./slideEdit";
import type { Slide } from "./types";

/**
 * An AI rewrite of one slide as a proposal (F06-T03, PE-03/PE-04): what the
 * slide would become, what changes on it and what to look at, and nothing
 * written. The tutor accepts it in the editor, where it becomes an ordinary
 * change to the slide - the same operation as typing it, checked against the
 * slide as it was when the AI was asked (`was`), so a slide that changed
 * meanwhile is never written over (safeguard D).
 */
export type ProposalNote = { severity: "problem" | "check" | "note"; text: string };

export type SlideProposal = {
  slideId: string;
  /** The stored slide's fingerprint when the AI was asked. */
  was: string;
  /** The slide as it would be stored if accepted. */
  slide: Slide;
  /** "same": nothing changes; "look": only how it looks; "teaching": what it teaches. */
  kind: "same" | "look" | "teaching";
  /** What changes, in the editor's words. */
  changed: string[];
  notes: ProposalNote[];
  /** How long the AI took and what it cost: measured for every rewrite (PE-03). */
  ms: number;
  costUsd: number;
};

/**
 * The AI's slide as it would be stored: through the same operation and
 * cleaning as the tutor's own edit. What only the server sets (the picture,
 * the plan activity, the quiz's id) comes from the stored slide; the chosen
 * composition stays while the layout does, and so does the drawn icon unless
 * the AI chose another. Null when the AI's slide cannot be used.
 */
export function proposedSlide(stored: Slide[], slideId: string, ai: Slide, ctx: { topic: string; now: string }): Slide | null {
  const old = stored.find((s) => s.id === slideId);
  if (!old) return null;
  const fields = fieldsOf(draftOf(ai));
  fields.variant = drawnLayout(ai) === drawnLayout(old) ? old.variant : undefined;
  fields.icon = ai.icon ?? old.icon;
  const op = OpIn.safeParse({ op: "set", id: slideId, was: slideHash(old), slide: fields });
  if (!op.success) return null;
  const done = applySlideOps(stored, [op.data], { topic: ctx.topic, now: ctx.now, hashOf: slideHash });
  if ("error" in done) return null;
  return done.slides.find((s) => s.id === slideId) ?? null;
}

const LABELS: [Exclude<keyof Slide, "editedAt">, string][] = [
  ["layout", "Layout"],
  ["title", "Title"],
  ["text", "Text"],
  ["points", "Points"],
  ["terms", "Words"],
  ["passage", "Reading"],
  ["lines", "Dialogue"],
  ["table", "Table"],
  ["check", "Quiz"],
  ["say", "Listen"],
  ["emoji", "Emoji"],
  ["icon", "Icon"],
  ["harder", "Harder step"],
  ["notes", "Your notes"],
  ["answers", "Answers"],
];

const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
const word = (t: string | undefined) => (t ?? "").trim().toLowerCase();

/**
 * What changes between the slide and its proposal, and what the tutor should
 * look at before accepting (safeguards C and F): words to learn left out, a
 * quiz changed or gone, a note meant for the tutor on screen, part of the
 * slide not drawn. `variant` is the composition the deck would draw it in
 * ("" without a look).
 */
export function proposalNotes(old: Slide, next: Slide, variant: string, composed: boolean): Pick<SlideProposal, "kind" | "changed" | "notes"> {
  const { editedAt: _a, ...a } = old;
  const { editedAt: _b, ...b } = next;
  void _a;
  void _b;
  const kind = sameSlide(old, b) ? "same" : sameTeaching(old, b) ? "look" : "teaching";
  const changed = LABELS.filter(([k]) => (k === "check" ? !same(a.check?.exercise, b.check?.exercise) : !same(a[k], b[k]))).map(([, l]) => l);
  const notes: ProposalNote[] = [];
  const add = (severity: ProposalNote["severity"], text: string) => notes.push({ severity, text });

  if (old.check && !next.check) add("problem", "The quiz is gone from this slide.");
  else if (old.check && next.check && next.check.version !== old.check.version) {
    add("note", "The quiz changes. Answers already given stay with the old version.");
  } else if (!old.check && next.check) add("note", "It adds a quiz.");

  const kept = new Set((next.terms ?? []).map((t) => word(t.word)));
  const lost = (old.terms ?? []).map((t) => t.word).filter((w) => w && !kept.has(word(w)));
  if (lost.length) add("check", `It leaves out ${lost.length === 1 ? "a word" : "words"} to learn: ${lost.join(", ")}.`);

  const from = drawnLayout(old);
  const to = drawnLayout(next);
  if (from !== to) add("note", `The layout changes from ${LAYOUT_LABEL[from]} to ${LAYOUT_LABEL[to]}.`);

  if (leaksToScreen(next) && !leaksToScreen(old)) add("problem", "It shows on screen something meant for you: an answer or a line of your notes.");
  const hidden = hiddenOn(next, variant, composed);
  if (hidden.items) add("problem", `Only part of it is drawn: ${hidden.items} left out as "+ ${hidden.items} more".`);
  if (hidden.columns) add("problem", "The table has more columns than this layout shows.");
  if (next.layout && next.layout !== "focus" && to === "focus") add("check", "It shows as a plain slide: what its layout needs is missing.");
  if (repeatsWithin(next)) add("check", "It has the same line twice.");
  if (kind === "same") add("note", "The AI gave back the same slide.");
  return { kind, changed, notes };
}
