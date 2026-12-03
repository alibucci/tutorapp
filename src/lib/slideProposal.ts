import { drawnLayout } from "./deckCompose";
import { hiddenOn, repeatsWithin } from "./deckQuality";
import { leaksToScreen } from "./lessonCheck";
import { LAYOUT_LABEL } from "./planShared";
import { applySlideOps, OpIn, sameSlide, sameTeaching } from "./slideSave";
import { draftOf, fieldsOf, slideHash } from "./slideEdit";
import type { Slide } from "./types";

/**
 * AI rewrites as proposals (F06-T03, PE-03/PE-04): one slide, several chosen
 * slides, or one activity's slides. A proposal is the lesson as it would be,
 * what changes on each slide and what to look at - and nothing written. The
 * tutor accepts it in the editor, where it becomes ordinary changes to the
 * slides (slideEdit.ts acceptLesson), checked against each slide as it was
 * when the AI was asked (`base`), so a slide that changed meanwhile is never
 * written over (safeguard D).
 *
 * Nothing here calls a model or reads a file; plans.ts asks the AI.
 */
export type ProposalNote = { severity: "problem" | "check" | "note"; text: string };

export type ProposalItem = {
  slideId: string;
  /** changed: the AI's version of a slide; new: a slide the AI adds; removed: one it takes out. */
  status: "changed" | "new" | "removed";
  /** "same": nothing changes; "look": only how it looks; "teaching": what it teaches. */
  kind: "same" | "look" | "teaching";
  /** What changes, in the editor's words. */
  changed: string[];
  notes: ProposalNote[];
};

export type LessonProposal = {
  scope: "slide" | "slides" | "activity" | "lesson";
  /** Every slide it changes or takes out, by id: its fingerprint when the AI was asked. */
  base: Record<string, string>;
  /** The lesson as it would be if accepted. */
  slides: Slide[];
  /** Slides the AI adds, by id: held aside on the server until accepted. */
  added: string[];
  /** In the lesson's order, then the ones taken out. */
  items: ProposalItem[];
  /** About the proposal as a whole: words to learn or quizzes it loses. */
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

/**
 * A whole lesson's slides written again (scope "lesson"), as the tutor reads
 * it: each new slide is paired with the one it replaces - the same quiz first,
 * then the same plan activity, in order - and stored the way proposedSlide
 * stores the AI's version of that slide, so it keeps its id, picture and quiz
 * and shows as changed. Slides the tutor kept are the same objects. A new
 * slide with no partner is added (held aside on the server until accepted);
 * an old one with no partner is taken out.
 */
export function rewrittenLesson(before: Slide[], written: Slide[], ctx: { topic: string; now: string }): { slides: Slide[]; added: Slide[] } {
  const inLesson = new Set(written.map((s) => s.id));
  const had = new Set(before.map((s) => s.id));
  const free = before.filter((s) => !inLesson.has(s.id));
  const fresh = written.filter((s) => !had.has(s.id));
  const partner = new Map<string, string>();
  const take = (s: Slide, old: Slide | undefined) => {
    if (!old) return;
    partner.set(s.id, old.id);
    free.splice(free.indexOf(old), 1);
  };
  for (const s of fresh) if (s.check) take(s, free.find((o) => o.check?.id === s.check!.id));
  for (const s of fresh) if (!partner.has(s.id)) take(s, free.find((o) => (o.activityId ?? "") === (s.activityId ?? "")));
  const added: Slide[] = [];
  const slides = written.map((s) => {
    const old = partner.get(s.id);
    const next = old ? proposedSlide(before, old, s, ctx) : null;
    if (next) return next;
    if (!had.has(s.id)) added.push(s);
    return s;
  });
  return { slides, added };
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
 * One slide of a proposal: what changes against the slide it replaces (none
 * for a new one) and what to look at before accepting (safeguards C and F) -
 * a quiz changed, a layout change, a note meant for the tutor on screen, part
 * of the slide not drawn. `variant` is the composition the deck would draw it
 * in ("" without a look).
 */
export function slideNotes(old: Slide | undefined, next: Slide, variant: string, composed: boolean): Pick<ProposalItem, "kind" | "changed" | "notes"> {
  const notes: ProposalNote[] = [];
  const add = (severity: ProposalNote["severity"], text: string) => notes.push({ severity, text });
  let kind: ProposalItem["kind"] = "teaching";
  let changed: string[] = [];
  if (old) {
    const { editedAt: _b, ...b } = next;
    void _b;
    kind = sameSlide(old, b) ? "same" : sameTeaching(old, b) ? "look" : "teaching";
    changed = LABELS.filter(([k]) => (k === "check" ? !same(old.check?.exercise, b.check?.exercise) : !same(old[k], b[k]))).map(([, l]) => l);
    if (old.check && next.check && next.check.version !== old.check.version) add("note", "The quiz changes. Answers already given stay with the old version.");
    else if (!old.check && next.check) add("note", "It adds a quiz.");
    const from = drawnLayout(old);
    const to = drawnLayout(next);
    if (from !== to) add("note", `The layout changes from ${LAYOUT_LABEL[from]} to ${LAYOUT_LABEL[to]}.`);
  }
  if (leaksToScreen(next) && !(old && leaksToScreen(old))) add("problem", "It shows on screen something meant for you: an answer or a line of your notes.");
  const hidden = hiddenOn(next, variant, composed);
  if (hidden.items) add("problem", `Only part of it is drawn: ${hidden.items} left out as "+ ${hidden.items} more".`);
  if (hidden.columns) add("problem", "The table has more columns than this layout shows.");
  if (next.layout && next.layout !== "focus" && drawnLayout(next) === "focus") add("check", "It shows as a plain slide: what its layout needs is missing.");
  if (repeatsWithin(next)) add("check", "It has the same line twice.");
  if (kind === "same") add("note", "The AI gave back the same slide.");
  return { kind, changed, notes };
}

/**
 * The proposal for the lesson `before` becoming `after`, as the tutor reads
 * it. `variants`: the composition of each slide of `after` as the deck would
 * draw it. Words to learn and quizzes are counted over the whole lesson, so a
 * word moved to another slide is not reported lost.
 */
export function lessonProposal(
  scope: LessonProposal["scope"],
  before: Slide[],
  after: Slide[],
  ctx: { variants: string[]; composed: boolean; ms: number; costUsd: number },
): LessonProposal {
  const old = new Map(before.map((s) => [s.id, s]));
  const kept = new Set(after.map((s) => s.id));
  const base: Record<string, string> = {};
  const added: string[] = [];
  const items: ProposalItem[] = [];
  after.forEach((s, i) => {
    const was = old.get(s.id);
    if (was && was === s) return;
    if (was && slideHash(was) === slideHash(s)) return;
    if (was) base[s.id] = slideHash(was);
    else added.push(s.id);
    items.push({ slideId: s.id, status: was ? "changed" : "new", ...slideNotes(was, s, ctx.variants[i] ?? "", ctx.composed) });
  });
  for (const s of before) {
    if (kept.has(s.id)) continue;
    base[s.id] = slideHash(s);
    items.push({ slideId: s.id, status: "removed", kind: "teaching", changed: [], notes: [] });
  }

  const notes: ProposalNote[] = [];
  const terms = (list: Slide[]) => new Set(list.flatMap((s) => (s.terms ?? []).map((t) => word(t.word))).filter(Boolean));
  const now = terms(after);
  const touched = before.filter((s) => s.id in base);
  const lost = [...new Set(touched.flatMap((s) => (s.terms ?? []).map((t) => t.word)).filter((w) => w && !now.has(word(w))))];
  if (lost.length) notes.push({ severity: "check", text: `${lost.length === 1 ? "A word" : "Words"} to learn no longer on any slide: ${lost.join(", ")}.` });
  const quizzes = new Set(after.flatMap((s) => (s.check ? [s.check.id] : [])));
  const gone = touched.filter((s) => s.check && !quizzes.has(s.check.id));
  if (gone.length) {
    notes.push({
      severity: "problem",
      text: `${gone.length === 1 ? "A quiz is" : `${gone.length} quizzes are`} gone: ${gone.map((s) => `"${s.title || s.check!.exercise.title}"`).join(", ")}.`,
    });
  }
  return { scope, base, slides: after, added, items, notes, ms: ctx.ms, costUsd: ctx.costUsd };
}
