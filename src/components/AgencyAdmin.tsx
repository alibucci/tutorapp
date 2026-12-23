"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { api } from "@/lib/api";
import { useIssueLink } from "@/components/IssuedLinks";
import { AGENCY_NAME_MAX, type AgencyRole } from "@/lib/types";

type AgencyTutor = {
  id: string;
  name: string;
  email: string;
  active: boolean;
  agencyRole?: AgencyRole;
};

type AgencyStudent = { id: string; name: string; tutorId: string };

/** One agency as the admin page shows it: the record plus its roster. */
export type AgencyRow = {
  id: string;
  name: string;
  createdAt: string;
  archivedAt?: string;
  tutors: AgencyTutor[];
  students: AgencyStudent[];
};

export type AdminTutorRow = {
  id: string;
  name: string;
  email: string;
  active: boolean;
  agencyId?: string;
  agencyRole?: AgencyRole;
};

/**
 * Agencies on /admin (F17-T02): make, rename and archive one; put a tutor in
 * it and set their role; move one of its students to another of its tutors.
 * Functional only: the same controls and classes as the rest of the admin
 * page, and the whole section is hidden by the page while AGENCY_TENANTS is
 * off.
 */
export function AgencyAdmin({ agencies, tutors }: { agencies: AgencyRow[]; tutors: AdminTutorRow[] }) {
  const router = useRouter();
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const live = agencies.filter((a) => !a.archivedAt);
  const archived = agencies.filter((a) => a.archivedAt);

  async function create(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setProblem(null);
    const r = await api("/api/agencies", { method: "POST", json: { name } });
    setBusy(false);
    if (!r.ok) {
      setProblem(r.error);
      return;
    }
    setName("");
    router.refresh();
  }

  return (
    <div className="stack-lg">
      <form onSubmit={create} className="card space-y-4 p-5">
        <p className="t-subtitle">Add an agency</p>
        <label className="block">
          <span className="label">Name</span>
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            required
            maxLength={AGENCY_NAME_MAX}
            className="field"
          />
        </label>
        <button disabled={busy} className="btn btn-primary">
          {busy ? "Creating…" : "Create agency"}
        </button>
      </form>

      {problem && <p className="note note-warn">{problem}</p>}

      {live.length === 0 && archived.length === 0 && (
        <p className="card border-dashed p-8 text-center t-small t-muted">No agencies yet.</p>
      )}

      <ul className="stack">
        {live.map((agency) => (
          <li key={agency.id}>
            <AgencyCard agency={agency} tutors={tutors} onProblem={setProblem} />
          </li>
        ))}
      </ul>

      {archived.length > 0 && (
        <section className="stack">
          <h3 className="t-title">Archived</h3>
          <ul className="card rows">
            {archived.map((agency) => (
              <li key={agency.id} className="row py-3">
                <span className="min-w-0">
                  <span className="block t-small font-medium">{agency.name}</span>
                  <span className="block t-caption t-muted">
                    {agency.tutors.length} {agency.tutors.length === 1 ? "tutor" : "tutors"} kept · inert
                  </span>
                </span>
                <span className="flex shrink-0 items-center gap-2">
                  <Link href={`/admin/agencies/${agency.id}`} className="btn btn-ghost btn-sm">
                    Oversight
                  </Link>
                  <span className="tag tag-warn">archived</span>
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

function AgencyCard({
  agency,
  tutors,
  onProblem,
}: {
  agency: AgencyRow;
  tutors: AdminTutorRow[];
  onProblem: (message: string | null) => void;
}) {
  const router = useRouter();
  const issueLink = useIssueLink();
  const [rename, setRename] = useState(agency.name);
  const [tutorId, setTutorId] = useState("");
  const [role, setRole] = useState<AgencyRole>("member");
  const [studentId, setStudentId] = useState("");
  const [toTutorId, setToTutorId] = useState("");
  const [busy, setBusy] = useState(false);

  const student = agency.students.find((s) => s.id === studentId);
  const tutorName = (id: string) => agency.tutors.find((t) => t.id === id)?.name ?? "(another tutor)";
  const joinable = tutors.filter((t) => !t.agencyId);

  async function send(url: string, method: string, json: unknown): Promise<boolean> {
    setBusy(true);
    onProblem(null);
    const r = await api(url, { method, json });
    setBusy(false);
    if (!r.ok) {
      onProblem(r.error);
      return false;
    }
    router.refresh();
    return true;
  }

  async function remove() {
    if (!window.confirm(`Archive ${agency.name}? Its records are kept; it becomes inert.`)) return;
    await send(`/api/agencies/${agency.id}`, "PATCH", { archived: true });
  }

  async function attach() {
    if (!tutorId) return;
    setBusy(true);
    onProblem(null);
    const r = await api<{
      id: string;
      name: string;
      email: string;
      invite?: { link: string; expiresAt: string };
    }>(`/api/agencies/${agency.id}`, { method: "PATCH", json: { tutorId, attach: true, agencyRole: role } });
    setBusy(false);
    if (!r.ok) {
      onProblem(r.error);
      return;
    }
    if (r.data.invite) {
      issueLink({
        tutorId: r.data.id,
        name: r.data.name,
        login: r.data.email,
        link: r.data.invite.link,
        expiresAt: r.data.invite.expiresAt,
        note: "Their earlier invitation link stopped working the moment this one was issued.",
      });
    }
    setTutorId("");
    router.refresh();
  }

  async function move() {
    if (!student || !toTutorId) return;
    // The tutor the page last saw is the expectation the server checks: a
    // student moved in another tab gives a 409 instead of a second move.
    if (
      await send(`/api/agencies/${agency.id}/move`, "POST", {
        studentId: student.id,
        fromTutorId: student.tutorId,
        toTutorId,
      })
    ) {
      setStudentId("");
      setToTutorId("");
    }
  }

  return (
    <section className="card card-pad stack-sm">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="font-semibold">{agency.name}</h3>
          <p className="t-caption t-muted">
            {agency.tutors.length} {agency.tutors.length === 1 ? "tutor" : "tutors"} ·{" "}
            {agency.students.length} {agency.students.length === 1 ? "student" : "students"}
          </p>
        </div>
        <span className="flex shrink-0 items-center gap-2">
          <Link href={`/admin/agencies/${agency.id}`} className="btn btn-ghost btn-sm">
            Oversight
          </Link>
          <button className="btn btn-quiet btn-sm" disabled={busy} onClick={() => void remove()}>
            Archive
          </button>
        </span>
      </div>

      <div className="grid gap-3 sm:grid-cols-[1fr_auto]">
        <label className="block">
          <span className="label">Name</span>
          <input value={rename} onChange={(e) => setRename(e.target.value)} maxLength={AGENCY_NAME_MAX} className="field" />
        </label>
        <button
          className="btn btn-quiet self-end"
          disabled={busy || !rename.trim() || rename.trim() === agency.name}
          onClick={() => void send(`/api/agencies/${agency.id}`, "PATCH", { name: rename })}
        >
          Rename
        </button>
      </div>

      <div className="space-y-2">
        <p className="label">Tutors</p>
        {agency.tutors.length === 0 ? (
          <p className="t-small t-muted">No tutors in this agency yet.</p>
        ) : (
          <ul className="divide-y divide-line">
            {agency.tutors.map((t) => (
              <li key={t.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <span className="min-w-0">
                  <span className="block t-small font-medium">
                    {t.name}
                    {!t.active && <span className="t-caption t-muted"> · suspended</span>}
                  </span>
                  <span className="block t-caption t-muted">{t.email}</span>
                </span>
                <span className="flex shrink-0 items-center gap-2">
                  <select
                    className="field"
                    aria-label={`${t.name}'s agency role`}
                    value={t.agencyRole ?? "clear"}
                    disabled={busy}
                    onChange={(e) =>
                      void send(`/api/agencies/${agency.id}`, "PATCH", {
                        tutorId: t.id,
                        agencyRole: e.target.value === "clear" ? null : e.target.value,
                      })
                    }
                  >
                    <option value="member">Member</option>
                    <option value="admin">Admin</option>
                    <option value="clear">No role</option>
                  </select>
                  <button
                    className="btn btn-quiet btn-sm"
                    disabled={busy}
                    onClick={() => void send(`/api/agencies/${agency.id}`, "PATCH", { tutorId: t.id, attach: false })}
                  >
                    Detach
                  </button>
                </span>
              </li>
            ))}
          </ul>
        )}

        {joinable.length > 0 && (
          <div className="grid gap-2 sm:grid-cols-[1fr_auto_auto]">
            <label className="block">
              <span className="label">Add a tutor</span>
              <select className="field" value={tutorId} onChange={(e) => setTutorId(e.target.value)}>
                <option value="">Choose a tutor…</option>
                {joinable.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name} ({t.email})
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="label">Role</span>
              <select className="field" value={role} onChange={(e) => setRole(e.target.value as AgencyRole)}>
                <option value="member">Member</option>
                <option value="admin">Admin</option>
              </select>
            </label>
            <button className="btn btn-primary self-end" disabled={busy || !tutorId} onClick={() => void attach()}>
              Attach
            </button>
          </div>
        )}
      </div>

      <div className="space-y-2 border-t border-line pt-3">
        <p className="label">Move a student</p>
        {agency.students.length === 0 || agency.tutors.length < 2 ? (
          <p className="t-small t-muted">A move needs a student and two tutors in this agency.</p>
        ) : (
          <div className="grid gap-2 sm:grid-cols-[1fr_1fr_auto]">
            <label className="block">
              <span className="label">Student</span>
              <select
                className="field"
                value={studentId}
                onChange={(e) => {
                  setStudentId(e.target.value);
                  setToTutorId("");
                }}
              >
                <option value="">Choose a student…</option>
                {agency.students.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} · with {tutorName(s.tutorId)}
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="label">Move to</span>
              <select className="field" value={toTutorId} onChange={(e) => setToTutorId(e.target.value)}>
                <option value="">Choose a tutor…</option>
                {agency.tutors
                  .filter((t) => t.id !== student?.tutorId && t.active)
                  .map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
              </select>
            </label>
            <button className="btn btn-primary self-end" disabled={busy || !student || !toTutorId} onClick={() => void move()}>
              Move
            </button>
          </div>
        )}
        <p className="t-caption t-muted">
          The student keeps their page, lessons and history; only the tutor who owns them changes.
        </p>
      </div>
    </section>
  );
}
