import { homeworkDone } from "./homework";
import type { Homework } from "./types";

/**
 * Where the child is inside one homework (F15-T02): not started, partway
 * (so the doorway can say "continue" and how much is left), or handed in.
 *
 * A read model over what is already saved - a game's result, the picture's
 * answers - so it adds no field and a reconnect loses nothing: whatever was
 * saved is what counts. A task nobody has played is simply not done yet; it is
 * never a wrong answer, and nothing here is a deadline (there is none until
 * F13-T02, so nothing is ever "late").
 *
 * Import-free apart from homework.ts, so a test can load it from source.
 */
export type ChildProgress = {
  state: "new" | "started" | "done";
  /** Tasks finished, and how many the homework holds (games, plus a picture). */
  finished: number;
  total: number;
};

export function childProgress(homework: Homework | undefined): ChildProgress {
  const games = homework?.exercises ?? [];
  const results = homework?.results ?? [];
  const picture = Boolean(homework?.imageFile);
  const finished =
    games.filter((e) => results.some((r) => r.kind === e.kind)).length + (picture && homework?.answers ? 1 : 0);
  const total = games.length + (picture ? 1 : 0);
  if (homeworkDone(homework)) return { state: "done", finished: total, total };
  return { state: finished > 0 ? "started" : "new", finished, total };
}

/**
 * The line that tells a child where they are, or null when there is nothing
 * to add (not started, or handed in - those have their own wording).
 */
export function resumeNote(p: ChildProgress): string | null {
  if (p.state !== "started" || p.total === 0) return null;
  return `${p.finished} of ${p.total} done - pick up where you left off`;
}
