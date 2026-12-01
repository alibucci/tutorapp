"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { api } from "@/lib/api";

/**
 * Archive a child the tutor no longer teaches, or bring them back.
 *
 * Archiving deletes nothing. It takes the child off the list and shuts every
 * door the family had - links, sign-in, open sessions - which is what a tutor
 * means by "remove" almost every time, without the part that cannot be undone.
 */
export function ArchiveStudent({
  studentId,
  studentName,
  archived,
  groups = [],
}: {
  studentId: string;
  studentName: string;
  archived: boolean;
  /** Saved groups they are in: archiving takes them out of each. */
  groups?: string[];
}) {
  const router = useRouter();
  const [confirming, setConfirming] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function change(archive: boolean) {
    setConfirming(false);
    setBusy(true);
    setError(null);
    const result = await api(`/api/students/${studentId}`, {
      method: "PATCH",
      json: { archived: archive },
    });
    setBusy(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    if (archive) router.push("/");
    else router.refresh();
  }

  // Deleting is a second step after archiving, and asks for the name typed
  // out: it removes everything and cannot be undone. The server checks both.
  async function remove() {
    setDeleting(false);
    setBusy(true);
    setError(null);
    const result = await api(`/api/students/${studentId}`, {
      method: "DELETE",
      json: { confirm: studentName },
    });
    setBusy(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    router.push("/");
  }

  if (archived) {
    return (
      <div className="note note-warn space-y-2">
        <p>
          {studentName} is archived. Their links and sign-in do not work, and they
          are not on your list. Lessons and homework are all still here.
        </p>
        <div className="flex flex-wrap gap-2">
          <button onClick={() => void change(false)} disabled={busy} className="btn btn-quiet">
            {busy ? "Working…" : "Restore"}
          </button>
          <button onClick={() => setDeleting(true)} disabled={busy} className="btn btn-quiet">
            Delete permanently
          </button>
        </div>
        {error && <p>{error}</p>}
        <ConfirmDialog
          open={deleting}
          title={`Delete ${studentName} for good?`}
          body={`Everything about ${studentName} is removed: the profile, every lesson with its transcript and summary, homework and pictures, weekly notes, their lesson plan and what the app has learnt about them. It cannot be undone or restored. Messages already sent to the family stay where they were sent.`}
          confirmLabel="Delete for good"
          cancelLabel="Keep"
          typeToConfirm={studentName}
          onConfirm={() => void remove()}
          onCancel={() => setDeleting(false)}
        />
      </div>
    );
  }

  return (
    <div>
      <button onClick={() => setConfirming(true)} disabled={busy} className="btn btn-quiet">
        {busy ? "Archiving…" : "Archive student"}
      </button>
      {error && <p className="note note-warn mt-2">{error}</p>}
      <ConfirmDialog
        open={confirming}
        title={`Archive ${studentName}?`}
        body={`${studentName} leaves your list, and their private links and family sign-in stop working on every phone. Nothing is deleted - you can restore them from the bottom of your home page.${
          groups.length
            ? ` They also leave ${groups.length === 1 ? "the group" : "the groups"} ${groups.map((g) => `"${g}"`).join(", ")}.`
            : ""
        }`}
        confirmLabel="Archive"
        cancelLabel="Keep"
        onConfirm={() => void change(true)}
        onCancel={() => setConfirming(false)}
      />
    </div>
  );
}
