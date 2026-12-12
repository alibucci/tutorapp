import { homeworkDone } from "./homework";
import type { SkillMemory } from "./learningMemory";
import type { LearningState, Lesson } from "./types";

/**
 * The tutor's student page as one interface (F01-T10, UI/UX V2): Overview,
 * Progress and Materials, and the settings. Only arranging lives here - which tab, which page of
 * history, what waits for the tutor. Every state and reason comes from the
 * shared rules (evidence.ts, learningOutputs.ts, learningMemory.ts); nothing
 * here scores a learner.
 *
 * Pure, so `scripts/studentPage.test.mjs` can hold it to its word.
 */

export const STUDENT_TABS = [
  { id: "overview", label: "Overview" },
  { id: "progress", label: "Progress" },
  { id: "materials", label: "Materials" },
] as const;

/**
 * The student page's sections: the three tabs, and the settings, opened from
 * the header rather than as a fourth tab (UI/UX V2, Student Settings).
 */
export type StudentTab = (typeof STUDENT_TABS)[number]["id"] | "settings";

/**
 * Where the sections lived before V2, so a link made then still lands in the
 * same content: Learning is now Progress, History is Materials, Profile is
 * the settings.
 */
const OLD_TABS: Record<string, StudentTab> = { learning: "progress", history: "materials", profile: "settings" };

/**
 * The tab a URL asks for. Anything else - no tab, a typo - is the overview,
 * so every link to the student page made before the tabs still lands
 * somewhere sensible.
 */
export function readTab(value: string | string[] | undefined): StudentTab {
  const v = Array.isArray(value) ? value[0] : value;
  if (v === "settings") return "settings";
  if (v && v in OLD_TABS) return OLD_TABS[v];
  return STUDENT_TABS.find((t) => t.id === v)?.id ?? "overview";
}

/**
 * A link to one section. The overview is the bare student URL, as it always
 * was, so the address people already have stays the canonical one. `skill`
 * opens that topic's evidence on the Progress tab and scrolls to it; `page`
 * is a page of Materials.
 */
export function tabHref(studentId: string, tab: StudentTab, opts: { page?: number; skill?: string } = {}): string {
  const q = new URLSearchParams();
  if (tab !== "overview") q.set("tab", tab);
  if (tab === "materials" && opts.page && opts.page > 1) q.set("page", String(opts.page));
  if (tab === "progress" && opts.skill) q.set("skill", opts.skill);
  const query = q.toString();
  return `/student/${encodeURIComponent(studentId)}${query ? `?${query}` : ""}${tab === "progress" && opts.skill ? `#${skillAnchor(opts.skill)}` : ""}`;
}

/** The element id a skill's row carries on the Progress tab. */
export const skillAnchor = (skillId: string) => `skill-${skillId}`;

/**
 * Where the child's own open plan lives, for the student page's one link out
 * of the tabs (F14-T02). Only a child's own plan is linked: a group plan is
 * read on the group's page, not here.
 */
export function planHref(plan: { id: string; groupId?: string } | null | undefined): string | null {
  if (!plan || plan.groupId) return null;
  return `/plans/${plan.id}`;
}

// ---------------------------------------------------------------------------
// History, one page at a time
// ---------------------------------------------------------------------------

/** Rows per page of history: enough to scan, few enough to render quickly on a phone. */
export const HISTORY_PAGE_SIZE = 15;

/** A page number from the URL: a whole number from 1, or 1. */
export function readPage(value: string | string[] | undefined): number {
  const v = Array.isArray(value) ? value[0] : value;
  const n = Number(v);
  return Number.isInteger(n) && n >= 1 ? n : 1;
}

export type Page<T> = {
  items: T[];
  /** The page shown: the one asked for, kept within the pages there are. */
  page: number;
  pages: number;
  total: number;
  /** 1-based positions of the first and last rows shown; 0 when there are none. */
  first: number;
  last: number;
};

/**
 * One page of a list already in order. A page past the end shows the last
 * page rather than an empty one: a link from when there was more history
 * (a lesson since deleted) should still show something true.
 */
export function pageOf<T>(items: T[], page: number, size = HISTORY_PAGE_SIZE): Page<T> {
  const pages = Math.max(1, Math.ceil(items.length / size));
  const p = Math.min(Math.max(1, Math.floor(page) || 1), pages);
  const slice = items.slice((p - 1) * size, p * size);
  const first = slice.length ? (p - 1) * size + 1 : 0;
  return { items: slice, page: p, pages, total: items.length, first, last: first ? first + slice.length - 1 : 0 };
}

/** What a history row is, in the tutor's words. */
export function lessonKind(lesson: Pick<Lesson, "kind" | "module" | "review" | "mode" | "planCard">): string {
  // A content track, told apart from the delivery format below: the
  // scheduled programme's own lesson (module) and a live lesson taught from
  // a plan card (planCard) can each carry one, and a lesson with neither has
  // none to show - only then does "online"/"in the room" stand in for it.
  if (lesson.module || lesson.planCard?.storyId) return "Christianity";
  if (lesson.planCard?.characterId) return "Character Development";
  if (lesson.review) return "Smart Review";
  if (lesson.kind === "practice") return "extra homework";
  if (lesson.kind === "intro") return "note about the learner";
  return lesson.mode === "classroom" ? "in the room" : "online";
}

/** What this lesson is still waiting for, in the app's colours. */
export function nextStep(lesson: Lesson): { text: string; tone: string; href: string } {
  const base = `/lesson/${lesson.id}`;
  if (homeworkDone(lesson.homework)) {
    return { text: "Homework done", tone: "text-live", href: `${base}/review` };
  }
  if (lesson.homework?.sentAt) return { text: "Homework sent", tone: "t-muted", href: `${base}/review` };
  if (lesson.kind === "practice") return { text: "Send homework", tone: "text-warn", href: `${base}/review#homework` };
  if (lesson.summary) return { text: "Send homework", tone: "text-warn", href: `${base}/review#homework` };
  if (lesson.debrief.length) return { text: "Review", tone: "text-warn", href: `${base}/review` };
  // A note about the child has no lesson to record, only the questions.
  if (lesson.kind === "intro") return { text: "Record note", tone: "text-warn", href: `${base}/debrief` };
  // Not recorded, or interrupted: back to the recorder. Ended without a
  // debrief: straight to the debrief.
  if (!lesson.endedAt) {
    return { text: lesson.startedAt ? "Finish lesson" : "Not recorded", tone: "text-warn", href: base };
  }
  return { text: "Debrief", tone: "text-warn", href: `${base}/debrief` };
}

/** Whether a lesson is waiting for the tutor to do something. */
const waitsForTutor = (lesson: Lesson) => nextStep(lesson).tone === "text-warn";

// ---------------------------------------------------------------------------
// The suggested next step
// ---------------------------------------------------------------------------

export type SuggestedStep = {
  /** "intro": no lessons yet; "lesson": the newest lesson waits; "review": a Smart Review waits; "practice": worth going over. */
  kind: "intro" | "lesson" | "review" | "practice";
  text: string;
  /** Where the reason comes from, so a suggestion never reads like a fact. */
  why: string;
  href?: string;
  /** What the step rests on, where the app has the record (F14-T03 ranking). */
  lessonId?: string;
  skillId?: string;
  at?: string;
};

/**
 * At most three things worth doing next, most pressing first. It decides
 * nothing new: each item is something another part of the app already says
 * (the lesson list's next step, the Smart Reviews waiting for approval,
 * Smart Review's own picks), put in one place. A topic to go over is only
 * offered when nothing is waiting, so the page never nags with practice
 * while a lesson still needs its debrief.
 */
export function suggestedNext(input: {
  studentId: string;
  archived: boolean;
  /** The learner's lessons, newest first (store.ts listLessons). */
  lessons: Lesson[];
  /** Smart Reviews made and waiting for the tutor to check and send (overview.ts). */
  waiting: { id: string; title: string }[];
  /** Smart Review's picks (memory.ts pickForReview), with why each was picked. */
  picks: { skillId: string; topic: string; why: string }[];
}): SuggestedStep[] {
  if (input.archived) return [];
  const out: SuggestedStep[] = [];
  if (!input.lessons.length) {
    out.push({
      kind: "intro",
      text: "Write a short note about this learner",
      why: "No lessons yet, so there is nothing to build homework from.",
    });
  }
  const newest = input.lessons[0];
  if (newest && waitsForTutor(newest)) {
    const step = nextStep(newest);
    out.push({
      kind: "lesson",
      text: `${step.text}: ${newest.title}`,
      why: "The newest lesson is waiting for this.",
      href: step.href,
      lessonId: newest.id,
      at: newest.createdAt,
    });
  }
  for (const w of input.waiting) {
    if (out.length >= 3) break;
    if (w.id === newest?.id) continue;
    out.push({
      kind: "review",
      text: `Check and send: ${w.title}`,
      why: "A Smart Review made for you to approve.",
      href: `/lesson/${w.id}/review#homework`,
      lessonId: w.id,
    });
  }
  if (!out.length) {
    for (const p of input.picks.slice(0, 2)) {
      out.push({
        kind: "practice",
        text: `Go over ${p.topic}`,
        why: `Smart Review's pick: ${p.why}`,
        href: tabHref(input.studentId, "progress", { skill: p.skillId }),
        skillId: p.skillId,
      });
    }
  }
  return out.slice(0, 3);
}

// ---------------------------------------------------------------------------
// What the evidence says, without saying more than it does
// ---------------------------------------------------------------------------

/**
 * How much the rules can say about this learner yet:
 * - "none": no topics tracked at all (a new learner);
 * - "too_little": topics, but each only met or not yet assessed;
 * - "some": at least one topic the rules have read a state for.
 * The first two get one honest line, never empty lists that look like
 * "no strengths".
 */
export function insightLevel(states: LearningState[]): "none" | "too_little" | "some" {
  if (!states.length) return "none";
  return states.some((s) => s === "needs_practice" || s === "developing" || s === "demonstrated_strength") ? "some" : "too_little";
}

/** How many topics are in each state, every state present (0 when none). */
export function stateCounts(states: LearningState[]): Record<LearningState, number> {
  const out: Record<LearningState, number> = {
    insufficient_evidence: 0,
    introduced: 0,
    needs_practice: 0,
    developing: 0,
    demonstrated_strength: 0,
  };
  for (const s of states) out[s]++;
  return out;
}

export type Observation = {
  skillId: string;
  topic: string;
  at: string;
  /** "Lesson" or "Tutor's correction" (learningMemory.ts). */
  label: string;
  result: string;
  note?: string;
};

/**
 * The newest observations about the learner - what a lesson or the tutor
 * recorded on a topic - newest first. Games are left out: they are results,
 * shown with the practice figures, not observations.
 */
export function recentObservations(skills: SkillMemory[], limit = 4): Observation[] {
  return skills
    .flatMap((s) =>
      s.evidence
        .filter((e) => e.source === "lesson" || e.source === "tutor")
        .map((e) => ({ skillId: s.id, topic: s.topic, at: e.at, label: e.label, result: e.result, ...(e.note && { note: e.note }) })),
    )
    .sort((a, b) => b.at.localeCompare(a.at) || a.topic.localeCompare(b.topic))
    .slice(0, limit);
}
