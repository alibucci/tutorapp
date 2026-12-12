"use client";

import { useMemo, useState } from "react";
import {
  OVERSIGHT_PAGE_SIZE,
  pageTutorRows,
  type AgencyOverview,
  type OversightStatus,
  type OversightStatusFilter,
  type TutorOversightRow,
} from "@/lib/agencyOversightView";

/**
 * The agency oversight screen (F17-T03): counts and statuses for one tenant,
 * with a tutor search, a freshness filter and paging for a large roster.
 *
 * Functional only. It shows no child name, no private note and no ranking:
 * a tutor row is a directory entry, listed by name, with the freshness of its
 * records stated plainly. Metrics the records cannot answer are written as
 * "not available" rather than guessed.
 *
 * The server page has already passed the F17-T02 door; this component only
 * displays the payload it was given and filters it in the browser.
 */

const WHEN = new Intl.DateTimeFormat("en-GB", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "UTC",
});

/** A fixed-zone timestamp, so the server and browser render the same text. */
function when(iso: string | null): string {
  if (!iso) return "No activity recorded";
  const at = new Date(iso);
  return Number.isNaN(at.getTime()) ? "Unknown time" : `${WHEN.format(at)} UTC`;
}

const STATUS: Record<OversightStatus, { label: string; className: string }> = {
  recent: { label: "Recent activity", className: "tag tag-done" },
  quiet: { label: "No recent lesson records", className: "tag tag-quiet" },
  no_records: { label: "No records", className: "tag tag-quiet" },
};

function StatusTag({ status }: { status: OversightStatus }) {
  const meta = STATUS[status];
  return <span className={meta.className}>{meta.label}</span>;
}

function Stat({ label, value, note }: { label: string; value: React.ReactNode; note?: string }) {
  return (
    <div className="card card-pad space-y-1">
      <p className="t-caption t-muted">{label}</p>
      <p className="text-2xl font-semibold tabular-nums">{value}</p>
      {note && <p className="t-caption t-muted">{note}</p>}
    </div>
  );
}

function RowStat({ label, value, note }: { label: string; value: React.ReactNode; note?: string }) {
  return (
    <div>
      <dt className="t-caption t-muted">{label}</dt>
      <dd className="font-medium tabular-nums">{value}</dd>
      {note && <p className="t-caption t-muted">{note}</p>}
    </div>
  );
}

function notAvailable(): React.ReactNode {
  return <span className="t-caption t-muted">not available</span>;
}

function TutorRow({ row, windowDays }: { row: TutorOversightRow; windowDays: number }) {
  return (
    <li className="p-4 sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 className="font-semibold">{row.tutorName}</h3>
          <p className="t-caption t-muted">Last activity: {when(row.lastActivityAt)}</p>
        </div>
        <StatusTag status={row.status} />
      </div>

      <dl className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        <RowStat label="Active learners" value={row.activeLearners} />
        <RowStat label="Archived learners" value={row.archivedLearners} />
        <RowStat
          label="Groups"
          value={row.groups}
          note={row.archivedGroups ? `${row.archivedGroups} archived` : undefined}
        />
        <RowStat
          label={`Upcoming lessons (${windowDays} days)`}
          value={row.upcomingLessons.value ?? "not available"}
          note={
            row.upcomingLessons.undatedPlanned
              ? `${row.upcomingLessons.undatedPlanned} planned ${
                  row.upcomingLessons.undatedPlanned === 1 ? "card has" : "cards have"
                } no date`
              : undefined
          }
        />
        <RowStat label="Assignments handed in" value={row.assignments.handedIn} />
        <RowStat label="Assignments due / overdue" value={notAvailable()} />
        <RowStat label="Active plans" value={row.plans.active} />
        <RowStat
          label="Objectives met"
          value={`${row.plans.objectivesMet} of ${row.plans.objectivesTotal}`}
          note={row.plans.objectivesTotal === 0 ? "no structured objectives on active plans" : undefined}
        />
        <RowStat
          label="Lesson records"
          value={`${row.lessonRecords.individual} individual · ${row.lessonRecords.group} group`}
          note="not added together: a group lesson is also split per child"
        />
      </dl>
    </li>
  );
}

export function AgencyOversight({ overview }: { overview: AgencyOverview }) {
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState<OversightStatusFilter>("all");
  const [page, setPage] = useState(1);
  const [tab, setTab] = useState<"overview" | "tutors">("overview");

  const shown = useMemo(
    () => pageTutorRows(overview.tutors, { query, status, page, pageSize: OVERSIGHT_PAGE_SIZE }),
    [overview.tutors, query, status, page],
  );

  const from = shown.total === 0 ? 0 : (shown.page - 1) * shown.pageSize + 1;
  const to = Math.min(shown.total, shown.page * shown.pageSize);
  const totals = overview.totals;

  return (
    <div className="stack-lg">
      <div className="v2-tabs" role="tablist" aria-label="Agency">
        <button type="button" role="tab" aria-selected={tab === "overview"} onClick={() => setTab("overview")}>
          Overview
        </button>
        <button type="button" role="tab" aria-selected={tab === "tutors"} onClick={() => setTab("tutors")}>
          Tutors ({overview.tutors.length})
        </button>
      </div>

      {tab === "overview" && (
        <>
          <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4" aria-label="Agency totals">
            <Stat label="Tutors" value={totals.tutors} />
            <Stat label="Active learners" value={totals.activeLearners} />
            <Stat
              label="Groups"
              value={totals.groups}
              note={totals.archivedGroups ? `${totals.archivedGroups} archived` : undefined}
            />
            <Stat
              label={`Upcoming lessons (${overview.upcomingWindowDays} days)`}
              value={totals.upcomingLessons.value ?? "not available"}
              note={
                totals.upcomingLessons.undatedPlanned
                  ? `${totals.upcomingLessons.undatedPlanned} planned ${
                      totals.upcomingLessons.undatedPlanned === 1 ? "card has" : "cards have"
                    } no date and are not counted`
                  : undefined
              }
            />
          </section>

          <section className="card card-pad stack-sm" aria-labelledby="teaching-title">
            <h2 id="teaching-title" className="t-subtitle">
              Teaching records
            </h2>
            <dl className="v2-facts">
              <dt>Active plans</dt>
              <dd>{totals.plans.active}</dd>
              <dt>Objectives met</dt>
              <dd>
                {totals.plans.objectivesMet} of {totals.plans.objectivesTotal}{" "}
                <span className="t-caption t-muted">read from recorded plan checks, never from attendance</span>
              </dd>
              <dt>Assignments handed in</dt>
              <dd>{totals.assignments.handedIn}</dd>
              <dt>Lesson records</dt>
              <dd>
                {totals.lessonRecords.individual} individual · {totals.lessonRecords.group} group{" "}
                <span className="t-caption t-muted">not added together: a group lesson is also split per child</span>
              </dd>
              <dt>Archived learners</dt>
              <dd>{totals.archivedLearners}</dd>
            </dl>
          </section>

          <details className="v2-more">
            <summary>Not available from the records ({overview.unavailable.length})</summary>
            <ul className="stack-sm t-small mt-2">
              {overview.unavailable.map((metric) => (
                <li key={metric.key}>
                  <span className="font-medium">{metric.label}:</span> {metric.reason}
                </li>
              ))}
            </ul>
            <p className="t-caption t-muted mt-2">
              An assignment has no due date and no tutor-review marker in the stored records yet, so
              nothing is called due, overdue or reviewed. A finished lesson is not counted as mastery.
            </p>
          </details>

          <p className="t-caption t-muted">
            Counts read at {when(overview.generatedAt)}. Last recorded activity across the agency:{" "}
            {when(totals.lastActivityAt)}. Every number is counted from the records that already exist;
            nothing is inferred from attendance, and no child is named.
          </p>
        </>
      )}

      {tab === "tutors" && (
        <section className="stack" aria-label="Tutors">
          <div className="flex flex-wrap items-end gap-3">
            <label className="block min-w-[12rem] flex-1">
              <span className="label">Find a tutor</span>
              <input
                type="search"
                className="field w-full sm:max-w-xs"
                value={query}
                onChange={(event) => {
                  setQuery(event.target.value);
                  setPage(1);
                }}
                placeholder="Tutor name or id"
                aria-label="Find a tutor by name or id"
              />
            </label>
            <label className="block">
              <span className="label">Status</span>
              <select
                className="field"
                value={status}
                onChange={(event) => {
                  setStatus(event.target.value as OversightStatusFilter);
                  setPage(1);
                }}
                aria-label="Filter tutors by freshness status"
              >
                <option value="all">All tutors</option>
                <option value="recent">Recent activity</option>
                <option value="quiet">No recent lesson records</option>
                <option value="no_records">No records</option>
              </select>
            </label>
          </div>

          <p className="t-caption t-muted">
            Listed by tutor name, never ranked. A freshness status says when a record was last
            touched, not how well anyone is doing.
          </p>

          {shown.total === 0 ? (
            <p className="card border-dashed p-8 text-center t-small t-muted">
              No tutor matches. Clear the search or choose All tutors.
            </p>
          ) : (
            <ul className="card rows">
              {shown.rows.map((row) => (
                <TutorRow key={row.tutorId} row={row} windowDays={overview.upcomingWindowDays} />
              ))}
            </ul>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="t-small t-muted" role="status" aria-live="polite">
              {shown.total === 0
                ? "No tutors shown."
                : `Showing ${from}–${to} of ${shown.total} ${
                    shown.total === 1 ? "tutor" : "tutors"
                  } · page ${shown.page} of ${shown.pages}`}
            </p>
            <div className="flex items-center gap-2">
              <button
                type="button"
                className="btn btn-quiet btn-sm"
                disabled={shown.page <= 1}
                onClick={() => setPage(shown.page - 1)}
              >
                Previous
              </button>
              <button
                type="button"
                className="btn btn-quiet btn-sm"
                disabled={shown.page >= shown.pages}
                onClick={() => setPage(shown.page + 1)}
              >
                Next
              </button>
            </div>
          </div>
        </section>
      )}
    </div>
  );
}
