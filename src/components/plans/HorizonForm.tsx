"use client";

import { useId, useState } from "react";
import { AHEAD_MAX, HORIZON_WEEKS, SUGGEST_MAX, horizonCount, upcomingOf, type PlanHorizon } from "@/lib/planHorizon";
import type { PlanCard } from "@/lib/types";

type Choice = "w2" | "w4" | "w8" | "w12" | "lessons" | "ongoing";

function choiceOf(h: PlanHorizon | undefined): Choice {
  if (!h) return "w4";
  if (h.kind === "lessons") return "lessons";
  if (h.kind === "ongoing") return "ongoing";
  return HORIZON_WEEKS.some((x) => x.weeks === h.weeks) ? (`w${h.weeks}` as Choice) : "w4";
}

/**
 * "Several lessons at once", by horizon (F08, prototype 12 change 6): the
 * next weeks, a number of lessons, or ongoing (kept a few lessons ahead).
 * The count for a stretch of weeks is estimated from the usual lesson times
 * and what is already planned, and shown before anything is asked for.
 * Only topics are suggested; slides are made when a lesson is opened.
 */
export function HorizonForm({
  cards,
  saved,
  pace,
  structured,
  disabled,
  suggesting,
  onSuggest,
}: {
  cards: Pick<PlanCard, "status">[];
  saved?: PlanHorizon;
  /** Lessons a week from the learner's or group's usual times; `known` false when none are set. */
  pace: { perWeek: number; known: boolean };
  structured: boolean;
  disabled: boolean;
  suggesting: boolean;
  onSuggest: (count: number, horizon: PlanHorizon) => void;
}) {
  const id = useId();
  const [choice, setChoice] = useState<Choice>(choiceOf(saved));
  const [count, setCount] = useState(String(saved?.kind === "lessons" ? saved.count : 8));
  const [ahead, setAhead] = useState(String(saved?.kind === "ongoing" ? saved.ahead : 4));

  const upcoming = upcomingOf(cards);
  const n = (v: string, max: number) => Math.max(1, Math.min(max, Math.round(Number(v)) || 1));
  const horizon: PlanHorizon =
    choice === "lessons"
      ? { kind: "lessons", count: n(count, SUGGEST_MAX) }
      : choice === "ongoing"
        ? { kind: "ongoing", ahead: n(ahead, AHEAD_MAX) }
        : { kind: "weeks", weeks: Number(choice.slice(1)) };
  const { fits, toAdd } = horizonCount(horizon, pace.perWeek, upcoming);
  const planned = `${upcoming} ${upcoming === 1 ? "lesson is" : "lessons are"} planned and not yet taught`;

  let summary: string;
  if (horizon.kind === "weeks") {
    const rate = pace.known ? `${pace.perWeek} a week` : "one a week, as no usual lesson times are set";
    summary = `About ${fits} ${fits === 1 ? "lesson" : "lessons"} (${rate}). ${planned}, so ${toAdd === 0 ? "nothing more is needed" : `${toAdd} more`}.`;
  } else if (horizon.kind === "ongoing") {
    summary = `Keeps ${horizon.ahead} ${horizon.ahead === 1 ? "lesson" : "lessons"} ahead. ${planned}, so ${toAdd === 0 ? "nothing more is needed now" : `${toAdd} more`}. Come back to top it up as lessons are taught.`;
  } else {
    summary = `${toAdd} more ${toAdd === 1 ? "lesson" : "lessons"}, after the ${upcoming} already planned.`;
  }

  return (
    <form
      className="stack-sm border-t border-line pt-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (toAdd > 0) onSuggest(toAdd, horizon);
      }}
    >
      <span className="label" id={`${id}-h`}>
        Several lessons at once
      </span>
      <label className="t-small flex flex-col gap-1">
        <span>How far ahead</span>
        <select className="field" aria-describedby={`${id}-sum`} value={choice} onChange={(e) => setChoice(e.target.value as Choice)}>
          {HORIZON_WEEKS.map((w) => (
            <option key={w.weeks} value={`w${w.weeks}`}>
              {w.label}
            </option>
          ))}
          <option value="lessons">A number of lessons</option>
          <option value="ongoing">Ongoing - keep a few ahead</option>
        </select>
      </label>
      {choice === "lessons" && (
        <label className="flex items-center gap-2 t-small">
          <input className="field v2-count" type="number" min={1} max={SUGGEST_MAX} value={count} onChange={(e) => setCount(e.target.value)} />
          lessons
        </label>
      )}
      {choice === "ongoing" && (
        <label className="flex items-center gap-2 t-small">
          Keep
          <input className="field v2-count" type="number" min={1} max={AHEAD_MAX} value={ahead} onChange={(e) => setAhead(e.target.value)} />
          lessons ahead
        </label>
      )}
      <p className="t-small" id={`${id}-sum`} aria-live="polite">
        {summary}
      </p>
      <button className="btn btn-quiet" disabled={disabled || suggesting || toAdd === 0}>
        {suggesting
          ? "Planning…"
          : horizon.kind === "ongoing"
            ? `Top up to ${horizon.ahead} ahead`
            : `Suggest ${toAdd || ""} ${toAdd === 1 ? "lesson" : "lessons"}`.replace("  ", " ")}
      </button>
      <span className="hint">
        {structured
          ? "From the plan's next objectives, in order. Slides are made when you open a lesson."
          : "Topics in order, none they have had before. Slides are made when you open a lesson."}{" "}
        Dates stay with the schedule.
      </span>
    </form>
  );
}
