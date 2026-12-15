"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useIssueLink } from "@/components/IssuedLinks";

type Row = {
  id: string;
  email: string;
  name: string;
  active: boolean;
  /** Where the account stands, if it is not the tutor's own yet. */
  status: string | null;
  students: number;
  /** One more line: agency, recent lessons, the latest one. */
  detail?: string;
};

export function TutorAdmin({
  tutors,
  filters,
  empty = "No tutors yet.",
}: {
  tutors: Row[];
  /** Search and filters, between the create form and the list (Admin V2 directory). */
  filters?: React.ReactNode;
  empty?: string;
}) {
  const router = useRouter();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** A reset or suspension that was refused: it has no form to show it in. */
  const [listError, setListError] = useState<string | null>(null);
  const issueLink = useIssueLink();

  async function create(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);

    try {
      const res = await fetch("/api/tutors", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, email }),
      });
      const body = (await res.json().catch(() => ({}))) as {
        id?: string;
        email?: string;
        name?: string;
        link?: string;
        expiresAt?: string;
        error?: string;
      };
      if (!res.ok || !body.id || !body.email || !body.link || !body.expiresAt) {
        // No refresh here: if this browser has since signed in as someone
        // else, a refresh would leave the page and take the reason with it.
        setError(body.error ?? "Could not create the account.");
        return;
      }
      issueLink({
        tutorId: body.id,
        name: body.name ?? name,
        login: body.email,
        link: body.link,
        expiresAt: body.expiresAt,
      });
      setName("");
      setEmail("");
      router.refresh();
    } catch {
      setError("Could not reach the server. Check the connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  async function patch(id: string, payload: Record<string, unknown>) {
    setListError(null);
    try {
      const res = await fetch(`/api/tutors/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const body = (await res.json().catch(() => ({}))) as {
        link?: string;
        expiresAt?: string;
        error?: string;
      };
      if (!res.ok) {
        setListError(body.error ?? "That did not work. Try again.");
        return;
      }
      if (body.link && body.expiresAt) {
        const row = tutors.find((t) => t.id === id);
        issueLink({
          tutorId: id,
          name: row?.name ?? "",
          login: row?.email ?? "",
          link: body.link,
          expiresAt: body.expiresAt,
        });
      }
      router.refresh();
    } catch {
      setListError("Could not reach the server. Check the connection and try again.");
    }
  }

  return (
    <div className="stack-lg">
      <form onSubmit={create} className="card space-y-4 p-5">
        <p className="t-subtitle">Add a tutor</p>
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="block">
            <span className="label">Name</span>
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              required
              className="field"
            />
          </label>
          <label className="block">
            <span className="label">Login</span>
            <input
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              required
              className="field"
            />
            <span className="hint">
              A short name like anna.k, or an email. It never changes; they add their own email after signing in.
            </span>
          </label>
        </div>
        <p className="t-small t-muted">
          You get a link to send them. They choose their own password and
          confirm their own email - nobody else ever knows the password.
        </p>
        {error && <p className="note note-warn">{error}</p>}
        <button disabled={busy} className="btn btn-primary">
          {busy ? "Creating…" : "Create account"}
        </button>
      </form>

      {filters}

      {listError && <p className="note note-warn">{listError}</p>}

      {tutors.length === 0 ? (
        <p className="card border-dashed p-8 text-center t-small t-muted">
          {empty}
        </p>
      ) : (
        <ul className="card divide-y divide-line">
          {tutors.map((tutor) => (
            <li
              key={tutor.id}
              className="flex flex-wrap items-center justify-between gap-3 px-4 py-3.5"
            >
              <Link href={`/admin/tutors/${tutor.id}`} className="min-w-0 flex-1">
                <span className="block truncate t-small font-medium underline-offset-2 hover:underline">
                  {tutor.name}
                  {!tutor.active && (
                    <span className="ml-2 t-caption t-muted">
                      suspended
                    </span>
                  )}
                </span>
                <span className="block truncate t-caption t-muted">
                  {tutor.email} &middot; {tutor.students}{" "}
                  {tutor.students === 1 ? "student" : "students"}
                  {tutor.status && ` · ${tutor.status}`}
                </span>
                {tutor.detail && <span className="block truncate t-caption t-muted">{tutor.detail}</span>}
              </Link>
              <span className="flex max-w-full shrink-0 flex-wrap gap-2">
                <button
                  onClick={() => {
                    if (
                      window.confirm(
                        `Make a new sign-in link for ${tutor.name}? Their current password and any earlier link stop working, and they are signed out everywhere until they use it.`,
                      )
                    ) {
                      void patch(tutor.id, { resetPassword: true });
                    }
                  }}
                  className="btn btn-quiet t-caption"
                >
                  New sign-in link
                </button>
                <button
                  onClick={() => void patch(tutor.id, { active: !tutor.active })}
                  className="btn btn-quiet t-caption"
                >
                  {tutor.active ? "Suspend" : "Restore"}
                </button>
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
