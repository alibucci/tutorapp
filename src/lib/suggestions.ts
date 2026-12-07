import { assessSkill } from "./evidence";
import { LEARNING_MAX, LEVELS, PROFILE_MAX } from "./profile";
import type {
  EnglishLevel,
  Lesson,
  MemorySuggestion,
  Skill,
  Student,
  StudentProfile,
  SuggestionEvidence,
  SuggestionKind,
} from "./types";

/**
 * Suggestions: possible changes to a learner's profile that the app noticed,
 * waiting for the tutor (F01 SI-09, F01-T08).
 *
 * Where they come from - nothing new runs for them:
 * - the lesson summary already reads the lesson and the debrief, and now also
 *   lists what it heard about the learner's interests, how they like to learn,
 *   or a change of focus the tutor asked for (summarize.ts, `profileSignals`).
 *   Those lines are never kept on the lesson: they become suggestions here;
 * - the evidence rules (evidence.ts) already work out each skill's state; when
 *   many skills say the same thing about the level, a level check is suggested.
 *
 * What they never do:
 * - change anything on their own. Accepting goes through memoryPolicy.ts as an
 *   "accepted_suggestion", by the tutor, on a suggestion still pending;
 * - count as a fact. They live in `Student.suggestions`, which no prompt
 *   builder reads, and are taken out of the family's copy (familyView.ts);
 * - hold anything up. Raising them runs after the summary is saved and its
 *   failure is swallowed; nothing waits on the tutor reviewing them.
 *
 * Pure, so the tests run it as it is.
 */

/** What the lesson summary hands over: one thing heard about the learner. */
export type ProfileSignal = {
  kind: "interest" | "preference" | "focus";
  value: string;
  said_by: "tutor" | "learner";
  evidence: string;
};

/** A suggestion before it is stored: what would change, why, and on what evidence. */
export type Candidate = Pick<MemorySuggestion, "kind" | "proposed" | "reason" | "basis" | "source" | "evidence" | "levelWas">;

export const SUGGESTION_LABEL: Record<SuggestionKind, string> = {
  interest: "Possible interest",
  level: "Look at the level again",
  focus: "Possible change of focus",
  preference: "How they like to learn",
};

/** The box on the profile an accepted suggestion goes into. */
export const SUGGESTION_TARGET: Record<SuggestionKind, string> = {
  interest: "Interests",
  level: "English level",
  focus: "Objectives",
  preference: "How they like to learn",
};

const VALUE_MAX = 80;
const QUOTE_MAX = 160;
/** One lesson rarely says more than this about who someone is; more is noise. */
const PER_LESSON = 3;
/** Evidence kept on one suggestion: enough to show why, and to tell new from old. */
const EVIDENCE_KEPT = 10;
/** Suggestions kept per learner. Over it, the oldest decided ones go first. */
export const SUGGESTIONS_KEPT = 40;

/**
 * The level rule. Working values, not calibrated (like evidence.ts): this
 * many skills shown unaided, with at most `UP_NEEDS_MAX` needing practice,
 * suggest a look one level up; this many needing practice with none shown
 * unaided, one level down. Change one and LEVEL_RULE_VERSION goes up.
 */
export const LEVEL_RULE_VERSION = 1;
const UP_STRENGTHS = 5;
const UP_NEEDS_MAX = 1;
const DOWN_NEEDS = 5;

const clip = (text: string, max: number) => {
  const t = text.trim().replace(/\s+/g, " ");
  return t.length > max ? `${t.slice(0, max - 1).trimEnd()}…` : t;
};

/** Lower case, letters and digits only: "Football!" and "football" are one value. */
export function normalise(text: string): string {
  return text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
}

/** The same suggestion twice has the same key. A level is one question, whichever way it points. */
export function suggestionKey(kind: SuggestionKind, proposed: string): string {
  return kind === "level" ? "level" : `${kind}:${normalise(proposed)}`;
}

/** What an evidence item is, for telling new evidence from evidence already seen. */
const identity = (e: SuggestionEvidence) => (e.lessonId ? `lesson:${e.lessonId}` : `skill:${e.skillId ?? ""}`);

// ---------------------------------------------------------------------------
// What is on the profile already
// ---------------------------------------------------------------------------

function textOf(profile: StudentProfile | undefined, kind: Exclude<SuggestionKind, "level">): string {
  if (kind === "interest") return profile?.interests ?? "";
  if (kind === "focus") return profile?.learning?.objectives ?? "";
  return profile?.learning?.preferences ?? "";
}

/** Already true: the tutor typed it, or accepted it before. Nothing to suggest. */
export function onProfile(profile: StudentProfile | undefined, kind: SuggestionKind, value: string): boolean {
  if (kind === "level") return profile?.level === value;
  const have = ` ${normalise(textOf(profile, kind))} `;
  const want = normalise(value);
  return Boolean(want) && have.includes(` ${want} `);
}

// ---------------------------------------------------------------------------
// Where candidates come from
// ---------------------------------------------------------------------------

/**
 * Candidates from one lesson's summary. A group's shared lesson gives none:
 * what was heard there is not attributed to one child (SI-10), and only the
 * lesson split out for each child, holding that child's own lines, does.
 * A signal with no words behind it is dropped: no evidence, no suggestion.
 */
export function fromSignals(
  lesson: Pick<Lesson, "id" | "kind" | "createdAt" | "endedAt">,
  signals: ProfileSignal[] | undefined,
): Candidate[] {
  if (lesson.kind === "group" || lesson.kind === "practice" || !signals?.length) return [];
  const at = lesson.endedAt ?? lesson.createdAt;
  const seen = new Set<string>();
  const out: Candidate[] = [];
  for (const s of signals) {
    if (!["interest", "preference", "focus"].includes(s.kind)) continue;
    const value = clip(s.value ?? "", VALUE_MAX);
    const quote = clip(s.evidence ?? "", QUOTE_MAX);
    if (normalise(value).length < 2 || !quote) continue;
    const key = suggestionKey(s.kind, value);
    if (seen.has(key)) continue;
    seen.add(key);
    const byTutor = s.said_by === "tutor";
    out.push({
      kind: s.kind,
      proposed: value,
      basis: byTutor ? "tutor" : "learner",
      source: "lesson_summary",
      reason:
        lesson.kind === "intro"
          ? "From your notes on them"
          : byTutor
            ? "You said it in the debrief"
            : "They brought it up in the lesson",
      evidence: [{ at, lessonId: lesson.id, quote }],
    });
    if (out.length >= PER_LESSON) break;
  }
  return out;
}

const newestOf = (s: Skill) => (s.lastPracticed && s.lastPracticed > s.lastSeen ? s.lastPracticed : s.lastSeen);

/**
 * A level check from the evidence rules, or null. Only when a level is on
 * the profile (an unknown level stays unknown, never a guess), and only from
 * states the evidence still supports: an old, uncertain state says nothing.
 * Programme skills (Bible stories) are not English and are left out.
 */
export function levelCandidate(student: Pick<Student, "profile" | "skills">, now = new Date().toISOString()): Candidate | null {
  const level = student.profile?.level;
  if (!level) return null;
  const at = LEVELS.findIndex((l) => l.id === level);
  const read = (student.skills ?? [])
    .filter((s) => s.area !== "curriculum" && s.topic.trim())
    .map((s) => ({ s, a: assessSkill(s, now) }))
    .filter(({ a }) => !a.uncertain);
  const strengths = read.filter(({ a }) => a.state === "demonstrated_strength");
  const needs = read.filter(({ a }) => a.state === "needs_practice");
  const refs = (list: typeof read) =>
    list.slice(0, EVIDENCE_KEPT).map(({ s }) => ({ at: newestOf(s), ...(s.id && { skillId: s.id }), quote: clip(s.topic, QUOTE_MAX) }));

  if (strengths.length >= UP_STRENGTHS && needs.length <= UP_NEEDS_MAX && at < LEVELS.length - 1) {
    return {
      kind: "level",
      proposed: LEVELS[at + 1].id,
      levelWas: level,
      basis: "rules",
      source: "evidence_rules",
      reason: `${strengths.length} skills shown unaided and ${needs.length ? "only one" : "none"} needing practice: worth checking whether ${LEVELS[at].label} still fits. A sign to look again, not a test result.`,
      evidence: refs(strengths),
    };
  }
  if (needs.length >= DOWN_NEEDS && strengths.length === 0 && at > 0) {
    return {
      kind: "level",
      proposed: LEVELS[at - 1].id,
      levelWas: level,
      basis: "rules",
      source: "evidence_rules",
      reason: `${needs.length} skills need practice and none is shown unaided yet: worth checking whether ${LEVELS[at].label} fits. A sign to look again, not a test result.`,
      evidence: refs(needs),
    };
  }
  return null;
}

// ---------------------------------------------------------------------------
// The queue
// ---------------------------------------------------------------------------

/**
 * Evidence that changes the picture since the tutor last decided: an item
 * not seen before, from after that decision. The same lesson summarised
 * again, or an older lesson summarised late, is not new. For a level, a
 * different level on the profile since makes it a new question.
 */
export function materiallyNew(existing: MemorySuggestion, candidate: Candidate): boolean {
  if (existing.kind === "level" && candidate.levelWas !== existing.levelWas) return true;
  const since = existing.resolved?.at ?? existing.updatedAt;
  const known = new Set(existing.evidence.map(identity));
  return candidate.evidence.some((e) => e.at > since && !known.has(identity(e)));
}

function mergeEvidence(old: SuggestionEvidence[], add: SuggestionEvidence[]): SuggestionEvidence[] {
  const known = new Set(old.map(identity));
  const fresh = add.filter((e) => !known.has(identity(e)));
  return fresh.length ? [...old, ...fresh].slice(-EVIDENCE_KEPT) : old;
}

/** Over the cap, the oldest decided suggestions go first; pending ones only after. */
function capped(list: MemorySuggestion[]): MemorySuggestion[] {
  const next = [...list];
  while (next.length > SUGGESTIONS_KEPT) {
    const decided = next
      .map((s, i) => ({ s, i }))
      .filter(({ s }) => s.state !== "pending")
      .sort((a, b) => a.s.updatedAt.localeCompare(b.s.updatedAt))[0];
    next.splice(decided ? decided.i : 0, 1);
  }
  return next;
}

/**
 * Add candidates to the learner's queue. Returns the new list, or null when
 * nothing changed. Deduplicated by key:
 * - already on the profile: nothing;
 * - pending: the new evidence joins it, no second card;
 * - accepted or dismissed: raised again only on materially new evidence.
 * An archived learner gets none: nobody is reviewing them.
 */
export function raiseSuggestions(
  student: Pick<Student, "profile" | "suggestions" | "archivedAt">,
  candidates: Candidate[],
  now = new Date().toISOString(),
  newId: () => string = () => globalThis.crypto.randomUUID(),
): MemorySuggestion[] | null {
  if (student.archivedAt || !candidates.length) return null;
  let list = [...(student.suggestions ?? [])];
  let changed = false;
  for (const c of candidates) {
    if (onProfile(student.profile, c.kind, c.proposed)) continue;
    const key = suggestionKey(c.kind, c.proposed);
    const at = list.findIndex((s) => s.key === key);
    const old = at >= 0 ? list[at] : undefined;
    if (!old) {
      list.push({ id: newId(), key, state: "pending", createdAt: now, updatedAt: now, ...c, evidence: c.evidence.slice(-EVIDENCE_KEPT) });
      changed = true;
      continue;
    }
    if (old.state === "pending") {
      const evidence = mergeEvidence(old.evidence, c.evidence);
      // A level: the newest reading of the rules is the one to show.
      const moved = old.kind === "level" && (old.proposed !== c.proposed || old.levelWas !== c.levelWas);
      if (evidence === old.evidence && !moved) continue;
      list[at] = { ...old, ...(moved && { proposed: c.proposed, reason: c.reason, levelWas: c.levelWas }), evidence, updatedAt: now };
      changed = true;
      continue;
    }
    if (!materiallyNew(old, c)) continue;
    list[at] = {
      ...old,
      ...c,
      id: old.id,
      key,
      state: "pending",
      evidence: c.kind === "level" ? c.evidence : mergeEvidence(old.evidence, c.evidence),
      updatedAt: now,
      reraisedAt: now,
    };
    changed = true;
  }
  if (!changed) return null;
  list = capped(list);
  return list;
}

/**
 * Why a pending suggestion can no longer be accepted as it stands, or null.
 * - the level on the profile changed since it was raised;
 * - everything it rested on was deleted (deletion.ts takes the lesson out).
 */
export function staleReason(student: Pick<Student, "profile">, s: MemorySuggestion): string | null {
  if (s.kind === "level" && (student.profile?.level ?? undefined) !== s.levelWas) {
    return "The level on the profile was changed after this was suggested.";
  }
  if (!s.evidence.length) return "What this rested on was deleted.";
  return null;
}

/** The tutor dismisses a pending suggestion, or brings a dismissed one back. Changes nothing on the profile. */
export function reviewSuggestion(
  student: Pick<Student, "suggestions">,
  id: string,
  action: "dismiss" | "reopen",
  by: string,
  now = new Date().toISOString(),
  /** Why the tutor dismissed it (F14-T03). Optional; kept with the decision, never shown as evidence. */
  note?: string,
): { suggestions: MemorySuggestion[] } | { error: string; status: number } {
  const list = student.suggestions ?? [];
  const s = list.find((x) => x.id === id);
  if (!s) return { error: "No such suggestion.", status: 404 };
  if (action === "dismiss" && s.state !== "pending") return { error: "Only a pending suggestion can be dismissed.", status: 409 };
  if (action === "reopen" && s.state !== "dismissed") return { error: "Only a dismissed suggestion can be brought back.", status: 409 };
  const why = note?.trim();
  const next: MemorySuggestion =
    action === "dismiss"
      ? { ...s, state: "dismissed", resolved: { at: now, by, ...(why ? { note: why } : {}) }, updatedAt: now }
      : { ...s, state: "pending", updatedAt: now };
  return { suggestions: list.map((x) => (x.id === id ? next : x)) };
}

/**
 * What accepting would make the profile, or why it cannot. Used only by
 * memoryPolicy.ts, which checks who is accepting and logs it. `value` is the
 * tutor's edited version; without one, the proposal is taken as it is.
 */
export function profileAfterAccept(
  profile: StudentProfile | undefined,
  s: MemorySuggestion,
  value?: string,
): { profile: StudentProfile; value: string; field: string } | { error: string } {
  const chosen = clip(value ?? s.proposed, VALUE_MAX);
  if (!normalise(chosen)) return { error: "Say what to put on the profile." };
  const p: StudentProfile = { ...(profile ?? {}) };
  if (s.kind === "level") {
    if (!LEVELS.some((l) => l.id === chosen)) return { error: "Pick one of the levels." };
    return { profile: { ...p, level: chosen as EnglishLevel }, value: chosen, field: "level" };
  }
  const add = (old: string | undefined, sep: string) => (old?.trim() ? `${old.trim()}${sep}${chosen}` : chosen);
  if (s.kind === "interest") {
    const interests = add(p.interests, ", ");
    if (interests.length > PROFILE_MAX.interests) return { error: "The interests box is full: shorten it on the profile first." };
    return { profile: { ...p, interests }, value: chosen, field: "interests" };
  }
  const key = s.kind === "focus" ? "objectives" : "preferences";
  const text = add(p.learning?.[key], "; ");
  if (text.length > LEARNING_MAX[key]) return { error: `The ${SUGGESTION_TARGET[s.kind].toLowerCase()} box is full: shorten it on the profile first.` };
  return { profile: { ...p, learning: { ...(p.learning ?? {}), [key]: text } }, value: chosen, field: `learning.${key}` };
}

// ---------------------------------------------------------------------------
// The tutor's view
// ---------------------------------------------------------------------------

export type SuggestionView = MemorySuggestion & { stale?: string; already?: boolean };

/**
 * The queue for the student page: pending first, newest first; the dismissed
 * ones, to revisit; and how many were accepted. A pending suggestion the
 * profile already holds (the tutor typed it meanwhile) is marked, not hidden.
 */
export function suggestionsForTutor(student: Pick<Student, "profile" | "suggestions">): {
  pending: SuggestionView[];
  dismissed: SuggestionView[];
  accepted: number;
} {
  const list = [...(student.suggestions ?? [])].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  return {
    pending: list
      .filter((s) => s.state === "pending")
      .map((s) => {
        const stale = staleReason(student, s);
        return { ...s, ...(stale ? { stale } : {}), ...(onProfile(student.profile, s.kind, s.proposed) ? { already: true } : {}) };
      }),
    dismissed: list.filter((s) => s.state === "dismissed").slice(0, 10),
    accepted: list.filter((s) => s.state === "accepted").length,
  };
}

/**
 * A lesson deleted takes its evidence, quotes included, out of every
 * suggestion (deletion.ts). A pending one left with nothing behind it goes:
 * there is no reason left to show. A decided one stays as the record of the
 * tutor's decision.
 */
export function suggestionsWithout(list: MemorySuggestion[] | undefined, gone: ReadonlySet<string>): MemorySuggestion[] | undefined {
  if (!list) return undefined;
  return list.flatMap((s) => {
    const evidence = s.evidence.filter((e) => !(e.lessonId && gone.has(e.lessonId)));
    if (evidence.length === s.evidence.length) return [s];
    return !evidence.length && s.state === "pending" ? [] : [{ ...s, evidence }];
  });
}
