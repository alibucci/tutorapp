"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { LessonTimesFields, timesComplete, timesDraftOf, timesOf } from "@/components/LessonTimesFields";
import { ProfileFields, draftOf, profileOf } from "@/components/ProfileFields";
import type { Student } from "@/lib/types";

/** Two names the same, give or take case and spacing. */
const sameName = (a: string, b: string) => a.trim().replace(/\s+/g, " ").toLowerCase() === b.trim().replace(/\s+/g, " ").toLowerCase();

/**
 * Add a student (UI/UX V2, prototype 05): the name, and whatever the tutor
 * already knows. No family access and no recording consent here (founders'
 * correction, 12 Dec 2026): those live in the student's Settings, after the
 * student exists. Without consent only the tutor's own voice is used, which
 * is the safe default.
 */
export function AddStudentForm({ existingNames }: { existingNames: string[] }) {
  const router = useRouter();
  const [name, setName] = useState("");
  const [profile, setProfile] = useState(() => draftOf(undefined));
  const [times, setTimes] = useState(() => timesDraftOf(undefined));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Two children can share a name; the tutor is only told, never stopped.
  const duplicate = name.trim() ? existingNames.find((n) => sameName(n, name)) : undefined;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/students", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name,
          profile: profileOf(profile),
          ...(timesOf(times) && { lessonTimes: timesOf(times) }),
        }),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(body.error ?? "Could not add the student. Nothing was saved - try again.");
      }
      const student = (await res.json()) as Student;
      router.push(`/student/${student.id}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not add the student. Nothing was saved - try again.");
      setBusy(false);
    }
  }

  const first = name.trim().split(/\s+/)[0] || "them";

  return (
    <form onSubmit={submit} className="stack-lg">
      <section className="card card-pad v2-form-card space-y-5">
        <label className="block">
          <span className="label">Name</span>
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            required
            maxLength={80}
            autoFocus
            className="field v2-name-field"
          />
          {duplicate && (
            <span className="hint" role="status">
              You already have a student called {duplicate}. Add another only if it is a different child.
            </span>
          )}
        </label>

        <ProfileFields
          draft={profile}
          onChange={setProfile}
          aboutHint="The homework theme is made from this. Leave it empty and a ready-made one is used."
        />
      </section>

      <details className="card card-pad v2-more" open={Boolean(timesOf(times))}>
        <summary>Lesson days and times</summary>
        <p className="hint mt-2">
          Optional. Set them and {first}&rsquo;s lessons show on your Home schedule.
        </p>
        <div className="mt-3">
          <LessonTimesFields draft={times} onChange={setTimes} legend="When the lessons usually are" />
        </div>
      </details>

      <p className="t-small t-muted">
        Family sign-in and recording consent are set on {first}&rsquo;s page, under Settings, once
        they are added. Until then only your own voice is used in lessons.
      </p>

      {error && (
        <p className="note note-warn" role="alert">
          {error}
        </p>
      )}

      <div className="v2-form-actions">
        <Link href="/" className="btn btn-ghost">
          Cancel
        </Link>
        <button disabled={busy || !name.trim() || !timesComplete(times)} className="btn btn-primary btn-lg">
          {busy ? (profile.about.trim() ? "Adding and making a theme…" : "Adding…") : "Add student"}
        </button>
      </div>
    </form>
  );
}
