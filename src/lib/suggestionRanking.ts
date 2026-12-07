import { LEVELS } from "./profile";
import { tabHref, type SuggestedStep } from "./studentPage";
import type { SuggestionView } from "./suggestions";
import type { SuggestionKind } from "./types";

/**
 * Ranking the tutor's suggestions (F14-T03, D44). The app already knows what
 * to offer: what a lesson is still waiting for (studentPage.ts `suggestedNext`)
 * and the profile changes the evidence raised (suggestions.ts
 * `suggestionsForTutor`). This file only decides the order, from urgency and
 * the strength of the evidence behind each one - never a model, never a score.
 *
 * The rule, in code:
 * - urgency: a lesson or a Smart Review waiting on the tutor now comes first;
 *   then a profile decision the evidence rules raised (a level affects what
 *   the next lesson is built from); then everything else;
 * - strength: the evidence rules read many records, the tutor's own debrief
 *   words come next, a learner's one mention last; a waiting lesson carries no
 *   reading of the learner yet, while a made review carries some;
 * - ties keep the order the app raised them in, so the same records always
 *   give the same list.
 *
 * Every item says why it exists, where it came from, what is not known, and
 * where the tutor goes. Nothing here applies anything by itself.
 *
 * Pure, so `scripts/suggestionsRanking.test.mjs` can hold it to its word.
 */

/** One record a suggestion rests on, where the app has one. */
export type RankedEvidence = {
  at?: string;
  lessonId?: string;
  skillId?: string;
  quote?: string;
};

export type RankedSuggestion = {
  id: string;
  /** A profile change (SuggestionKind) or a next step. */
  kind: SuggestionKind | "lesson" | "review" | "practice";
  /** What to do, in the tutor's words: the proposed value, or the step. */
  text: string;
  /** Why the app raised it, as the rule that raised it wrote it. */
  why: string;
  /** Where it came from, in the tutor's words. Never a score. */
  source: string;
  /** What it rests on, where the app has the record. */
  evidence: RankedEvidence[];
  /** What is not known. Every suggestion says this. */
  uncertainty: string;
  /** When it is worth the tutor's attention, in words. */
  timing: string;
  /** Where accepting it goes: the shared operation's page, or the lesson. */
  href: string;
  /** The copilot entry for this learner, when that pilot is open. */
  copilotHref?: string;
  /** The stored suggestion, so the card can accept, edit or dismiss it. */
  suggestion?: SuggestionView;
  /** The suggested next step this was made from. */
  step?: SuggestedStep;
  /** Ordering only - never rendered. 3 waits on you now, 2 a profile decision, 1 quieter. */
  urgency: 1 | 2 | 3;
  /** Ordering only - never rendered. 3 many records, 2 your words or a made review, 1 one mention. */
  strength: 1 | 2 | 3;
};

export type RankedSuggestions = {
  items: RankedSuggestion[];
  /** Pending but no longer actionable: counted for the Profile tab link, never listed. */
  stale: number;
  /** Dismissed already: kept on the Profile tab to bring back, never repeated here. */
  dismissed: number;
  /** Ranked but over the card's limit. */
  more: number;
};

/** Said to the tutor above the list: the ordering rule, without a score. */
export const RANKING_RULE =
  "Waiting on you now comes first, then profile decisions from the evidence rules, then the rest. Within a group, stronger evidence first; ties keep the order the app raised them in.";

const LEVEL_LABEL = new Map<string, string>(LEVELS.map((l) => [l.id, l.label]));

/** A level id as the tutor reads it; any other proposal as it is. */
const shownValue = (s: SuggestionView) => (s.kind === "level" ? (LEVEL_LABEL.get(s.proposed) ?? s.proposed) : s.proposed);

const copilotHref = (studentId: string) => `/copilot?student=${encodeURIComponent(studentId)}`;

/** A profile change: a decision, with the evidence already gathered for it. */
function profileItem(s: SuggestionView, studentId: string, copilotOpen: boolean): RankedSuggestion {
  const fromRules = s.source === "evidence_rules";
  const urgency: 1 | 2 = s.kind === "level" ? 2 : 1;
  const strength: 1 | 2 | 3 = fromRules ? 3 : s.basis === "tutor" ? 2 : 1;
  return {
    id: `suggestion:${s.id}`,
    kind: s.kind,
    text: shownValue(s),
    why: s.reason,
    source: fromRules ? "The evidence rules" : s.basis === "tutor" ? "Your debrief notes" : "A lesson summary",
    evidence: s.evidence,
    uncertainty: fromRules
      ? "A reading of the evidence so far, not a test result; the profile may still be right."
      : s.basis === "tutor"
        ? "Your words in one debrief; nothing has been changed on the profile."
        : "Heard in one lesson; it may be a one-off.",
    timing: urgency === 2 ? "Worth deciding before you plan" : "When you have a moment",
    href: `${tabHref(studentId, "profile")}#suggestions`,
    ...(copilotOpen && { copilotHref: copilotHref(studentId) }),
    suggestion: s,
    urgency,
    strength,
  };
}

type StepKind = Exclude<SuggestedStep["kind"], "intro">;

const STEP_SOURCE: Record<StepKind, string> = {
  lesson: "Your newest lesson",
  review: "A Smart Review made for you",
  practice: "Smart Review's pick",
};

const STEP_UNCERTAINTY: Record<StepKind, string> = {
  lesson: "The app only knows it is waiting; it has not read what happened in it.",
  review: "Made from the learner's evidence, not checked by you yet.",
  practice: "From the evidence rules so far; a topic to go over, not a test result.",
};

/** A next step: something the app can already point at. */
function stepItem(step: SuggestedStep & { kind: StepKind }, studentId: string, copilotOpen: boolean): RankedSuggestion {
  const waiting = step.kind === "lesson" || step.kind === "review";
  const evidence: RankedEvidence[] = [
    {
      ...(step.at && { at: step.at }),
      ...(step.lessonId && { lessonId: step.lessonId }),
      ...(step.skillId && { skillId: step.skillId }),
    },
  ].filter((e) => Object.keys(e).length > 0);
  return {
    id: `step:${step.kind}:${step.href ?? step.text}`,
    kind: step.kind,
    text: step.text,
    why: step.why,
    source: STEP_SOURCE[step.kind],
    evidence,
    uncertainty: STEP_UNCERTAINTY[step.kind],
    timing: waiting ? "Waiting on you now" : "When you have a moment",
    href: step.href ?? tabHref(studentId, "overview"),
    ...(copilotOpen && { copilotHref: copilotHref(studentId) }),
    step,
    urgency: waiting ? 3 : 1,
    strength: step.kind === "lesson" ? 1 : 2,
  };
}

/**
 * Both queues as one ranked list. The tutor's own decisions are not reordered
 * silently: a stale suggestion is left to the Profile tab with its reason, and
 * a dismissed one stays there too, never coming back here on the same
 * evidence (suggestions.ts `raiseSuggestions` does that part).
 */
export function rankSuggestions(input: {
  studentId: string;
  /** Straight from suggestions.ts `suggestionsForTutor`. */
  queue: { pending: SuggestionView[]; dismissed: SuggestionView[] };
  /** Straight from studentPage.ts `suggestedNext`. */
  steps: SuggestedStep[];
  /** Whether the copilot pilot is open for this tutor: only then a valid entry. */
  copilotOpen?: boolean;
  /** Most items the card shows; the rest are counted, not dropped silently. */
  limit?: number;
}): RankedSuggestions {
  const roster: { item: RankedSuggestion; arrival: number }[] = [];
  let arrival = 0;
  for (const step of input.steps) {
    if (step.kind === "intro") continue;
    roster.push({ item: stepItem(step as SuggestedStep & { kind: StepKind }, input.studentId, Boolean(input.copilotOpen)), arrival: arrival++ });
  }
  for (const s of input.queue.pending) {
    if (s.stale) continue;
    roster.push({ item: profileItem(s, input.studentId, Boolean(input.copilotOpen)), arrival: arrival++ });
  }
  roster.sort((a, b) => b.item.urgency - a.item.urgency || b.item.strength - a.item.strength || a.arrival - b.arrival);
  const items = roster.map((r) => r.item);
  const limit = input.limit && input.limit > 0 ? input.limit : items.length;
  return {
    items: items.slice(0, limit),
    stale: input.queue.pending.filter((s) => Boolean(s.stale)).length,
    dismissed: input.queue.dismissed.length,
    more: Math.max(0, items.length - limit),
  };
}
