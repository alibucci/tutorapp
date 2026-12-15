"use client";

import { api } from "@/lib/api";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import type { ParentReport, ParentReportBody, ParentReportRevision, Student } from "@/lib/types";

/**
 * The tutor gate. A draft is written by the model; nothing reaches a parent
 * until someone who was in the room has read it.
 */
/** Week dates are calendar days; read at noon UTC so no timezone shifts them. */
const WEEK = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
/** Revision times are shown in one fixed zone, so server and browser agree. */
const CHANGE_AT = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" });

export function ReportsPanel({
  student,
  reports,
  staleReports = [],
}: {
  student: Student;
  reports: ParentReport[];
  /** Notes whose evidence changed after they were written (F16-T03). */
  staleReports?: string[];
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function draft() {
    setBusy(true);
    setError(null);
    const result = await api(
      `/api/students/${student.id}/reports`,
      { method: "POST", json: {} },
      "Could not draft the note.",
    );
    setBusy(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    router.refresh();
  }

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <h2 className="t-title">Weekly note</h2>
        <button
          onClick={() => void draft()}
          disabled={busy}
          className="btn btn-soft btn-sm"
        >
          {busy ? "Drafting..." : "Draft this week"}
        </button>
      </div>

      {error && <p className="note note-warn">{error}</p>}

      {reports.length === 0 ? (
        <p className="empty">
          No notes yet. A draft is written from the week&rsquo;s lessons; you
          read and edit it before the parent sees anything.
        </p>
      ) : (
        <div className="space-y-4">
          {reports.map((report) => (
            <ReportCard
              key={report.id}
              report={report}
              tutorId={student.tutorId}
              stale={staleReports.includes(report.id)}
            />
          ))}
        </div>
      )}
    </section>
  );
}

function ReportCard({
  report,
  tutorId,
  stale,
}: {
  report: ParentReport;
  /** The tutor who teaches the child now: a note published by another one is not shown (F16-T04). */
  tutorId: string;
  stale: boolean;
}) {
  const router = useRouter();
  const [body, setBody] = useState<ParentReportBody>(report.body);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const approved = Boolean(report.approvedAt);
  // The note was published for a tutor who no longer teaches this child, or a
  // move revoked it: it stays on the record, but the family link does not show
  // it until a tutor approves it again (F16-T04).
  const revoked = Boolean(report.revokedAt) || Boolean(report.publishedBy && report.publishedBy !== tutorId);
  const rejected = Boolean(report.rejectedAt) && !approved;
  // Typed-in changes that are not saved yet.
  const dirty = JSON.stringify(body) !== JSON.stringify(report.body);

  // Leaving the page would lose them, so the browser asks first.
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  async function send(patch: Record<string, unknown>, fallback: string) {
    setBusy(true);
    setError(null);
    const result = await api(
      `/api/reports/${report.id}`,
      { method: "PATCH", json: patch },
      fallback,
    );
    setBusy(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    router.refresh();
  }

  const save = (approve: boolean) => send({ body, approved: approve }, "Could not save the note.");
  // The tutor has looked again at the evidence as it now is: the approved
  // words stand, and the parent can see them again. If they also edited the
  // text, the edited version is saved (and needs approving again).
  const revalidate = () => send({ body, revalidated: true }, "Could not revalidate the note.");
  // A fresh draft from the current week, for notes not yet approved.
  const regenerate = () => send({ regenerate: true }, "Could not write the note again.");
  function reject() {
    const reason = window.prompt("Why are you rejecting this draft? The reason stays with the note.") ?? "";
    if (!reason.trim()) {
      setError("Say why you are rejecting this draft.");
      return;
    }
    void send({ rejected: { reason } }, "Could not reject the note.");
  }

  return (
    // Anchored so the dashboard's "review and approve" row lands on this note.
    <div id={`report-${report.id}`} className="scroll-mt-6 space-y-4 card p-5">
      <div className="flex items-baseline justify-between gap-3">
        <span className="t-subtitle">
          {WEEK.format(new Date(`${report.weekStart}T12:00:00Z`))} &ndash;{" "}
          {WEEK.format(new Date(`${report.weekEnd}T12:00:00Z`))}
        </span>
        <span className="t-caption t-muted">
          {stale
            ? approved
              ? "hidden from the parent until you revalidate it"
              : "not yet visible to the parent"
            : !approved
              ? "not yet visible to the parent"
              : revoked
                ? "hidden from the parent - the tutor changed"
                : "visible to parent"}
        </span>
      </div>

      {stale && (
        <p className="note note-warn">
          The evidence changed since this note was written: a new lesson or
          practice result, or a corrected summary. Check it against the facts
          as they are now, or write it again.
        </p>
      )}
      {rejected && (
        <p className="note note-warn">
          Rejected: {report.rejectionReason} The draft and its history are kept.
        </p>
      )}
      {revoked && approved && !stale && (
        <p className="note note-warn">
          A different tutor published this note, or the child&rsquo;s move revoked it. It stays on the
          record; approve it again to show it to the family.
        </p>
      )}

      <Field
        label="What moved this week"
        value={body.trajectory}
        rows={3}
        onChange={(trajectory) => setBody({ ...body, trajectory })}
      />
      <ListField
        label="Strengths"
        items={body.strengths}
        onChange={(strengths) => setBody({ ...body, strengths })}
      />
      <ListField
        label="Wins"
        items={body.wins}
        onChange={(wins) => setBody({ ...body, wins })}
      />
      <ListField
        label="Working on"
        items={body.working}
        onChange={(working) => setBody({ ...body, working })}
      />
      <ListField
        label="At home"
        items={body.atHome}
        onChange={(atHome) => setBody({ ...body, atHome })}
      />

      {report.original && report.editedByTutor && (
        <OriginalText original={report.original} revisions={report.revisions} />
      )}

      <div className="flex flex-wrap gap-2 border-t border-line pt-3">
        {stale ? (
          <button
            onClick={() => void revalidate()}
            disabled={busy}
            className="btn btn-primary"
          >
            {busy ? "Saving..." : dirty ? "Save and revalidate" : "Revalidated - still accurate"}
          </button>
        ) : !approved || dirty ? (
          <button
            onClick={() => void save(true)}
            disabled={busy}
            className="btn btn-primary"
          >
            {busy ? "Saving..." : approved ? "Approve changes" : "Approve"}
          </button>
        ) : revoked ? (
          <button
            onClick={() => void save(true)}
            disabled={busy}
            className="btn btn-primary"
          >
            {busy ? "Saving..." : "Publish for this family"}
          </button>
        ) : (
          <button
            onClick={() => void save(false)}
            disabled={busy}
            className="btn btn-quiet"
          >
            Unpublish
          </button>
        )}
        {stale && approved && (
          <button
            onClick={() => void send({ approved: false }, "Could not withdraw the approval.")}
            disabled={busy}
            className="btn btn-quiet"
          >
            Unpublish
          </button>
        )}
        {dirty && (
          <>
            <button
              onClick={() => void save(false)}
              disabled={busy}
              className="btn btn-soft"
            >
              Save as draft
            </button>
            <button
              onClick={() => setBody(report.body)}
              disabled={busy}
              className="btn btn-quiet"
            >
              Discard edits
            </button>
          </>
        )}
        {!approved && !dirty && (
          <>
            <button onClick={() => void regenerate()} disabled={busy} className="btn btn-soft">
              Write it again
            </button>
            <button onClick={reject} disabled={busy} className="btn btn-quiet">
              Reject draft
            </button>
          </>
        )}
        <span className="self-center t-caption t-muted">
          {stale
            ? "The parent is not shown this note meanwhile."
            : revoked
              ? "The family link does not show this note while it is revoked."
              : dirty
                ? approved
                  ? "Unsaved edits. The parent still sees the version you approved until you save."
                  : "Unsaved edits."
                : rejected
                  ? "Rejected. Write it again from the current evidence, or edit and approve it."
                  : report.editedByTutor
                    ? "Edited by you"
                    : "Written from the week's lessons"}
        </span>
      </div>
      {error && <p className="note note-warn">{error}</p>}
    </div>
  );
}

/**
 * The text exactly as the model wrote it, so an edit is traceable to what it
 * changed. Collapsed until the tutor asks for it.
 */
function OriginalText({
  original,
  revisions = [],
}: {
  original: ParentReportBody;
  revisions?: ParentReportRevision[];
}) {
  const last = revisions.at(-1);
  // Notes from before revisions were recorded only have the text from before
  // the next edit; say that rather than call it the generated text.
  const generated = revisions[0]?.kind === "generated";
  const lists: [string, string[]][] = [
    ["Strengths", original.strengths],
    ["Wins", original.wins],
    ["Working on", original.working],
    ["At home", original.atHome],
  ];
  return (
    <details className="border-t border-line pt-3">
      <summary className="cursor-pointer t-caption t-muted">
        {generated ? "Original generated text" : "Text before the first kept change"}
        {revisions.length > 0 && ` · ${revisions.length} change${revisions.length === 1 ? "" : "s"} kept`}
      </summary>
      <div className="mt-2 space-y-2 t-small">
        <p>{original.trajectory}</p>
        {lists
          .filter(([, items]) => items.length > 0)
          .map(([label, items]) => (
            <p key={label}>
              <span className="t-muted">{label}: </span>
              {items.join("; ")}
            </p>
          ))}
        {last && (
          <p className="t-caption t-muted">
            Last change {CHANGE_AT.format(new Date(last.at))} by {last.by === "model" ? "the model" : "you"}.
          </p>
        )}
      </div>
    </details>
  );
}

function Field({
  label,
  value,
  rows,
  onChange,
}: {
  label: string;
  value: string;
  rows: number;
  onChange: (v: string) => void;
}) {
  return (
    <label className="block">
      <span className="mb-1.5 block t-eyebrow">
        {label}
      </span>
      <textarea
        value={value}
        rows={rows}
        onChange={(e) => onChange(e.target.value)}
        className="field"
      />
    </label>
  );
}

/** One line per item - simplest thing that lets a tutor cut a bad sentence. */
function ListField({
  label,
  items,
  onChange,
}: {
  label: string;
  items: string[];
  onChange: (v: string[]) => void;
}) {
  return (
    <label className="block">
      <span className="mb-1.5 block t-eyebrow">
        {label}
      </span>
      <textarea
        value={items.join("\n")}
        rows={Math.max(2, items.length)}
        onChange={(e) =>
          onChange(e.target.value.split("\n").filter((l) => l.trim() !== ""))
        }
        className="field"
      />
      <span className="mt-1 block t-caption t-muted">One per line.</span>
    </label>
  );
}
