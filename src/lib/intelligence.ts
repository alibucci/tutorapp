import { DIFFICULTIES, GOALS, LEVELS } from "./profile";
import type { MemoryChange, MemoryChangeSource, Student } from "./types";

/**
 * Student Intelligence, as the tutor manages it (UI/UX V2 screen 26,
 * requirement 10): what the tutor confirmed (the profile), with where each
 * fact came from; what the lessons observed (evidence, corrected on Progress);
 * and the app's interpretations (suggestions, accepted or dismissed in their
 * own panel). Read from the record and its change log (memoryPolicy.ts) only:
 * nothing here writes, and nothing in the history can be deleted from here.
 */

export type FactSection = "profile" | "learning";

/** The profile's facts, in the order the settings show them. `key` is the change log's name for it. */
export const FACTS: { key: string; label: string; section: FactSection }[] = [
  { key: "level", label: "English level", section: "profile" },
  { key: "age", label: "Age", section: "profile" },
  { key: "goal", label: "Goal", section: "profile" },
  { key: "nativeLanguage", label: "Native language", section: "profile" },
  { key: "interests", label: "Interests", section: "profile" },
  { key: "background", label: "Background", section: "profile" },
  { key: "parentWish", label: "What the parents require", section: "learning" },
  { key: "learning.objectives", label: "Objectives", section: "learning" },
  { key: "learning.curriculum", label: "Curriculum", section: "learning" },
  { key: "learning.include", label: "Always include", section: "learning" },
  { key: "learning.avoid", label: "Topics to avoid", section: "learning" },
  { key: "learning.requirements", label: "Must follow", section: "learning" },
  { key: "learning.preferences", label: "How they like to learn", section: "learning" },
  { key: "learning.difficulty", label: "Difficulty", section: "learning" },
];

export type Provenance =
  | { kind: "tutor"; at: string; by: string }
  | { kind: "suggestion"; at: string; by: string; lessonId?: string }
  | { kind: "unknown" };

export type Fact = { key: string; label: string; section: FactSection; value: string; from: Provenance };

const TEXT_MAX = 140;

function valueOf(student: Pick<Student, "profile">, key: string): string | undefined {
  const p = student.profile;
  if (!p) return undefined;
  const raw = key.startsWith("learning.") ? (p.learning as Record<string, unknown> | undefined)?.[key.slice(9)] : (p as Record<string, unknown>)[key];
  if (raw === undefined || raw === null || raw === "") return undefined;
  if (key === "level") return LEVELS.find((l) => l.id === raw)?.label ?? String(raw);
  if (key === "goal") return GOALS.find((g) => g.id === raw)?.label ?? String(raw);
  if (key === "learning.difficulty") return DIFFICULTIES.find((d) => d.id === raw)?.label ?? String(raw);
  const text = String(raw).trim();
  if (!text) return undefined;
  return text.length > TEXT_MAX ? `${text.slice(0, TEXT_MAX - 1)}…` : text;
}

/** Whether a log entry changed this fact: a value it keeps, or a free-text field it names. */
function touches(c: MemoryChange, key: string): boolean {
  const after = c.after ?? {};
  if (key in after) return true;
  const text = after.text;
  return Array.isArray(text) && text.includes(key);
}

/** Where a fact's current value came from: the last change to it still standing. */
export function provenanceOf(log: MemoryChange[] | undefined, key: string): Provenance {
  const last = [...(log ?? [])].reverse().find((c) => !c.undoneAt && (c.source === "tutor_edit" || c.source === "accepted_suggestion") && touches(c, key));
  if (!last) return { kind: "unknown" };
  if (last.source === "accepted_suggestion") return { kind: "suggestion", at: last.at, by: last.by, ...(last.lessonId && { lessonId: last.lessonId }) };
  return { kind: "tutor", at: last.at, by: last.by };
}

/** The confirmed facts: every profile fact that is set, with where it came from. */
export function confirmedFacts(student: Pick<Student, "profile" | "memoryLog">): Fact[] {
  return FACTS.flatMap((f) => {
    const value = valueOf(student, f.key);
    return value ? [{ ...f, value, from: provenanceOf(student.memoryLog, f.key) }] : [];
  });
}

/** Who made a change, for the tutor reading it: never an id. */
export function whoText(by: string, viewer: string): string {
  if (by === `tutor:${viewer}` || by === viewer) return "you";
  if (by.startsWith("admin:")) return "an administrator";
  if (by.startsWith("system:") || by === "system") return "the app";
  return "another tutor";
}

export const SOURCE_LABEL: Record<MemoryChangeSource, string> = {
  automatic: "Recorded from a result",
  tutor_edit: "Changed by hand",
  accepted_suggestion: "Suggestion accepted",
  correction: "Corrected",
  undo: "Undone",
};

/** What the lessons observed: topics with evidence, and the lessons it came from. */
export function observedSummary(student: Pick<Student, "skills">): { topics: number; lessons: number; results: number } {
  const withEvidence = student.skills.filter((s) => (s.evidence?.length ?? 0) > 0 || (s.lessonIds?.length ?? 0) > 0);
  const lessons = new Set(student.skills.flatMap((s) => s.lessonIds ?? []));
  const results = student.skills.reduce((n, s) => n + (s.evidence ?? []).filter((e) => e.source !== "lesson").length, 0);
  return { topics: withEvidence.length, lessons: lessons.size, results };
}

/** The change log, newest first, as far back as `max`. Read-only. */
export function historyOf(log: MemoryChange[] | undefined, max = 20): MemoryChange[] {
  return [...(log ?? [])].sort((a, b) => b.at.localeCompare(a.at)).slice(0, max);
}
