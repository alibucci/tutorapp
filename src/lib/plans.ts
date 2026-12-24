import { randomUUID } from "crypto";
import { backgroundRecordOpen } from "./agency";
import { FIT_STEP, PROPOSE_MAX } from "./planShared";
import { after } from "next/server";
import { getSession, type Session } from "./auth";
import { buildCharacterSlides, cardById as characterCardById, characterGoal, characterOpenTo } from "./character";
import { interestsOf } from "./exercises";
import { keepApproved, keepHistory, replaceActivity, spliceActivitySlides } from "./blueprint";
import { learnerRefs } from "./differentiation";
import { failureKind } from "./llm";
import { leaksToScreen } from "./lessonCheck";
import { shortenWish, shorterEnough, toShorten } from "./deckQuality";
import {
  asMaterials,
  buildBlueprint,
  buildMaterials,
  rebuildActivity,
  rebuildSlide,
  reviewLanguage,
  suggestMonth,
  writeActivitySlides,
  type Learner,
} from "./lessonPlan";
import {
  getCardRevisions,
  getGroup,
  getLesson,
  getPlan,
  getStudent,
  getTutor,
  listLessons,
  listPlans,
  updateLesson,
  updatePlan,
} from "./store";
import * as memoryRules from "./memory";
import { canDrawSlides, drawForCard, dropUnused, picturesOn } from "./planImages";
import { childMemory } from "./planMemory";
import { learnerFacts, plannerLearner } from "./learnerContext";
import { approvedPlan, discardedPlan, draftPlan, editedProposal, maskNames } from "./planEngine";
import { decidedAdaptation, derivedAdaptation, type AdaptationDecision } from "./planAdaptation";
import { cardObjectives, hasStructure, nextObjectives } from "./planObjectives";
import { legacyPlanWishes } from "./profile";
import { resourceContext } from "./resources";
import { sourceGapsAfter } from "./resourceGrounding";
import { buildStorySlides, storyFor, storyOpen } from "./storySlides";
import { teachingFor, type Teaching } from "./teaching";
import { planEngineOpenTo, plansOpenTo } from "./tutorList";
import { SUGGEST_BATCH, type PlanHorizon } from "./planHorizon";
import type { BuildStats, Lesson, LessonBlueprint, LessonMaterials, LessonPlan, LiveCheck, PlanAdaptation, PlanBrief, PlanCard, Slide, Student, StudentGroup } from "./types";
import { newTally, tallied, withUsage } from "./usage";
import { lessonProposal, proposedSlide, rewrittenLesson, type LessonProposal } from "./slideProposal";
import { heldAfter, SLIDES_MAX } from "./slideSave";
import { keepVersion } from "./slideRevisions";
import { planPointRefs } from "./lessonContext";
import { taughtFromCard, withEnd } from "./taughtFrom";
import { deliveryOf, type Delivery } from "./lessonDelivery";
import { settleChecks } from "./checkVersions";
import { themeFor } from "./deckTheme";
import { variantsFor } from "./deckCompose";

/**
 * Lesson plans: who may see one, who it is for, and the slow work of writing
 * them, which runs after the request that asked for it has answered.
 */

export const DURATIONS = [30, 45, 60] as const;
export const MONTH_DEFAULT = 8;
export const MONTH_MAX = 12;
/** A board holds at most this many upcoming lessons: planned, not yet taught. */
export const CARDS_MAX = 60;
/**
 * And at most this many cards in all, taught ones included: one plan is one
 * file, read whole on every visit. Taught lessons used to count towards the
 * 60 as well, so a long-running plan filled up and new suggestions were cut
 * off without a word (F08-T02, H072).
 */
export const BOARD_MAX = 150;

/** How many more cards fit on a board, upcoming and in all. */
export function roomOn(plan: Pick<LessonPlan, "cards">): number {
  const upcoming = plan.cards.filter((c) => c.status === "planned").length;
  return Math.max(0, Math.min(CARDS_MAX - upcoming, BOARD_MAX - plan.cards.length));
}

/** Why nothing more fits, for the tutor. */
export function fullBoardMessage(plan: Pick<LessonPlan, "cards">): string {
  return plan.cards.length >= BOARD_MAX
    ? `This board is full (${BOARD_MAX} lessons). Archive it and start a new plan.`
    : `A plan holds at most ${CARDS_MAX} lessons still to teach. Teach some first, or remove ones you will not use.`;
}

/** The plan, for the tutor who owns it and is on the release list. */
export async function planFor(id: string): Promise<{ session: Session; plan: LessonPlan } | null> {
  const session = await getSession();
  if (session?.role !== "tutor") return null;
  const plan = await getPlan(id);
  if (!plan || plan.tutorId !== session.id) return null;
  if (!(await plansOpenTo(session.id))) return null;
  return { session, plan };
}

/** The children a plan is for: one, or a saved group's. Archived ones are left out. */
export async function studentsOf(plan: Pick<LessonPlan, "studentId" | "groupId">): Promise<{
  students: Student[];
  group?: StudentGroup;
}> {
  if (plan.studentId) {
    const s = await getStudent(plan.studentId);
    return { students: s && !s.archivedAt ? [s] : [] };
  }
  const group = plan.groupId ? await getGroup(plan.groupId) : null;
  if (!group) return { students: [] };
  const all = await Promise.all(group.studentIds.map((id) => getStudent(id)));
  return { students: all.filter((s): s is Student => Boolean(s && !s.archivedAt)), group };
}

/** A plan's display name: the child's, or the group's. */
export async function planName(plan: LessonPlan): Promise<string> {
  const { students, group } = await studentsOf(plan);
  return group?.name ?? students[0]?.name ?? "Plan";
}

/**
 * The children as the planner sees them. Their practice record goes in too,
 * with every name in the group kept out of it: an answer that mentions a
 * child is dropped, not sent.
 */
export async function learnersOf(students: Student[]): Promise<Learner[]> {
  const now = new Date().toISOString();
  const hide = students.map((s) => s.name);
  return Promise.all(
    students.map(async (s) =>
      plannerLearner(learnerFacts(s.profile, await interestsOf(s)), childMemory(s.skills ?? [], { now, hide }, memoryRules)),
    ),
  );
}

/**
 * The tutor's teaching defaults with the children's own versions applied.
 * Read fresh at each build, so a change in the account counts from the next
 * one. Kept apart from the learners: it is the tutor's, not the child's.
 */
export async function teachingOf(tutorId: string, students: Student[]): Promise<Teaching> {
  const tutor = await getTutor(tutorId);
  return teachingFor(tutor?.teaching, students.map((s) => s.teaching));
}

/**
 * Topics the children have already had: what their lessons covered, and what
 * is already on the board. A new plan does not repeat them.
 */
export async function topicsHad(plan: LessonPlan, students: Student[]): Promise<string[]> {
  const fromLessons = (
    await Promise.all(students.map((s) => listLessons(s.id)))
  ).flatMap((lessons) => lessons.flatMap((l) => l.summary?.covered ?? []));
  const fromBoard = plan.cards.flatMap((c) => [c.topic, ...(c.covered ?? [])]);
  return [...new Set([...fromLessons, ...fromBoard].map((t) => t.trim()).filter(Boolean))].slice(-60);
}

/**
 * Whether a plan still occupies its student/group's one slot (F08-T02).
 * Absent lifecycle = legacy plan, open iff not archived - unchanged
 * behaviour. Paused counts as open (otherwise pausing would free the slot
 * and a second plan could be created); completed and superseded don't.
 */
export function isOpenPlan(p: Pick<LessonPlan, "archivedAt" | "lifecycle">): boolean {
  if (p.archivedAt) return false;
  return p.lifecycle !== "completed" && p.lifecycle !== "superseded";
}

/**
 * Whether a plan may generate new work (F08-T06 finding, 8 Dec 2026): a
 * paused plan still holds its slot, so it is "open" for isOpenPlan, but it
 * must not spend a model call or add cards until the tutor resumes it.
 */
export function generationOpen(p: Pick<LessonPlan, "archivedAt" | "lifecycle">): boolean {
  return isOpenPlan(p) && p.lifecycle !== "paused";
}

export type LifecycleAction = "pause" | "resume" | "complete";

/**
 * Which lifecycle changes a plan offers now (F08, prototype 12 change 8):
 * pause an open plan, resume a paused one, complete either. An archived
 * plan is restored first; a completed or replaced one is closed for good; a
 * draft is approved or archived, never completed.
 */
export function lifecycleActions(p: Pick<LessonPlan, "archivedAt" | "lifecycle">): LifecycleAction[] {
  if (p.archivedAt || p.lifecycle === "completed" || p.lifecycle === "superseded") return [];
  if (p.lifecycle === "paused") return ["resume", "complete"];
  if (p.lifecycle === "draft") return ["pause"];
  return ["pause", "complete"];
}

const LIFECYCLE_REFUSED: Record<LifecycleAction, string> = {
  pause: "Only an open plan can be paused.",
  resume: "Only a paused plan can be resumed.",
  complete: "Only an open or paused plan can be completed. A draft can be archived instead.",
};

/**
 * Pause, resume or complete a plan, in one write that checks the plan as it
 * is now. Every change is logged with who made it. Resuming returns the plan
 * to what it was before the pause (a draft stays a draft). Completing is
 * final, as restore already treats it: the plan keeps its lessons, frees its
 * child's or group's slot for a new plan, and is never reopened.
 */
export async function changePlanLifecycle(
  id: string,
  action: LifecycleAction,
  by: string,
): Promise<{ plan: LessonPlan } | { error: string; status: number }> {
  const refused = { error: "" };
  const at = new Date().toISOString();
  const plan = await updatePlan(id, (current) => {
    if (!lifecycleActions(current).includes(action)) {
      refused.error = LIFECYCLE_REFUSED[action];
      return null;
    }
    const before = current.lifecycle;
    const lastPause = [...(current.lifecycleLog ?? [])].reverse().find((e) => e.to === "paused");
    const to: NonNullable<LessonPlan["lifecycle"]> =
      action === "pause" ? "paused" : action === "complete" ? "completed" : (lastPause?.from ?? "active");
    return {
      lifecycle: to,
      lifecycleLog: [...(current.lifecycleLog ?? []), { from: before ?? "active", to, at, by }].slice(-50),
    };
  });
  if (refused.error) return { error: refused.error, status: 409 };
  if (!plan) return { error: "No such plan.", status: 404 };
  return { plan };
}

function matchesWho(p: LessonPlan, who: { studentId?: string; groupId?: string }): boolean {
  return Boolean((who.studentId && p.studentId === who.studentId) || (who.groupId && p.groupId === who.groupId));
}

/**
 * The open plan for a child or a group, if there is one. Resolves to the
 * newest by createdAt among open matches (F08-T02 fix) rather than the
 * first one listed - deterministic even if more than one ever exists,
 * which the create/restore guards below now prevent going forward.
 */
export async function activePlan(tutorId: string, who: { studentId?: string; groupId?: string }) {
  const open = (await listPlans(tutorId)).filter((p) => isOpenPlan(p) && matchesWho(p, who));
  return open.sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
}

/**
 * The lessons the plan's cards were taught from, for reading what their
 * checks recorded (F08-T03). A card remembers the last lesson taught from
 * it, so a group's check is read once, not once per child who was there.
 */
export async function taughtLessonsOf(plan: Pick<LessonPlan, "cards">): Promise<Lesson[]> {
  const ids = [...new Set(plan.cards.flatMap((c) => (c.lessonId ? [c.lessonId] : [])))];
  const found = await Promise.all(ids.map((id) => getLesson(id)));
  return found.filter((l): l is Lesson => Boolean(l));
}

type PrereqItem = { id: string; prerequisiteIds?: string[] };

function hasPrerequisiteCycle(items: PrereqItem[]): boolean {
  const byId = new Map(items.map((i) => [i.id, i.prerequisiteIds ?? []]));
  const visiting = new Set<string>();
  const done = new Set<string>();
  const visit = (id: string): boolean => {
    if (done.has(id)) return false;
    if (visiting.has(id)) return true;
    visiting.add(id);
    for (const pid of byId.get(id) ?? []) {
      if (byId.has(pid) && visit(pid)) return true;
    }
    visiting.delete(id);
    done.add(id);
    return false;
  };
  for (const id of byId.keys()) {
    if (visit(id)) return true;
  }
  return false;
}

/**
 * Validation helper (F08-T02, H072's "must change" list): problems with one
 * level's worth of milestones or objectives - a prerequisite id outside this
 * same set (no cross-level or cross-plan prerequisites), or the set forming
 * a loop. Empty when clean. Pure; not wired into a route yet - there is no
 * writer for these fields until the generation engine (T02's later slices).
 */
export function prerequisiteProblems(items: PrereqItem[]): string[] {
  const ids = new Set(items.map((i) => i.id));
  const problems: string[] = [];
  for (const item of items) {
    for (const pid of item.prerequisiteIds ?? []) {
      if (!ids.has(pid)) problems.push(`${item.id}: prerequisite ${pid} is not in this set.`);
    }
  }
  if (hasPrerequisiteCycle(items)) problems.push("Prerequisites form a loop.");
  return problems;
}

export function newCard(fields: Partial<PlanCard> & Pick<PlanCard, "topic">): PlanCard {
  return {
    id: randomUUID(),
    words: [],
    goal: "",
    source: "tutor",
    status: "planned",
    updatedAt: new Date().toISOString(),
    ...fields,
  };
}

/** The first card not yet taught: what the board marks "today". */
export function todayCard(plan: LessonPlan): PlanCard | undefined {
  return plan.cards.find((c) => c.status === "planned");
}

/** Change one card under the plan's lock. Null when the card is gone. */
export async function updateCard(
  planId: string,
  cardId: string,
  change: (card: PlanCard, plan: LessonPlan) => Partial<PlanCard> | null,
  opts: { knownChecks?: readonly LiveCheck[] } = {},
): Promise<{ plan: LessonPlan; card: PlanCard } | null> {
  let result: PlanCard | undefined;
  const plan = await updatePlan(planId, (current) => {
    const card = current.cards.find((c) => c.id === cardId);
    if (!card) return null;
    const patch = change(card, current);
    if (!patch) {
      result = card;
      return null;
    }
    // A patch may keep updatedAt as it was: saving the pack is not an edit.
    result = { ...card, updatedAt: new Date().toISOString(), ...patch, id: card.id };
    // A quiz version never comes to mean another task (checkVersions.ts).
    if (patch.materials && patch.materials !== card.materials) {
      const settled = settleChecks(card, patch.materials, opts.knownChecks);
      result.materials = settled.materials;
      if (settled.checkHigh) result.checkHigh = settled.checkHigh;
      else delete result.checkHigh;
    }
    return { cards: current.cards.map((c) => (c.id === cardId ? result! : c)) };
  });
  return plan && result ? { plan, card: result } : null;
}

// ---------------------------------------------------------------------------
// Work in the background
// ---------------------------------------------------------------------------

const jobs = new Map<string, Promise<unknown>>();

/**
 * One job per key at a time: a second tap joins the first. Every model and
 * picture call in it is put down against the plan's tutor (and child).
 */
function once(key: string, plan: Pick<LessonPlan, "tutorId" | "studentId">, run: () => Promise<unknown>): void {
  if (jobs.has(key)) return;
  const job = withUsage({ purpose: "lesson_plan", tutorId: plan.tutorId, studentId: plan.studentId }, run)
    .catch((e) => console.error(`[plans] ${key}`, e))
    .finally(() => jobs.delete(key));
  jobs.set(key, job);
}

/**
 * A marker older than this was left by a server that restarted mid-job. A
 * build is two model calls (the design, then the slides), each of which may
 * wait for a slow model and then ask the fallback.
 */
const STALE_MS = 9 * 60_000;

export function isBuilding(card: PlanCard): boolean {
  return Boolean(card.building && Date.now() - Date.parse(card.building.since) < STALE_MS);
}

export function isSuggesting(plan: LessonPlan): boolean {
  return Boolean(plan.suggesting && Date.now() - Date.parse(plan.suggesting.since) < STALE_MS);
}

function message(e: unknown): string {
  return e instanceof Error ? e.message : "Something went wrong. Try again.";
}

/**
 * Suggest `count` more cards, after the request has answered. A horizon
 * longer than one call's worth (SUGGEST_BATCH) is asked for in turns, each
 * landing on the board as it comes and each knowing what the turn before
 * added; the plan is read again before every turn, so a pause or archive
 * meanwhile stops the rest. `horizon` is remembered as the tutor's choice.
 */
export async function startMonth(plan: LessonPlan, count: number, horizon?: PlanHorizon): Promise<LessonPlan | null> {
  // A paused plan builds nothing until the tutor resumes it (F08-T06 finding).
  if (!generationOpen(plan)) return null;
  const marked = await updatePlan(plan.id, {
    suggesting: { since: new Date().toISOString() },
    suggestError: undefined,
    ...(horizon && { horizon }),
  });
  after(() =>
    once(`month:${plan.id}`, plan, async () => {
      try {
        let left = count;
        while (left > 0) {
          const batch = Math.min(SUGGEST_BATCH, left);
          // Each turn is fresh work: the "Planning…" state must not go stale between turns.
          if (left < count) await updatePlan(plan.id, { suggesting: { since: new Date().toISOString() } });
          const added = await suggestTurn(plan, batch);
          left -= batch;
          if (added === 0) break;
        }
        await updatePlan(plan.id, { suggesting: undefined });
      } catch (e) {
        await updatePlan(plan.id, { suggesting: undefined, suggestError: message(e) });
      }
    }),
  );
  return marked;
}

/** One model call's worth of suggestions, written to the board. Returns how many were kept. */
async function suggestTurn(plan: LessonPlan, count: number): Promise<number> {
  const fresh = (await getPlan(plan.id)) ?? plan;
  // Paused, archived or completed since the request: nothing more is added.
  if (!generationOpen(fresh)) return 0;
  // F17-T05: the plan's own tutor and agency, verified as the job runs.
  if (!(await backgroundRecordOpen(fresh.tutorId))) return 0;
  const { students, group } = await studentsOf(fresh);
  // A plan with an approved structure plans its lessons from its next
  // objectives (F08-T02), for tutors the engine is open to.
  const structured = hasStructure(fresh) && (await planEngineOpenTo(fresh.tutorId));
  // The tutor may have typed a child's name into an objective: masked before it goes out.
  const names = students.map((s) => s.name);
  const objectives = structured
    ? nextObjectives(fresh, count).map((o) => ({
        ...o,
        text: maskNames(o.text, names),
        ...(o.successCriteria && { successCriteria: maskNames(o.successCriteria, names) }),
      }))
    : undefined;
  if (objectives && !objectives.length) {
    throw new Error("Every objective in this plan already has its lessons. Draft the next part of the plan first.");
  }
  const cards = await suggestMonth({
    groupObjectives: group?.objectives,
    learners: await learnersOf(students),
    count,
    minutes: fresh.durationMinutes,
    parentWishes: legacyPlanWishes(fresh.parentWishes, students.map((s) => s.profile)),
    had: await topicsHad(fresh, students),
    teaching: await teachingOf(fresh.tutorId, students),
    ...(objectives && { objectives }),
  });
  if (!cards.length) throw new Error("No lesson came back that fits the plan. Try again.");
  let keptCount = 0;
  await updatePlan(plan.id, (current) => {
    // Room is counted again here: the board may have changed meanwhile.
    const kept = cards.slice(0, roomOn(current)).map((c) => newCard({ ...c, source: "ai" }));
    keptCount = kept.length;
    const board = [...current.cards, ...kept];
    const left = cards.length - kept.length;
    return {
      cards: board,
      ...(left > 0 && { suggestError: `${left} suggested lesson${left === 1 ? " was" : "s were"} left out: ${fullBoardMessage({ cards: board })}` }),
    };
  });
  return keptCount;
}

// ---------------------------------------------------------------------------
// The plan engine (F08-T02): a structure drafted, then approved by the tutor
// ---------------------------------------------------------------------------

export function isDrafting(plan: Pick<LessonPlan, "drafting">): boolean {
  return Boolean(plan.drafting && Date.now() - Date.parse(plan.drafting.since) < STALE_MS);
}

/**
 * Draft goals, milestones and objectives for a plan, after the request has
 * answered. Only one draft at a time: asking again while one is being
 * drafted changes nothing. The draft lands as `proposal`; until the tutor
 * approves it the plan is as it was, and a draft that fails leaves the plan
 * as it was too, with the reason in `draftError`.
 */
export async function startDraft(plan: LessonPlan, brief: PlanBrief): Promise<{ plan: LessonPlan | null; started: boolean }> {
  // A paused plan drafts nothing until the tutor resumes it (F08-T06 finding).
  if (!generationOpen(plan)) return { plan: null, started: false };
  const id = randomUUID();
  const mark = { started: false };
  const marked = await updatePlan(plan.id, (current) => {
    if (isDrafting(current)) return null;
    mark.started = true;
    return { drafting: { since: new Date().toISOString(), id }, draftError: undefined };
  });
  if (!mark.started) return { plan: marked, started: false };
  after(() =>
    once(`draft:${plan.id}`, plan, async () => {
      // Only the draft this request started may land or fail: a newer one wins.
      const mine = (current: LessonPlan) => current.drafting?.id === id;
      try {
        const fresh = (await getPlan(plan.id)) ?? plan;
        // F17-T05: the plan's own tutor and agency, verified as the job runs.
        if (!(await backgroundRecordOpen(fresh.tutorId))) return;
        const { students, group } = await studentsOf(fresh);
        const proposal = await draftPlan({
          id,
          brief,
          learners: await learnersOf(students),
          names: students.map((s) => s.name),
          minutes: fresh.durationMinutes,
          had: await topicsHad(fresh, students),
          teaching: await teachingOf(fresh.tutorId, students),
          groupObjectives: group?.objectives,
          parentWishes: legacyPlanWishes(fresh.parentWishes, students.map((s) => s.profile)),
          now: new Date().toISOString(),
        });
        await updatePlan(plan.id, (current) => (mine(current) ? { proposal, drafting: undefined } : null));
      } catch (e) {
        const why = `Could not draft the plan: ${planFailure(e)}`;
        await updatePlan(plan.id, (current) => (mine(current) ? { drafting: undefined, draftError: why } : null));
      }
    }),
  );
  return { plan: marked, started: true };
}

/** Approve the plan's proposal: one locked write, and a no-op the second time. */
export async function approveProposal(planId: string, proposalId: string): Promise<{ plan: LessonPlan | null; error?: string; already?: boolean }> {
  const out: { error?: string; already?: boolean } = {};
  const plan = await updatePlan(planId, (current) => {
    const r = approvedPlan(current, proposalId, new Date().toISOString());
    if ("error" in r) out.error = r.error;
    if ("already" in r) out.already = true;
    return "patch" in r ? r.patch : null;
  });
  return { plan, ...out };
}

/**
 * Save the tutor's changes to the plan's proposal, if it is still the one
 * they were looking at. A change that would break the structure is refused
 * with the reasons, and the draft stays as it was.
 */
export async function editProposal(
  planId: string,
  proposalId: string,
  edit: { goals?: unknown; milestones?: unknown; objectives?: unknown },
): Promise<{ plan: LessonPlan | null; error?: string; problems?: string[] }> {
  const out: { error?: string; problems?: string[] } = {};
  const plan = await updatePlan(planId, (current) => {
    if (!current.proposal || current.proposal.id !== proposalId) {
      out.error = "This draft is no longer the current one. Open the plan again.";
      return null;
    }
    const r = editedProposal(current.proposal, edit, new Date().toISOString());
    if ("error" in r) {
      out.error = r.error;
      if (r.problems) out.problems = r.problems;
      return null;
    }
    return { proposal: r.proposal };
  });
  return { plan, ...out };
}

/** Put the plan's proposal away without changing anything else. */
export async function discardProposal(planId: string, proposalId: string): Promise<{ plan: LessonPlan | null; error?: string }> {
  const out: { error?: string } = {};
  const plan = await updatePlan(planId, (current) => {
    const r = discardedPlan(current, proposalId);
    if ("error" in r) out.error = r.error;
    return "patch" in r ? r.patch : null;
  });
  return { plan, ...out };
}

// ---------------------------------------------------------------------------
// Adapting an approved plan (F08-T04)
// ---------------------------------------------------------------------------

/**
 * Read what the plan's lessons recorded and, when an objective is met, save
 * a suggestion to skip it. No model call, nothing applied, and asking again
 * for the same objective adds no second suggestion. Proposing is lazy on
 * purpose: a plan nobody looks at costs nothing.
 */
export async function proposeAdaptation(
  planId: string,
): Promise<{ plan: LessonPlan | null; proposal?: PlanAdaptation; existing?: PlanAdaptation }> {
  const plan = await getPlan(planId);
  if (!plan) return { plan: null };
  const lessons = await taughtLessonsOf(plan);
  const now = new Date().toISOString();
  const out: { proposal?: PlanAdaptation; existing?: PlanAdaptation } = {};
  const updated = await updatePlan(planId, (current) => {
    const derived = derivedAdaptation(current, lessons, now);
    if (!derived) return null;
    if ("existing" in derived) {
      out.existing = derived.existing;
      return null;
    }
    out.proposal = derived.proposal;
    return { adaptations: [...(current.adaptations ?? []), derived.proposal] };
  });
  return { plan: updated ?? plan, ...out };
}

/** The tutor approves or rejects one waiting suggestion. Only approval applies anything. */
export async function decideAdaptation(
  planId: string,
  proposalId: string,
  decision: AdaptationDecision,
  now = new Date().toISOString(),
): Promise<{ plan: LessonPlan | null; error?: string }> {
  const out: { error?: string } = {};
  // F08-T06: the plan's structure may be unchanged while its evidence moved.
  // Read the checks as they are now, so a corrected check makes the waiting
  // suggestion stale instead of applying a skip the evidence no longer supports.
  const before = await getPlan(planId);
  const lessons = before ? await taughtLessonsOf(before) : [];
  const plan = await updatePlan(planId, (current) => {
    const r = decidedAdaptation(current, proposalId, decision, now, lessons);
    if ("error" in r) out.error = r.error;
    return "patch" in r ? r.patch : null;
  });
  return { plan, ...out };
}

/**
 * Write a card's materials, after the request has answered: its blueprint
 * first (one model call), then the slides and sheets written from it (a
 * second). A rebuild keeps the slides the tutor changed by hand where they
 * are, and the blueprint it replaces in the card's history. An approved
 * blueprint is not designed again unless the tutor asks for something new:
 * only its materials are rewritten.
 */
/** A card's lesson length: its own when the tutor set one for it, else the plan's. */
export function lessonMinutes(plan: Pick<LessonPlan, "durationMinutes">, card: Pick<PlanCard, "brief">): number {
  return card.brief?.minutes ?? plan.durationMinutes;
}

/** A group's learner letters, each tied to its student id here (differentiation.ts). */
export function refsOf(students: Student[]) {
  return learnerRefs(students.map((s) => ({ id: s.id, level: s.profile?.level })));
}

/**
 * Write a card's materials, after the request has answered: its blueprint
 * first (one model call), then the slides and sheets written from it (a
 * second). A rebuild keeps the slides the tutor changed by hand where they
 * are, and the blueprint it replaces in the card's history.
 *
 * - An approved blueprint is not designed again unless the tutor asks for
 *   something new: only its materials are written (F03-T05).
 * - `outline`: the blueprint only, for the tutor to see, edit and approve
 *   before any slide is written. The materials, if any, are left alone; the
 *   checks say they no longer match.
 * - If the design step fails on a card that never had a design, the slides
 *   are written without one, the way lessons were made before, and the card
 *   says so. On a card that had one, nothing changes and the tutor is told.
 */
/** Why the plan step failed, for the tutor: what happened and what to do, no internals. */
export function planFailure(e: unknown): string {
  switch (failureKind(e)) {
    case "timeout":
    case "busy":
    case "unreachable":
      return "the writing service (DeepSeek) is busy or did not answer in time. Wait a minute.";
    case "truncated":
      return "the plan came out too long to finish. Try a shorter lesson, or fewer wishes for it.";
    case "invalid":
      return "the plan came back in a shape the app could not use, twice.";
    default:
      return message(e);
  }
}

export async function startBuild(
  planId: string,
  cardId: string,
  opts: { wish?: string; keepEdited?: boolean; outline?: boolean } = {},
): Promise<PlanCard | null> {
  // One build per card at a time (F04 safeguard D): a second press while one
  // runs here joins it, and nothing is marked or asked twice.
  if (jobs.has(`build:${cardId}`)) {
    return (await getPlan(planId))?.cards.find((c) => c.id === cardId) ?? null;
  }
  const marked = await updateCard(planId, cardId, () => ({
    building: { since: new Date().toISOString(), step: "Planning the lesson" },
    buildError: undefined,
  }));
  if (!marked) return null;
  const scope: BuildStats["scope"] = opts.outline ? "outline" : "lesson";
  after(() =>
    once(`build:${cardId}`, marked.plan, async () => {
      // What this build takes, from the usage log's own figures (F04
      // safeguard F): kept on the card for a baseline, never a target.
      const tally = newTally();
      const started = Date.now();
      const steps: BuildStats["steps"] = [];
      let lap = started;
      const step = (name: string) => {
        const now = Date.now();
        steps.push({ step: name, ms: now - lap });
        lap = now;
      };
      const stats = (outcome: BuildStats["outcome"], extra: Partial<BuildStats> = {}): BuildStats => ({
        at: new Date().toISOString(),
        scope,
        outcome,
        ms: Date.now() - started,
        steps: [...steps],
        calls: tally.calls,
        retries: tally.failed,
        inputTokens: tally.inputTokens,
        outputTokens: tally.outputTokens,
        costUsd: tally.costUsd,
        ...extra,
      });
      await tallied(tally, async () => {
      try {
        const plan = await getPlan(planId);
        const card = plan?.cards.find((c) => c.id === cardId);
        if (!plan || !card) return;
        // F17-T05: the plan's own tutor and agency, verified as the job runs.
        if (!(await backgroundRecordOpen(plan.tutorId))) return;
        const { students, group } = await studentsOf(plan);
        if (card.story) {
          await buildStoryCard(plan, card, students);
          step("slides");
          // Stats are not a change to the lesson: the offline file stays fresh.
          await updateCard(planId, cardId, (now) => ({ buildStats: stats("complete"), updatedAt: now.updatedAt }));
          return;
        }
        if (card.character) {
          await buildCharacterCard(plan, card, students);
          step("slides");
          await updateCard(planId, cardId, (now) => ({ buildStats: stats("complete"), updatedAt: now.updatedAt }));
          return;
        }
        const current = card.materials?.slides ?? [];
        const keep = opts.keepEdited === false
          ? []
          : current.flatMap((slide, index) => (slide.editedAt ? [{ index, slide }] : []));
        const learners = await learnersOf(students);
        const teaching = await teachingOf(plan.tutorId, students);
        const minutes = lessonMinutes(plan, card);
        // The tutor's attached textbook pages, as quoted data (F09); undefined when none.
        const sources = await resourceContext(plan, card);
        const approved = !opts.outline && keepApproved(card.blueprint, opts.wish);
        let design: { blueprint?: LessonBlueprint; topic: string; words: string[]; goal: string };
        if (approved) {
          design = { blueprint: card.blueprint, topic: card.topic, words: card.words, goal: card.goal };
        } else {
          try {
            design = await buildBlueprint({
              learners,
              minutes,
              card,
              parentWishes: legacyPlanWishes(plan.parentWishes, students.map((s) => s.profile)),
              had: (await topicsHad(plan, students)).filter((t) => t !== card.topic),
              wish: opts.wish,
              previous: card.blueprint,
              teaching,
              refs: refsOf(students),
              brief: card.brief,
              groupObjectives: group?.objectives,
              objectives: cardObjectives(card, plan),
              resources: sources,
            });
          } catch (e) {
            // No quiet fallback to the older way of writing a lesson (F04-T06,
            // H019): slides without a plan looked finished and were not. The
            // build stops, says why in plain words, and leaves the card as it
            // was, so pressing the button again is safe.
            console.error(`[plans] blueprint for ${cardId} (${failureKind(e)})`, e);
            throw new Error(`The lesson plan could not be made: ${planFailure(e)} Your lesson is as it was - press the button again to try once more.`, { cause: e });
          }
          step("plan");
        }
        if (opts.outline && design.blueprint) {
          const outline = design.blueprint;
          await updateCard(planId, cardId, (now) => ({
            topic: design.topic,
            words: design.words,
            goal: design.goal,
            blueprint: outline,
            blueprintHistory: keepHistory(now.blueprintHistory, now.blueprint),
            building: undefined,
            buildStats: stats("complete"),
          }));
          return;
        }
        await updateCard(planId, cardId, () => ({ building: { since: new Date().toISOString(), step: "Writing the slides" } }));
        const built = await buildMaterials({
          learners,
          // An approved outline is written at its own length; a changed
          // lesson length is shown by the checks, not designed around.
          minutes: approved && design.blueprint ? design.blueprint.minutes : minutes,
          card: { ...card, topic: design.topic, words: design.words, goal: design.goal },
          blueprint: design.blueprint,
          wish: opts.wish,
          keep,
          current: opts.wish ? current : undefined,
          // Checks written again for the same activity keep their ids.
          previous: current,
          teaching,
          brief: card.brief,
          resources: sources,
          theme: card.theme,
        }).catch((e) => {
          // Said plainly: nothing on the card changed, the plan included.
          throw new Error(`The slides could not be written: ${message(e)} Your lesson is as it was.`);
        });
        step("slides");
        const old = card.materials;
        // Wan for a child's look, Pixabay for a teen's or adult's (F04-T04 stage 1, D46) - either may be off.
        // The colouring sheet is Wan-only and theme-independent (wanted()), so
        // Wan being on alone must still start drawing even for a teen/adult
        // lesson with Pixabay off, or no look at all.
        const drawing = picturesOn() || (await canDrawSlides(plan, card));
        const ages = students.map((x) => x.profile?.age).filter((n): n is number => typeof n === "number");
        const { recovery } = built;
        // Partial: the lesson is there, but part of it is plain where it was
        // meant to be more. Said in words.
        const outcome: BuildStats["outcome"] = recovery.fellBack || recovery.dropped ? "partial" : "complete";
        const counts = {
          slides: built.slides.length,
          ...(recovery.repaired && { repaired: recovery.repaired }),
          ...(recovery.fellBack && { fellBack: recovery.fellBack }),
        };
        // The lesson as it was, kept before the build replaces it (F06-T04).
        let replaced: LessonMaterials | undefined;
        const ref = { tutorId: plan.tutorId, planId, cardId };
        const written = await updateCard(planId, cardId, (now) => {
          replaced = now.materials;
          return {
            audience: { ages, ...(students[0]?.profile?.level && { level: students[0].profile.level }) },
            visibility: "private",
            topic: built.topic,
            words: built.words,
            goal: built.goal,
            // Replaced on every build: what this build reviewed, from the
            // results as they are now.
            review: built.review.length ? built.review : undefined,
            materials: asMaterials(built, opts.wish, design.blueprint),
            // Which excerpts this build was given, by reference (F09).
            sources: sources?.references,
            // What a must-use source could not give, said to the tutor (D32/D04).
            sourceGaps: sources ? sourceGapsAfter(sources.gaps, { slides: built.slides, blueprint: design.blueprint }) : undefined,
            buildNote: recovery.note || undefined,
            buildStats: stats(outcome, counts),
            // New slides: measured afresh, and any of them may be shortened once.
            rendered: undefined,
            fitted: undefined,
            // The design the materials were written from; the one it replaces is kept.
            ...(!approved && design.blueprint && {
              blueprint: design.blueprint,
              blueprintHistory: keepHistory(now.blueprintHistory, now.blueprint),
            }),
            // The slides are there and usable; pictures follow where drawing is on.
            building: drawing ? { since: new Date().toISOString(), step: "Drawing pictures" } : undefined,
          };
        });
        await keepVersion(ref, replaced, "before-build");
        await dropUnused(plan.tutorId, old);
        if (drawing) {
          await drawForCard(planId, cardId).catch((e) => console.error("[plan images]", e));
          step("pictures");
          const drawn = await updateCard(planId, cardId, () => ({ building: undefined, buildStats: stats(outcome, counts) }));
          await keepVersion(ref, drawn?.card.materials, "built");
        } else {
          await keepVersion(ref, written?.card.materials, "built");
        }
      } catch (e) {
        step("failed");
        const failure = failureKind(e instanceof Error && e.cause ? e.cause : e);
        await updateCard(planId, cardId, () => ({ building: undefined, buildError: message(e), buildStats: stats("failed", { failure }) }));
      }
      });
    }),
  );
  return marked.card;
}

/**
 * One activity of the outline designed again, in the request: a single call.
 * Every other part stays as it was; the new version needs approving again,
 * and the checks say the slides no longer match until they are rewritten.
 */
export async function remakeActivity(plan: LessonPlan, card: PlanCard, activityId: string, wish: string) {
  const bp = card.blueprint;
  if (!bp?.activities.some((a) => a.id === activityId)) return null;
  const { students } = await studentsOf(plan);
  const raw = await rebuildActivity({
    learners: await learnersOf(students),
    blueprint: bp,
    activityId,
    card,
    ...(wish && { wish }),
    teaching: await teachingOf(plan.tutorId, students),
  });
  return updateCard(plan.id, card.id, (now) => {
    // Changed under us while the model wrote: not laid over a newer version.
    if (now.blueprint?.version !== bp.version) return null;
    return {
      blueprint: replaceActivity(bp, activityId, raw),
      blueprintHistory: keepHistory(now.blueprintHistory, now.blueprint),
    };
  });
}

/**
 * One activity's slides written again from the outline as it is, as a
 * proposal (F06-T03): one call, and nothing changed in the lesson. Slides the
 * tutor changed by hand stay; the activity's quizzes keep their ids. The new
 * slides are held aside on the card (LessonMaterials.held) so that, accepted,
 * they come back with what only the server sets.
 */
export async function proposeActivitySlides(plan: LessonPlan, card: PlanCard, activityId: string): Promise<LessonProposal | null> {
  const bp = card.blueprint;
  const slides = card.materials?.slides ?? [];
  if (!bp?.activities.some((a) => a.id === activityId) || !card.materials) return null;
  const started = Date.now();
  const tally = newTally();
  const { students } = await studentsOf(plan);
  const fresh = await withUsage({ purpose: "regeneration", tutorId: plan.tutorId, studentId: plan.studentId }, () =>
    tallied(tally, async () =>
      writeActivitySlides({
        learners: await learnersOf(students),
        blueprint: bp,
        activityId,
        card,
        slides,
        teaching: await teachingOf(plan.tutorId, students),
        theme: card.theme,
      }),
    ),
  );
  const after = spliceActivitySlides(slides, bp, activityId, fresh);
  if (after.length > SLIDES_MAX) throw new Error(`A lesson can have at most ${SLIDES_MAX} slides.`);
  await holdProposed(plan, card, fresh);
  return finished(card, students, "activity", slides, after, started, tally);
}

/** The optional model read of the language and level, in the request: one call to the fast model. */
export async function checkLanguage(plan: LessonPlan, card: PlanCard) {
  const { students } = await studentsOf(plan);
  const review = await reviewLanguage({ learners: await learnersOf(students), card });
  return updateCard(plan.id, card.id, () => ({ languageReview: review, updatedAt: card.updatedAt }));
}

export { PROPOSE_MAX };

/**
 * Chosen slides again, as a proposal (F06-T03): one call per slide, side by
 * side, well under a minute, and nothing written. The tutor sees the lesson
 * with them in place and accepts it in the editor, where it is saved like
 * their own edit (slideProposal.ts). Null when a slide is not in the lesson;
 * throws when the AI's slides cannot be used.
 */
export async function proposeSlides(plan: LessonPlan, card: PlanCard, slideIds: string[], wish: string): Promise<LessonProposal | null> {
  const slides = card.materials?.slides ?? [];
  const ids = [...new Set(slideIds)].slice(0, PROPOSE_MAX);
  if (!ids.length || ids.some((id) => !slides.some((s) => s.id === id))) return null;
  const started = Date.now();
  const tally = newTally();
  const { students } = await studentsOf(plan);
  const written = await withUsage({ purpose: "regeneration", tutorId: plan.tutorId, studentId: plan.studentId }, () =>
    tallied(tally, async () => {
      const learners = await learnersOf(students);
      const teaching = await teachingOf(plan.tutorId, students);
      return Promise.all(
        ids.map((id) =>
          rebuildSlide({
            learners,
            card,
            slides,
            index: slides.findIndex((s) => s.id === id),
            wish,
            teaching,
            blueprint: card.blueprint,
            theme: card.theme,
          }),
        ),
      );
    }),
  );
  const now = new Date().toISOString();
  const byId = new Map(ids.map((id, n) => [id, written[n]]));
  const after = slides.map((s) => {
    const ai = byId.get(s.id);
    if (!ai) return s;
    const next = proposedSlide(slides, s.id, ai, { topic: card.topic, now });
    if (!next) throw new Error("The AI's slide could not be used.");
    return next;
  });
  return finished(card, students, ids.length === 1 ? "slide" : "slides", slides, after, started, tally);
}

/**
 * Every slide of the lesson written again from its plan as it is, as a
 * proposal (F06-T03, scope "lesson"): one call, in the request, and nothing
 * changed in the lesson. Unlike a rebuild it never plans the lesson again and
 * leaves the worksheets, topic and words alone. Slides the tutor changed by
 * hand stay exactly as they are; each new slide takes the place of the one it
 * replaces (slideProposal.ts rewrittenLesson), so it keeps its picture and
 * quiz. Slides with no partner are held aside until accepted.
 */
export async function proposeLessonSlides(plan: LessonPlan, card: PlanCard, wish: string): Promise<LessonProposal | null> {
  const slides = card.materials?.slides ?? [];
  if (!card.materials || !slides.length) return null;
  const bp = card.blueprint;
  const keep = slides.flatMap((slide, index) => (slide.editedAt ? [{ index, slide }] : []));
  const started = Date.now();
  const tally = newTally();
  const { students } = await studentsOf(plan);
  const built = await withUsage({ purpose: "regeneration", tutorId: plan.tutorId, studentId: plan.studentId }, () =>
    tallied(tally, async () =>
      buildMaterials({
        learners: await learnersOf(students),
        minutes: bp ? bp.minutes : lessonMinutes(plan, card),
        card,
        blueprint: bp,
        ...(wish && { wish, current: slides }),
        keep,
        // Checks written again for the same activity keep their ids.
        previous: slides,
        teaching: await teachingOf(plan.tutorId, students),
        brief: card.brief,
        resources: await resourceContext(plan, card),
        theme: card.theme,
      }),
    ),
  );
  const { slides: after, added } = rewrittenLesson(slides, built.slides, { topic: card.topic, now: new Date().toISOString() });
  if (after.length > SLIDES_MAX) throw new Error(`A lesson can have at most ${SLIDES_MAX} slides.`);
  await holdProposed(plan, card, added);
  const proposal = finished(card, students, "lesson", slides, after, started, tally);
  const notes: LessonProposal["notes"] = [];
  if (built.recovery.note) notes.push({ severity: "check", text: built.recovery.note });
  if (keep.length) {
    notes.push({ severity: "note", text: `${keep.length === 1 ? "The slide" : `The ${keep.length} slides`} you changed by hand ${keep.length === 1 ? "stays" : "stay"} exactly as ${keep.length === 1 ? "it is" : "they are"}.` });
  }
  notes.push({ severity: "note", text: "The lesson plan and the worksheets stay as they are. To write those again too, use Rebuild." });
  return { ...proposal, notes: [...proposal.notes, ...notes] };
}

/** The AI's new slides held aside on the card until the tutor accepts them (LessonMaterials.held). */
async function holdProposed(plan: LessonPlan, card: PlanCard, fresh: Slide[]) {
  if (!fresh.length) return;
  const at = new Date().toISOString();
  const proposed = fresh.map((slide) => ({ why: "proposed" as const, at, slide }));
  await updateCard(plan.id, card.id, (now) =>
    now.materials ? { materials: { ...now.materials, held: heldAfter(now.materials.held, proposed, now.materials.slides) }, updatedAt: now.updatedAt } : null,
  );
}

/** A proposal put together, timed and costed, with each slide checked as the deck would draw it. */
function finished(
  card: PlanCard,
  students: Student[],
  scope: LessonProposal["scope"],
  before: Slide[],
  after: Slide[],
  started: number,
  tally: ReturnType<typeof newTally>,
): LessonProposal {
  const theme = themeFor(card, students.map((s) => s.profile?.age).filter((a): a is number => typeof a === "number"));
  const ms = Date.now() - started;
  console.info(`[plans] ${scope} proposal ${card.id}: ${ms} ms, ${tally.calls} call(s), $${tally.costUsd.toFixed(4)}`);
  return lessonProposal(scope, before, after, {
    variants: theme ? variantsFor(after, theme) : after.map(() => ""),
    composed: Boolean(theme),
    ms,
    costUsd: Number(tally.costUsd.toFixed(5)),
  });
}

/** What the card shows while slides that did not fit are written shorter. */
export { FIT_STEP };

/**
 * Slides measured too full for the screen, written shorter once each by the
 * fast model (F04-T06 v1.1, deckQuality.ts), in the background. Only the
 * model's own slides of an ordinary lesson: never a slide the tutor changed,
 * a quiz, a Bible story or a Character Development card - those are told to
 * the tutor instead. A shorter version replaces the slide only if it keeps
 * the layout and every word to learn, is really shorter and shows nothing
 * meant for the tutor; and only if the slide was not changed meanwhile.
 * Whatever happens, each slide is tried once: the check shows the rest.
 * Returns whether a job was started.
 */
export async function startFit(plan: LessonPlan, card: PlanCard): Promise<boolean> {
  if (card.story || card.character || isBuilding(card) || jobs.has(`build:${card.id}`)) return false;
  const slides = card.materials?.slides ?? [];
  const ids = toShorten(slides, card.rendered, card.fitted);
  if (!ids.length) return false;
  const marked = await updateCard(plan.id, card.id, (now) =>
    now.building ? null : { building: { since: new Date().toISOString(), step: FIT_STEP }, updatedAt: now.updatedAt },
  );
  if (!marked || marked.card.building?.step !== FIT_STEP) return false;
  after(() =>
    once(`build:${card.id}`, plan, async () => {
      // F17-T05: the plan's own tutor and agency, verified as the job runs.
      if (!(await backgroundRecordOpen(plan.tutorId))) return;
      const tally = newTally();
      const done = new Map<string, Slide>();
      try {
        await tallied(tally, async () => {
          const { students } = await studentsOf(plan);
          const learners = await learnersOf(students);
          const teaching = await teachingOf(plan.tutorId, students);
          await Promise.allSettled(
            ids.map(async (id) => {
              const index = slides.findIndex((s) => s.id === id);
              const old = slides[index];
              const fresh = await rebuildSlide({
                learners,
                card,
                slides,
                index,
                wish: shortenWish(old),
                teaching,
                blueprint: card.blueprint,
                theme: card.theme,
              });
              // What the tutor or the deck chose for this slide stays.
              const next: Slide = {
                ...fresh,
                ...(old.variant && { variant: old.variant }),
                ...(old.image && { image: old.image }),
                ...(old.imageCredit && { imageCredit: old.imageCredit }),
                ...(old.picture && { picture: old.picture }),
                ...(old.art && { art: old.art }),
              };
              const why = shorterEnough(old, next) ?? (leaksToScreen(next) ? "it showed a note meant for you" : undefined);
              if (why) console.warn(`[plans] fit ${card.id}/${id}: kept as it was (${why})`);
              else done.set(id, next);
            }),
          );
        });
      } finally {
        // The lesson as it was, kept before any slide is shortened (F06-T04).
        let shortenedFrom: LessonMaterials | undefined;
        await updateCard(plan.id, card.id, (now) => {
          const was = new Map(slides.map((s) => [s.id, JSON.stringify(s)]));
          const replaced: string[] = [];
          const nowSlides = now.materials?.slides.map((s) => {
            const next = done.get(s.id);
            // Changed since it was measured (an edit, a rewrite): left alone.
            if (!next || was.get(s.id) !== JSON.stringify(s)) return s;
            replaced.push(s.id);
            return next;
          });
          if (replaced.length) shortenedFrom = now.materials;
          return {
            ...(now.building?.step === FIT_STEP && { building: undefined }),
            // A shorter slide is a change to the lesson (the offline file is
            // then out of date); trying and keeping it as it was is not.
            ...(now.materials && nowSlides && replaced.length ? { materials: { ...now.materials, slides: nowSlides } } : { updatedAt: now.updatedAt }),
            fitted: {
              at: new Date().toISOString(),
              tried: [...new Set([...(now.fitted?.tried ?? []), ...ids])],
              shortened: [...new Set([...(now.fitted?.shortened ?? []), ...replaced])],
              costUsd: (now.fitted?.costUsd ?? 0) + tally.costUsd,
            },
          };
        });
        await keepVersion({ tutorId: plan.tutorId, planId: plan.id, cardId: card.id }, shortenedFrom, "before-fit");
      }
    }),
  );
  return true;
}

/**
 * A lesson about to start from a plan card: the card must be this tutor's,
 * and the plan must be for the same child or group the lesson is for.
 * Null when it does not fit - the lesson then starts without a plan.
 */
export async function cardForLesson(
  tutorId: string,
  ref: unknown,
  who: { studentId?: string; studentIds?: string[] },
): Promise<{ planId: string; cardId: string; storyId?: string; characterId?: string } | null> {
  if (!ref || typeof ref !== "object") return null;
  const { planId, cardId } = ref as { planId?: unknown; cardId?: unknown };
  if (typeof planId !== "string" || typeof cardId !== "string") return null;
  if (!(await plansOpenTo(tutorId))) return null;
  const plan = await getPlan(planId);
  if (!plan || plan.tutorId !== tutorId || !isOpenPlan(plan)) return null;
  const card = plan.cards.find((c) => c.id === cardId);
  if (!card) return null;
  if (who.studentId) {
    if (plan.studentId !== who.studentId) return null;
  } else {
    const group = plan.groupId ? await getGroup(plan.groupId) : null;
    // A child may be away: the lesson's children are some of the group's.
    if (!group || !who.studentIds?.length || !who.studentIds.every((id) => group.studentIds.includes(id))) return null;
  }
  if (card.story) {
    const kids = (await Promise.all((who.studentIds ?? [who.studentId!]).map((id) => getStudent(id)))).filter(
      (s): s is Student => Boolean(s),
    );
    if (!(await storyOpen(tutorId, kids))) return null;
    return { planId, cardId, storyId: card.story.storyId };
  }
  if (card.character) {
    if (!(await characterOpenTo(tutorId))) return null;
    return { planId, cardId, characterId: card.character.cardId };
  }
  return { planId, cardId };
}

/** The card now has a lesson taught from it. */
export async function linkLesson(ref: { planId: string; cardId: string }, lessonId: string) {
  const linked = await updateCard(ref.planId, ref.cardId, () => ({ lessonId }));
  if (!linked) return;
  // What this lesson is taught from, kept for good (F06-T04)...
  await keepVersion({ tutorId: linked.plan.tutorId, ...ref }, linked.card.materials, "taught", { lessonId });
  // ...and named on the lesson, with the plan's points as they are now (F10-T02).
  const taughtFrom = taughtFromCard(linked.card, planPointRefs(linked.card), new Date().toISOString());
  await updateLesson(lessonId, (current) => (current.taughtFrom ? null : { taughtFrom }));
}

/**
 * The lesson has ended: if the tutor changed its slides during it, that
 * version is kept for good too and named on the lesson (F10-T02). Safe to
 * call again - a lesson resumed and ended twice ends on its last version.
 * Never fails the request it follows.
 */
export async function recordTaughtEnd(lessonId: string): Promise<void> {
  try {
    const lesson = await getLesson(lessonId);
    if (!lesson?.planCard || !lesson.taughtFrom) return;
    const { planId, cardId } = lesson.planCard;
    const plan = await getPlan(planId);
    const card = plan?.cards.find((c) => c.id === cardId);
    if (!plan || !card) return;
    const at = new Date().toISOString();
    const next = withEnd(lesson.taughtFrom, card.materials, at);
    if (!next) return;
    if (next.end) await keepVersion({ tutorId: plan.tutorId, planId, cardId }, card.materials, "taught", { lessonId });
    await updateLesson(lessonId, (current) => {
      if (!current.taughtFrom) return null;
      const now = withEnd(current.taughtFrom, card.materials, at);
      return now ? { taughtFrom: now } : null;
    });
  } catch (e) {
    console.error(`[taught] lesson ${lessonId}`, e);
  }
}

/**
 * Planned, shown and taught for the lesson page (lessonDelivery.ts): read
 * only. Null for a lesson not taught from a plan, or from before it kept
 * what it was taught from.
 */
export async function lessonDeliveryFor(lesson: Lesson): Promise<Delivery | null> {
  if (!lesson.planCard || !lesson.taughtFrom) return null;
  const { planId, cardId } = lesson.planCard;
  const [plan, kept] = await Promise.all([getPlan(planId), getCardRevisions(planId, cardId)]);
  const card = plan?.cards.find((c) => c.id === cardId);
  return deliveryOf(lesson, kept?.revisions ?? [], card?.blueprint);
}

/** A new picture for one slide, after the request has answered. */
export async function startRedraw(plan: LessonPlan, card: PlanCard, slideId: string): Promise<boolean> {
  const slide = card.materials?.slides.find((s) => s.id === slideId);
  if (!slide?.picture || !(await canDrawSlides(plan, card))) return false;
  const old = slide.image;
  await updateCard(plan.id, card.id, (c) =>
    c.materials
      ? {
          materials: { ...c.materials, slides: c.materials.slides.map((s) => (s.id === slideId ? { ...s, image: undefined } : s)) },
          building: { since: new Date().toISOString(), step: "Drawing a new picture" },
        }
      : null,
  );
  after(() =>
    once(`redraw:${slideId}`, plan, async () => {
      // F17-T05: the plan's own tutor and agency, verified as the job runs.
      if (!(await backgroundRecordOpen(plan.tutorId))) return;
      await drawForCard(plan.id, card.id, slideId).catch((e) => console.error("[plan images]", e));
      await updateCard(plan.id, card.id, () => ({ building: undefined }));
      if (old) await dropUnused(plan.tutorId, { slides: [{ ...slide, image: old }], sheets: [], videos: [], builtAt: "" });
    }),
  );
  return true;
}

/**
 * A Bible story card: slides told from the card and checked by code, with the
 * ready-made drawings. No sheets of the model's, no videos, no pictures drawn:
 * its sheets are made from the card by code when shown (withStorySheets).
 * Only while the track is open for every child the plan is for.
 */
async function buildStoryCard(plan: LessonPlan, card: PlanCard, students: Student[]): Promise<void> {
  const story = storyFor(card.story?.storyId);
  if (!story || !(await storyOpen(plan.tutorId, students))) {
    await updateCard(plan.id, card.id, () => ({ building: undefined, buildError: "The Christianity programme is not open for these children." }));
    return;
  }
  const ages = students.map((x) => x.profile?.age).filter((n): n is number => typeof n === "number");
  const slides = await buildStorySlides(story, ages);
  await updateCard(plan.id, card.id, () => ({
    topic: story.title,
    goal: `Today's good habit: ${story.value.rule}`,
    words: [],
    audience: { ages },
    materials: { slides, sheets: [], videos: [], builtAt: new Date().toISOString() },
    building: undefined,
  }));
}

/** A story card may be seen and used: the track is open for this plan's children. */
export async function storyCardOpen(plan: LessonPlan, card: PlanCard): Promise<boolean> {
  if (!card.story) return true;
  const { students } = await studentsOf(plan);
  return storyOpen(plan.tutorId, students);
}

/**
 * A Character Development card (F09-T06): the scenario told at the learners'
 * age and level, plus (where attached) a book or video resource shown as a
 * plain, labelled reference. Secular; no sheets or pictures of its own.
 */
async function buildCharacterCard(plan: LessonPlan, card: PlanCard, students: Student[]): Promise<void> {
  const character = characterCardById(card.character?.cardId);
  if (!character || !(await characterOpenTo(plan.tutorId))) {
    await updateCard(plan.id, card.id, () => ({ building: undefined, buildError: "Character Development is not open for this account." }));
    return;
  }
  const ages = students.map((x) => x.profile?.age).filter((n): n is number => typeof n === "number");
  const level = students[0]?.profile?.level;
  const reference = await resourceContext(plan, card);
  const slides = await buildCharacterSlides(character, { ages, level, reference });
  await updateCard(plan.id, card.id, () => ({
    topic: character.title,
    goal: characterGoal(character),
    words: character.vocabulary.map((v) => v.word),
    audience: { ages, ...(level && { level }) },
    materials: { slides, sheets: [], videos: [], builtAt: new Date().toISOString() },
    sources: reference?.references,
    sourceGaps: reference ? sourceGapsAfter(reference.gaps, { slides }) : undefined,
    building: undefined,
  }));
}

/** A Character Development card may be seen and used: the pilot track is open for this tutor. */
export async function characterCardOpen(plan: LessonPlan, card: PlanCard): Promise<boolean> {
  if (!card.character) return true;
  return characterOpenTo(plan.tutorId);
}
