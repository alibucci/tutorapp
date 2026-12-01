"use client";

import type { LessonBrief } from "@/lib/types";

/**
 * What the tutor sets for one lesson only (the customized way in, F03-T05):
 * objectives, length, kinds of activity and instructions. Shared by "name a
 * topic" on the board and the lesson's own page. It never changes the
 * child's page or the tutor's defaults.
 */
export type BriefDraft = { objectives: string; minutes: string; activities: string; instructions: string };

export const emptyBrief: BriefDraft = { objectives: "", minutes: "", activities: "", instructions: "" };

export function draftOf(brief: LessonBrief | undefined): BriefDraft {
  return {
    objectives: (brief?.objectives ?? []).join("\n"),
    minutes: brief?.minutes ? String(brief.minutes) : "",
    activities: brief?.activities ?? "",
    instructions: brief?.instructions ?? "",
  };
}

/** The draft as the server takes it; null when nothing is set (a quick lesson). */
export function briefOf(d: BriefDraft): LessonBrief | null {
  const objectives = d.objectives.split("\n").map((o) => o.trim()).filter(Boolean);
  const out: LessonBrief = {
    ...(objectives.length && { objectives }),
    ...(d.minutes && { minutes: Number(d.minutes) }),
    ...(d.activities.trim() && { activities: d.activities.trim() }),
    ...(d.instructions.trim() && { instructions: d.instructions.trim() }),
  };
  return Object.keys(out).length ? out : null;
}

export function BriefFields({
  value,
  onChange,
  planMinutes,
}: {
  value: BriefDraft;
  onChange: (next: BriefDraft) => void;
  /** The plan's own length, shown as the default. */
  planMinutes?: number;
}) {
  const set = (patch: Partial<BriefDraft>) => onChange({ ...value, ...patch });
  return (
    <div className="stack-sm">
      <label className="block">
        <span className="label">By the end they can (one per line)</span>
        <textarea
          className="field"
          rows={2}
          maxLength={800}
          value={value.objectives}
          placeholder="Ask and answer about last weekend with went, saw, ate"
          onChange={(e) => set({ objectives: e.target.value })}
        />
      </label>
      <div className="grid gap-3 sm:grid-cols-[10rem_1fr]">
        <label className="block">
          <span className="label">Length</span>
          <select className="field" value={value.minutes} onChange={(e) => set({ minutes: e.target.value })}>
            <option value="">{planMinutes ? `The plan's (${planMinutes} min)` : "The plan's"}</option>
            {[20, 30, 45, 60, 90].map((m) => (
              <option key={m} value={m}>{m} minutes</option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className="label">Activities you want</span>
          <input
            className="field"
            maxLength={400}
            value={value.activities}
            placeholder="A role-play, something with movement"
            onChange={(e) => set({ activities: e.target.value })}
          />
        </label>
      </div>
      <label className="block">
        <span className="label">Anything else for this lesson</span>
        <textarea
          className="field"
          rows={2}
          maxLength={400}
          value={value.instructions}
          placeholder="Use the pictures from unit 3. Little writing."
          onChange={(e) => set({ instructions: e.target.value })}
        />
      </label>
      <span className="hint">
        For this lesson only. It comes before your usual way of teaching, never before what the learning programme
        requires or avoids, and is not saved to the child&rsquo;s page.
      </span>
    </div>
  );
}
