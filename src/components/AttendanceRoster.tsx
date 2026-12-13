"use client";

import { useState } from "react";
import { api } from "@/lib/api";
import { ATTENDANCE_LABEL } from "@/lib/attendance";
import { ATTENDANCE, type Attendance } from "@/lib/types";

type Child = { id: string; name: string };

/**
 * Who is in the room (UI/UX V2, group lesson and results): one mark per
 * child, saved as it is picked. Unmarked stays "Not marked", never assumed.
 * It is a record of the room only: it identifies no speaker, scores nothing,
 * and does not change who gets homework.
 */
export function AttendanceRoster({
  lessonId,
  roster,
  marks: initial,
  title = "Classroom",
}: {
  lessonId: string;
  roster: Child[];
  marks: Partial<Record<string, Attendance>>;
  title?: string;
}) {
  const [marks, setMarks] = useState(initial);
  const [state, setState] = useState<"idle" | "saving" | "saved" | "failed">("idle");

  async function mark(childId: string, value: Attendance) {
    const next = { ...marks, [childId]: value };
    if (value === "unknown") delete next[childId];
    const before = marks;
    setMarks(next);
    setState("saving");
    const result = await api(`/api/lessons/${lessonId}`, { method: "PATCH", json: { attendance: next } });
    if (!result.ok) {
      setMarks(before);
      setState("failed");
      return;
    }
    setState("saved");
  }

  const here = roster.filter((c) => {
    const m = marks[c.id];
    return m === "present" || m === "late" || m === "left-early";
  }).length;

  return (
    <section className="card card-pad stack-sm" aria-labelledby={`roster-${lessonId}`}>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id={`roster-${lessonId}`} className="t-subtitle font-semibold">
          {title}
        </h2>
        <span className="t-caption t-muted" aria-live="polite">
          {state === "saving"
            ? "Saving…"
            : state === "failed"
              ? "Not saved - try again"
              : `${here} of ${roster.length} here`}
        </span>
      </div>
      <ul className="v2-roster">
        {roster.map((c) => (
          <li key={c.id}>
            <span className="min-w-0 flex-1 truncate t-small font-medium">{c.name}</span>
            <select
              className={`v2-roster-mark v2-mark-${marks[c.id] ?? "unknown"}`}
              value={marks[c.id] ?? "unknown"}
              onChange={(e) => void mark(c.id, e.target.value as Attendance)}
              aria-label={`${c.name}: attendance`}
            >
              {ATTENDANCE.map((a) => (
                <option key={a} value={a}>
                  {ATTENDANCE_LABEL[a]}
                </option>
              ))}
            </select>
          </li>
        ))}
      </ul>
      <p className="t-caption t-muted">
        Teaching is to the whole group. This only records who was in the room: it does not say who spoke, and it does
        not change homework.
      </p>
    </section>
  );
}
