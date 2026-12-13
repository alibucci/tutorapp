"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { api } from "@/lib/api";
import { GROUP_MAX, GROUP_MIN } from "@/lib/groupRules";
import type { LessonPlan } from "@/lib/types";

type Item = { id: string; name: string };

/**
 * New plan (UI/UX V2, prototype 11): a button, and behind it who the plan is
 * for - one child, a saved group, or several children now. A child or group
 * with an open plan already gets that plan back, not a second one (the API
 * returns it), and the picker says so before the tutor presses.
 */
export function NewPlanPicker({
  students,
  groups,
  taken = [],
  inline = false,
}: {
  students: Item[];
  groups: Item[];
  /** Students and groups with an open plan already. */
  taken?: string[];
  /** Shown open on the page, with no Cancel (prototype: Plans). */
  inline?: boolean;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(inline);
  const [kind, setKind] = useState<"one" | "group" | "several">("one");
  const [studentId, setStudentId] = useState(students.find((s) => !taken.includes(s.id))?.id ?? students[0]?.id ?? "");
  const [groupId, setGroupId] = useState(groups.find((g) => !taken.includes(g.id))?.id ?? groups[0]?.id ?? "");
  const [several, setSeveral] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function create() {
    setBusy(true);
    setError(null);
    const json =
      kind === "one" ? { studentId } : kind === "group" ? { groupId } : { studentIds: several };
    const result = await api<LessonPlan>("/api/plans", { method: "POST", json });
    if (!result.ok) {
      setBusy(false);
      setError(result.error);
      return;
    }
    router.push(`/plans/${result.data.id}`);
  }

  if (!open) {
    return (
      <button type="button" className="btn btn-primary" onClick={() => setOpen(true)} disabled={!students.length}>
        + New plan
      </button>
    );
  }

  const ready =
    kind === "one" ? Boolean(studentId) : kind === "group" ? Boolean(groupId) : several.length >= GROUP_MIN && several.length <= GROUP_MAX;
  const takenNames = (kind === "group" ? groups : students).filter((x) => taken.includes(x.id)).map((x) => x.name.split(/\s+/)[0]);
  const pickedTaken = (kind === "one" && taken.includes(studentId)) || (kind === "group" && taken.includes(groupId));

  return (
    <section className="card card-pad stack v2-plan-new" aria-labelledby="new-plan-title">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 id="new-plan-title" className="t-title">
            New plan
          </h2>
          <p className="t-small t-muted">Who is it for?</p>
        </div>
        {!inline && (
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => setOpen(false)}>
            Cancel
          </button>
        )}
      </div>
      <div className="v2-chips" role="radiogroup" aria-label="Who for">
        {(
          [
            ["one", "One child"],
            ...(groups.length ? [["group", "Saved group"]] : []),
            ...(students.length >= GROUP_MIN ? [["several", "Several children"]] : []),
          ] as [typeof kind, string][]
        ).map(([id, label]) => (
          <button key={id} type="button" role="radio" aria-checked={kind === id} onClick={() => setKind(id)} className={kind === id ? "v2-chip v2-chip-on" : "v2-chip"}>
            {label}
          </button>
        ))}
      </div>

      {kind !== "several" && (
        <div className="v2-chips" role="radiogroup" aria-label={kind === "one" ? "Which child" : "Which group"}>
          {(kind === "one" ? students : groups).map((x) => {
            const on = (kind === "one" ? studentId : groupId) === x.id;
            return (
              <button
                key={x.id}
                type="button"
                role="radio"
                aria-checked={on}
                onClick={() => (kind === "one" ? setStudentId(x.id) : setGroupId(x.id))}
                className={on ? "v2-chip v2-chip-on" : "v2-chip"}
              >
                {x.name}
              </button>
            );
          })}
        </div>
      )}
      {kind === "several" && (
        <fieldset className="space-y-1.5">
          <legend className="hint">They are saved as a group, so you can pick them in one tap next time.</legend>
          {students.map((s) => (
            <label key={s.id} className="flex items-center gap-2 t-small">
              <input
                type="checkbox"
                checked={several.includes(s.id)}
                onChange={(e) =>
                  setSeveral((prev) => (e.target.checked ? [...prev, s.id] : prev.filter((x) => x !== s.id)))
                }
              />
              {s.name}
            </label>
          ))}
        </fieldset>
      )}
      {kind !== "several" && takenNames.length > 0 && (
        <p className="t-small t-muted">
          {takenNames.join(", ")} {takenNames.length === 1 ? "has" : "have"} one already
          {pickedTaken ? " - Open the plan opens it, no second plan is made." : "."}
        </p>
      )}
      {error && <p className="note note-warn">{error}</p>}
      <button className="btn btn-primary self-end" disabled={busy || !ready} onClick={() => void create()}>
        {busy ? "Opening…" : "Open the plan"}
      </button>
    </section>
  );
}
