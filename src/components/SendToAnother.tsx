"use client";

import Link from "next/link";
import { useState } from "react";
import { api } from "@/lib/api";

/**
 * Send this homework to another child (F11-T04, D37). They get their own
 * homework, built for them from what this one practises, and it is sent to
 * them at once. Nothing of this child's goes with it.
 */
export function SendToAnother({
  lessonId,
  studentName,
  others,
}: {
  lessonId: string;
  studentName: string;
  others: { id: string; name: string }[];
}) {
  const [to, setTo] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [made, setMade] = useState<{ id: string; name: string; built: boolean } | null>(null);
  const name = others.find((o) => o.id === to)?.name ?? "";

  async function send() {
    if (!to) return;
    setBusy(true);
    setError(null);
    const result = await api<{ id: string; built: boolean }>(
      `/api/lessons/${lessonId}/homework/copy`,
      { method: "POST", json: { studentId: to } },
      "Could not make it. Try again.",
    );
    setBusy(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setMade({ id: result.data.id, name, built: result.data.built });
    setTo("");
  }

  return (
    <details className="group border-t border-line pt-4">
      <summary className="cursor-pointer t-small font-semibold text-accent">Send to another child</summary>
      <div className="mt-3 space-y-2">
        <p className="hint">
          They get their own homework on the same thing, built for them: their level, their
          interests, their games. Nothing of {studentName}&apos;s goes with it. It is sent to them
          straight away.
        </p>
        <div className="flex flex-wrap gap-2">
          <select
            value={to}
            onChange={(e) => setTo(e.target.value)}
            className="field flex-1"
            aria-label="Child to send it to"
            disabled={busy}
          >
            <option value="">Pick a child</option>
            {others.map((o) => (
              <option key={o.id} value={o.id}>
                {o.name}
              </option>
            ))}
          </select>
          <button type="button" className="btn btn-soft" disabled={!to || busy} onClick={() => void send()}>
            {busy ? "Making it… (about half a minute)" : name ? `Make it for ${name}` : "Make it"}
          </button>
        </div>
        {made && (
          <p className="note">
            {made.built ? `Made and sent to ${made.name}.` : `Made for ${made.name}; the games are still being built.`}{" "}
            <Link href={`/lesson/${made.id}/review?view=homework`} className="font-semibold underline underline-offset-2">
              Open it
            </Link>
          </p>
        )}
        {error && <p className="note note-warn">{error}</p>}
      </div>
    </details>
  );
}
