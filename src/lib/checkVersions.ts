import type { LessonMaterials, LiveCheck, PlanCard } from "./types";

/**
 * A quiz version names one task, for good (F06 PE-08, F06-T05). Answers say
 * which version of a check they were given to (LiveResult.checkVersion), so
 * a number, once used, must never come to mean a different task.
 *
 * Every way of writing slides counts a changed task one version up from the
 * check it started from (lessonPlan.ts liveCheckOf, carryChecks). That alone
 * goes wrong once a check can go back: Undo in the editor and putting back a
 * kept version (F06-T04) bring a quiz back with its earlier number, and the
 * next edit would count up from there onto a number that already has
 * answers. So every write of a card's materials passes through here
 * (plans.ts updateCard): a check whose number was already used for another
 * task gets the next number never used.
 *
 * Kept on the card: the highest version each check has had (checkHigh), for
 * checks still on the slides, held aside or answered. Older cards without it
 * fall back on what the card still shows.
 */

/** Check id -> the highest version it has had. */
export type CheckHigh = Record<string, number>;

const key = (c: Pick<LiveCheck, "id" | "version">) => `${c.id}@${c.version}`;
const sameTask = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

export function settleChecks(
  before: Pick<PlanCard, "materials" | "live" | "checkHigh">,
  next: LessonMaterials,
  /** Checks known to be what they say: those of a kept version being put back. */
  known: readonly LiveCheck[] = [],
): { materials: LessonMaterials; checkHigh: CheckHigh | undefined } {
  // What each number was, as far as the card can say: the slides as they
  // were, the slides held aside after being on them, and what the caller
  // vouches for. A slide the AI proposed was never taught from: not here.
  const seen = new Map<string, unknown>();
  const high: CheckHigh = { ...before.checkHigh };
  const raise = (id: string, version: number) => {
    if (version > (high[id] ?? 0)) high[id] = version;
  };
  const was = [
    ...(before.materials?.slides ?? []).map((s) => s.check),
    ...(before.materials?.held ?? []).filter((h) => h.why === "removed").map((h) => h.slide.check),
  ];
  for (const c of was) {
    if (!c) continue;
    seen.set(key(c), c.exercise);
    raise(c.id, c.version);
  }
  for (const c of known) {
    if (!seen.has(key(c))) seen.set(key(c), c.exercise);
  }
  for (const r of before.live ?? []) raise(r.checkId, r.checkVersion);
  // A proposal held aside counts too: accepting it later must not clash.
  for (const h of before.materials?.held ?? []) if (h.slide.check) raise(h.slide.check.id, h.slide.check.version);

  let changed = false;
  const slides = next.slides.map((s) => {
    const c = s.check;
    if (!c) return s;
    const had = seen.get(key(c));
    const fits = had !== undefined ? sameTask(had, c.exercise) : c.version > (high[c.id] ?? 0);
    if (fits) {
      raise(c.id, c.version);
      seen.set(key(c), c.exercise);
      return s;
    }
    const version = (high[c.id] ?? 0) + 1;
    high[c.id] = version;
    seen.set(`${c.id}@${version}`, c.exercise);
    changed = true;
    return { ...s, check: { ...c, version } };
  });

  // Only checks the card still has, holds aside or has answers for.
  const keep = new Set<string>([
    ...slides.flatMap((s) => (s.check ? [s.check.id] : [])),
    ...(next.held ?? []).flatMap((h) => (h.slide.check ? [h.slide.check.id] : [])),
    ...(before.live ?? []).map((r) => r.checkId),
  ]);
  const checkHigh = Object.fromEntries(Object.entries(high).filter(([id]) => keep.has(id)));
  return {
    materials: changed ? { ...next, slides } : next,
    checkHigh: Object.keys(checkHigh).length ? checkHigh : undefined,
  };
}
