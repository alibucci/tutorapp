/**
 * The changes the copilot may prepare (F07-T03), each one a thin mapping onto
 * an operation that already exists.
 *
 * - A new lesson is written by the existing F03/F04 builder (buildBlueprint
 *   then buildMaterials), the same calls startBuild makes, into a card that
 *   is held on the plan record and is NOT on the board. The tutor sees its
 *   real materials as the preview and keeps it with the plan's own save.
 * - An edit of a lesson's slides is the existing F06 slide proposal
 *   (plans.ts proposeSlides / proposeLessonSlides): nothing is written, the
 *   new slides are held aside on the card, and applying it is the existing
 *   slides save, which checks every slide against the one the AI was shown
 *   and keeps the lesson before it as a version. A card's own fields use the
 *   card's existing save.
 *
 * T05 owns the safety layer around these: the registry (registry.ts) decides
 * which kinds exist and which may execute, and approval.ts stores the
 * proposal, binds it to the plan revision, re-checks ownership, keeps one
 * apply per proposal and audits the decision. This file only prepares what
 * the tutor reads.
 *
 * No send, publish, delete, reorder, schedule, objective or curriculum change
 * is offered at all - the registry lists them as refused, and there is no code
 * path that could execute one.
 */
import { cleanBrief } from "../blueprint";
import { themeFor } from "../deckTheme";
import { checkLesson, programmeOf } from "../lessonCheck";
import { asMaterials, buildBlueprint, buildMaterials } from "../lessonPlan";
import { TOPIC_MAX } from "../planShared";
import { cardObjectives, hasStructure, nextObjectives } from "../planObjectives";
import {
  PROPOSE_MAX,
  fullBoardMessage,
  isBuilding,
  learnersOf,
  lessonMinutes,
  newCard,
  proposeLessonSlides,
  proposeSlides,
  refsOf,
  roomOn,
  studentsOf,
  teachingOf,
  topicsHad,
} from "../plans";
import { legacyPlanWishes } from "../profile";
import { draftOf, opsFor, startEditing } from "../slideEdit";
import { withUsage } from "../usage";
import type { ProposalItem } from "../slideProposal";
import type {
  CopilotProposal,
  CopilotProposalItem,
  CopilotProposalNote,
  CopilotProposalSlide,
  LessonBrief,
  LessonPlan,
  PlanCard,
  Slide,
  Student,
} from "../types";
import {
  applyCopilotProposal,
  decideCopilotProposal,
  pendingCopilotProposal,
  saveCopilotProposal,
} from "./approval";
import { slideGist, type CopilotContext } from "./context";

/**
 * The operations the copilot may apply, and the gate they are behind. The full
 * registry (including the consequential kinds that are refused) is
 * registry.ts; these are re-exported here for the callers that already used
 * them (F07-T03).
 */
export { copilotActionsOpenTo, EXECUTABLE_COPILOT_KINDS as COPILOT_ACTION_KINDS } from "./registry";

/** What the model read from the tutor's words for a new lesson. */
export type CreateExtract = {
  topic: string;
  level: string;
  durationMinutes: number;
  objectives: string[];
  wishes: string;
};

/** What the model read from the tutor's words for an edit. */
export type EditExtract = {
  scope: "slide" | "slides" | "lesson" | "card";
  slideNumbers: number[];
  wish: string;
  card: { topic: string; goal: string; words: string[] };
};

/** A proposal, or plain words to show instead (a missing essential, a full board). */
export type ActionOutcome = { proposal?: CopilotProposal; say?: string };

// ------------------------------------------------------------------ views

/** One slide of a lesson, as the proposal's preview lists it. */
function slideView(slide: Slide, number: number): CopilotProposalSlide {
  const line = slideGist(slide);
  return {
    number,
    part: slide.part,
    ...(slide.layout && { layout: slide.layout }),
    title: slide.title || "Untitled slide",
    ...(line && { line }),
  };
}

/** The slides of a card, in order, for a create proposal's preview. */
function slidesView(card: PlanCard): CopilotProposalSlide[] {
  return (card.materials?.slides ?? []).map((slide, index) => slideView(slide, index + 1));
}

function sideView(slide: Slide): { title: string; line?: string } {
  const line = slideGist(slide);
  return { title: slide.title || "Untitled slide", ...(line && { line }) };
}

/** One changed slide of an edit proposal: what it was, what it becomes. */
function itemView(item: ProposalItem, before: Slide[], after: Slide[]): CopilotProposalItem {
  const at = after.findIndex((slide) => slide.id === item.slideId);
  const old = before.find((slide) => slide.id === item.slideId);
  const next = at >= 0 ? after[at] : undefined;
  const inBefore = before.findIndex((slide) => slide.id === item.slideId);
  return {
    slideId: item.slideId,
    number: (at >= 0 ? at : inBefore) + 1,
    status: item.status,
    kind: item.kind,
    changed: item.changed,
    ...(old && { before: sideView(old) }),
    ...(next && { after: sideView(next) }),
    notes: item.notes,
  };
}

// ---------------------------------------------------------------- creation

function uniqueStrings(values: string[], max: number, chars: number): string[] {
  const out: string[] = [];
  for (const value of values) {
    const text = value.replace(/\s+/g, " ").trim().slice(0, chars);
    if (!text || out.some((seen) => seen.toLowerCase() === text.toLowerCase())) continue;
    out.push(text);
    if (out.length >= max) break;
  }
  return out;
}

/** What the existing lesson checks say about a card, as proposal notes. */
function checkNotes(card: PlanCard, students: Student[], minutes: number): CopilotProposalNote[] {
  const ages = students.map((s) => s.profile?.age).filter((age): age is number => typeof age === "number");
  const theme = themeFor(card, ages);
  const items = checkLesson(card, {
    minutes,
    programme: programmeOf(students.map((s) => s.profile)),
    names: Object.fromEntries(students.map((s) => [s.id, s.name])),
    ...(theme && { theme }),
  });
  return items
    .filter((item) => item.severity === "problem" || item.severity === "check")
    .slice(0, 8)
    .map((item) => ({ severity: item.severity, text: item.text }));
}

/**
 * Write one new lesson with the existing builder, into a card that is not on
 * the plan. These are the two calls startBuild makes for a fresh card
 * (buildBlueprint, then buildMaterials), with the same inputs gathered the
 * same way; what it does not do is write the plan, draw pictures, or keep a
 * version - the tutor's keep does the plan write, and a later Rebuild draws
 * the pictures.
 */
async function buildDraftCard(
  plan: LessonPlan,
  input: { topic: string; brief?: LessonBrief; objectiveIds: string[] },
): Promise<{ card: PlanCard; students: Student[] }> {
  const { students, group } = await studentsOf(plan);
  const card = newCard({
    topic: input.topic,
    ...(input.brief && { brief: input.brief }),
    ...(input.objectiveIds.length && { objectiveIds: input.objectiveIds }),
  });
  const learners = await learnersOf(students);
  const teaching = await teachingOf(plan.tutorId, students);
  const minutes = lessonMinutes(plan, card);
  const design = await buildBlueprint({
    learners,
    minutes,
    card,
    parentWishes: legacyPlanWishes(plan.parentWishes, students.map((s) => s.profile)),
    had: (await topicsHad(plan, students)).filter((topic) => topic.trim().toLowerCase() !== input.topic.toLowerCase()),
    teaching,
    refs: refsOf(students),
    brief: card.brief,
    ...(group?.objectives && { groupObjectives: group.objectives }),
    objectives: cardObjectives(card, plan),
  });
  const built = await buildMaterials({
    learners,
    minutes,
    // The design's own topic, words and goal, as a build stores them.
    card: { ...card, topic: design.topic, words: design.words, goal: design.goal },
    blueprint: design.blueprint,
    teaching,
    brief: card.brief,
    theme: card.theme,
  });
  const ages = students.map((s) => s.profile?.age).filter((age): age is number => typeof age === "number");
  const level = students[0]?.profile?.level;
  return {
    card: {
      ...card,
      topic: design.topic,
      words: design.words,
      goal: design.goal,
      audience: { ages, ...(level && { level }) },
      visibility: "private",
      review: built.review.length ? built.review : undefined,
      materials: asMaterials(built, undefined, design.blueprint),
      blueprint: design.blueprint,
      buildNote: built.recovery.note || undefined,
    },
    students,
  };
}

/**
 * A new lesson from the tutor's brief. Only the essentials are asked for:
 * the topic (the one thing the records cannot supply). The level and the
 * length come from the student's profile and the plan when the tutor did not
 * say, the plan's next approved objective is what the lesson serves (never
 * reworded or replaced), and the tutor's own objectives and wishes ride on
 * the card as its "this lesson only" brief.
 */
export async function proposeLessonCreation(input: {
  ctx: CopilotContext;
  plan: LessonPlan;
  extract: CreateExtract;
}): Promise<ActionOutcome> {
  const { ctx, plan } = input;
  const topic = input.extract.topic.replace(/\s+/g, " ").trim();
  if (!topic) {
    return { say: "What should the lesson be about? Tell me the topic and anything you want in it, and I'll draft it." };
  }
  if (topic.length > TOPIC_MAX) {
    return {
      say: `That topic is too long (at most ${TOPIC_MAX} characters). Say it in a few words and put the rest under what you want in the lesson.`,
    };
  }
  if (roomOn(plan) <= 0) return { say: fullBoardMessage(plan) };

  const level = input.extract.level.trim() || ctx.student.profile?.level?.trim() || undefined;
  const wanted = Math.round(input.extract.durationMinutes);
  const minutes = wanted === 30 || wanted === 45 || wanted === 60 ? wanted : plan.durationMinutes;
  const objectives = uniqueStrings(input.extract.objectives, 5, 160);
  const wishes = input.extract.wishes.replace(/\s+/g, " ").trim().slice(0, 400);
  const brief = cleanBrief({
    ...(objectives.length && { objectives }),
    ...(minutes !== plan.durationMinutes && { minutes }),
    ...(wishes && { instructions: wishes }),
  });
  if (brief === null) return { say: "Some of what you asked for this lesson could not be read. Say it again in a few words." };

  // The plan's approved objectives are fixed: the next one is what this
  // lesson serves, and it is never reworded. Only a plan with a structure has them.
  const objectiveIds = hasStructure(plan) ? nextObjectives(plan, 1).map((objective) => objective.id) : [];

  const { card, students } = await withUsage(
    { purpose: "copilot", tutorId: plan.tutorId, studentId: ctx.student.id },
    () => buildDraftCard(plan, { topic, ...(brief && { brief }), objectiveIds }),
  );

  const notes: CopilotProposalNote[] = [];
  if (pendingCopilotProposal(plan)) {
    notes.push({
      severity: "note",
      text: "This replaces the proposal that was waiting. The earlier one was not applied, and nothing of it is on the plan.",
    });
  }
  if (card.buildNote) notes.push({ severity: "check", text: card.buildNote });
  notes.push(...checkNotes(card, students, minutes));
  notes.push({
    severity: "note",
    text: "Pictures are drawn when the lesson is rebuilt, not for this draft. The plan and its approved objectives are unchanged.",
  });

  const fields = {
    topic: card.topic,
    ...(level && { level }),
    minutes,
    objectives,
    ...(wishes && { wishes }),
  };
  const saved = await saveCopilotProposal({
    tutorId: plan.tutorId,
    plan,
    kind: "create_lesson",
    request: ctx.question,
    preview: {
      title: `New lesson: ${card.topic}`,
      summary: `Adds one lesson to the plan with ${card.materials?.slides.length ?? 0} slide(s)${card.materials?.sheets.length ? ` and ${card.materials.sheets.length} printable sheet(s)` : ""} written. Nothing is on the plan until you keep it.`,
      fields,
      slides: slidesView(card),
      notes,
    },
    payload: { via: "draft", card },
  });
  if (!saved.proposal) return { say: saved.error ?? "That plan could not be read just now. Nothing was changed." };
  return { proposal: saved.proposal };
}

// ------------------------------------------------------------------- edits

/** The operations that make the lesson's slides into the proposal's, through the editor's own code. */
function slideOps(before: Slide[], after: Slide[]) {
  const base = startEditing(before, "");
  return opsFor({ ...base, drafts: after.map((slide) => draftOf(slide)) });
}

/** The card's own fields a request changes: only what was named, never the others. */
function cardFields(card: PlanCard, edit: EditExtract["card"]): { topic?: string; goal?: string; words?: string[] } {
  const out: { topic?: string; goal?: string; words?: string[] } = {};
  const topic = edit.topic.replace(/\s+/g, " ").trim();
  if (topic && topic !== card.topic) out.topic = topic.slice(0, TOPIC_MAX);
  const goal = edit.goal.replace(/\s+/g, " ").trim();
  if (goal && goal !== card.goal) out.goal = goal.slice(0, 140);
  const words = edit.words.map((word) => word.replace(/\s+/g, " ").trim()).filter(Boolean).slice(0, 6);
  if (words.length && JSON.stringify(words) !== JSON.stringify(card.words)) out.words = words;
  return out;
}

/**
 * A change to an existing lesson: one slide, a few slides, every slide, or
 * the card's own fields. The slides go through the existing F06 proposal, so
 * only the named ones change, every other slide and the worksheets stay
 * exactly as they are, and applying it is the existing save with its stale
 * check and its version kept for undo. The card's fields are themselves the
 * proposal - nothing to write until the tutor applies it.
 */
export async function proposeLessonEdit(input: {
  plan: LessonPlan;
  card: PlanCard | null;
  extract: EditExtract;
  /** The tutor's own words, stored so a stale preview can be asked for again. */
  request: string;
}): Promise<ActionOutcome> {
  const { plan, card, extract } = input;
  if (!card) {
    return { say: "Which lesson should I change? Pick one under \"Working on\" above and ask again." };
  }
  if (isBuilding(card)) return { say: "This lesson is being written right now. Try again in a minute." };

  if (extract.scope === "card") {
    if (extract.card.topic.trim().length > TOPIC_MAX) {
      return { say: `That topic is too long (at most ${TOPIC_MAX} characters). Say it in a few words.` };
    }
    const fields = cardFields(card, extract.card);
    if (!Object.keys(fields).length) {
      return { say: "What should change on this lesson? I can change its topic, its goal or the words it teaches." };
    }
    const changes = (["topic", "goal", "words"] as const)
      .filter((field) => field in fields)
      .map((field) => ({
        field,
        from: field === "words" ? card.words.join(", ") : String(card[field]),
        to: field === "words" ? fields.words!.join(", ") : String(fields[field]),
      }));
    const saved = await saveCopilotProposal({
      tutorId: plan.tutorId,
      plan,
      kind: "edit_card",
      request: input.request,
      preview: {
        title: `Change the lesson card "${card.topic || "Untitled lesson"}"`,
        summary: `Changes only ${changes.map((change) => change.field).join(", ")} of this lesson. Every slide, worksheet and note stays as it is.`,
        changes,
        notes: [{ severity: "note", text: "The plan's objectives and the family's requirements are untouched." }],
      },
      payload: { via: "card-fields", cardId: card.id, fields },
    });
    if (!saved.proposal) return { say: saved.error ?? "That plan could not be read just now. Nothing was changed." };
    return { proposal: saved.proposal };
  }

  const slides = card.materials?.slides ?? [];
  if (!slides.length) {
    return { say: "This lesson has no slides yet. Ask me to build the lesson first, and then I can change its slides." };
  }
  const wish = extract.wish.replace(/\s+/g, " ").trim().slice(0, 400);
  if (!wish) return { say: "What should change on it? Say it in a few words." };

  let proposal;
  if (extract.scope === "lesson") {
    proposal = await proposeLessonSlides(plan, card, wish);
  } else {
    const numbers = [...new Set(extract.slideNumbers.map((n) => Math.round(n)))].filter((n) => n >= 1 && n <= slides.length);
    if (!numbers.length) {
      return { say: `Which slide? Say its number from 1 to ${slides.length}, or ask for the whole lesson to be rewritten.` };
    }
    if (numbers.length > PROPOSE_MAX) return { say: `At most ${PROPOSE_MAX} slides at once. Which ones?` };
    proposal = await proposeSlides(plan, card, numbers.map((n) => slides[n - 1].id), wish);
  }
  if (!proposal) return { say: "No such slide. Nothing was changed." };

  const items = proposal.items.map((item) => itemView(item, slides, proposal.slides));
  if (!items.length) return { say: "The rewrite came back the same as the lesson already is, so nothing was changed." };
  const notes: CopilotProposalNote[] = [...proposal.notes, ...items.flatMap((item) => item.notes)];
  const saved = await saveCopilotProposal({
    tutorId: plan.tutorId,
    plan,
    kind: "edit_slides",
    request: input.request,
    preview: {
      title: `Change ${items.length === 1 ? "one slide" : `${items.length} slides`} of "${card.topic || "Untitled lesson"}"`,
      summary: `${items.length === 1 ? "One slide changes" : `${items.length} slides change`}; every other slide, the worksheets and the lesson card stay exactly as they are.`,
      items,
      notes,
    },
    payload: { via: "slide-ops", cardId: card.id, ops: slideOps(slides, proposal.slides) },
  });
  if (!saved.proposal) return { say: saved.error ?? "That plan could not be read just now. Nothing was changed." };
  return { proposal: saved.proposal };
}

// ----------------------------------------------------------- keep / discard

export type KeepResult =
  | { ok: true; cardId: string; already?: boolean }
  | { ok: false; status: number; error: string };

/**
 * Keep a waiting proposal (the F07-T03 name, kept for its callers): it goes
 * through the T05 approval - ownership, base revision, idempotency and audit -
 * and joins the plan through the same save every card goes through. A repeat
 * returns the same result and never doubles the lesson.
 */
export async function keepCopilotDraft(input: {
  tutorId: string;
  planId: string;
  draftId: string;
}): Promise<KeepResult> {
  const out = await applyCopilotProposal({ tutorId: input.tutorId, planId: input.planId, proposalId: input.draftId });
  if (out.ok) return { ok: true, cardId: out.cardId ?? "", ...(out.already && { already: true }) };
  return { ok: false, status: out.status, error: out.error };
}

/** Put a waiting proposal away; it never was on the plan, so nothing on it changes. */
export async function discardCopilotDraft(input: {
  tutorId: string;
  planId: string;
  draftId: string;
}): Promise<{ ok: boolean; status?: number; error?: string }> {
  const out = await decideCopilotProposal({
    tutorId: input.tutorId,
    planId: input.planId,
    proposalId: input.draftId,
    decision: "discard",
  });
  if (out.ok) return { ok: true };
  return { ok: false, status: out.status, error: out.error };
}
