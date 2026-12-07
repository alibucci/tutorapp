/**
 * F12-T05: which skill a Smart Review game tests, in words a tutor can read on
 * the game's own card. Pure, so it is tested without a server.
 */
export function gameSkillLine(
  exercise: { skillIds?: string[] },
  topics: Record<string, string>,
): string | null {
  const names = (exercise.skillIds ?? []).map((id) => topics[id]).filter((t): t is string => Boolean(t));
  if (!names.length) return null;
  return `Tests: ${names.join(" · ")}`;
}
