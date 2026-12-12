import type { PilotRecord } from "./types";

/**
 * How the Pilot page reads a pilot (UI/UX V2, prototype 04): where it is in
 * its life, and which view is open. Display only: what is measured and how
 * stays in pilot.ts. No imports beyond types.
 */

const DAY = 86_400_000;

export type PilotState =
  | { kind: "planned"; startsOn: string }
  | { kind: "active"; week: number; weeks: number }
  | { kind: "completed"; endedOn: string };

/** Planned before its start, active in its weeks, completed after them. */
export function pilotState(pilot: Pick<PilotRecord, "startedAt" | "weeks">, now: number): PilotState {
  const start = Date.parse(pilot.startedAt);
  const end = start + pilot.weeks * 7 * DAY;
  if (now < start) return { kind: "planned", startsOn: pilot.startedAt.slice(0, 10) };
  if (now >= end) return { kind: "completed", endedOn: new Date(end - DAY).toISOString().slice(0, 10) };
  return { kind: "active", week: Math.floor((now - start) / (7 * DAY)) + 1, weeks: pilot.weeks };
}

export const PILOT_VIEWS = [
  { id: "overview", label: "Overview" },
  { id: "weekly", label: "Weekly data" },
  { id: "notes", label: "Notes" },
] as const;
export type PilotView = (typeof PILOT_VIEWS)[number]["id"];

export function readPilotView(raw: string | undefined): PilotView {
  return PILOT_VIEWS.find((v) => v.id === raw)?.id ?? "overview";
}

/** "7 of 9", or null when nothing was there to count: missing is not zero. */
export function outOf(x: { right: number; total: number }): string | null {
  return x.total ? `${x.right} of ${x.total}` : null;
}
