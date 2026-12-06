import type { ParentReport, ParentReportBody } from "./types";

/**
 * The weekly note's approval is bound to the text the tutor approved (D35,
 * F16-T03): a parent only ever sees words a tutor approved. So changing the
 * words takes the approval away again, and a tutor who wants the edited
 * version seen must approve it in the same step or afterwards. Pure, so the
 * rule is testable without a store.
 */
export type ReportPatch = { body?: ParentReportBody; approved?: boolean };

const LISTS = ["strengths", "wins", "working", "atHome"] as const;

/** The body is exactly the five fields the page reads: a string and four lists of strings. */
export function validBody(b: unknown): b is ParentReportBody {
  if (!b || typeof b !== "object") return false;
  const o = b as Record<string, unknown>;
  return (
    typeof o.trajectory === "string" &&
    LISTS.every((k) => Array.isArray(o[k]) && (o[k] as unknown[]).every((x) => typeof x === "string"))
  );
}

/** Compared field by field, so the order the keys arrive in does not matter. */
const same = (a: ParentReportBody, b: ParentReportBody) =>
  a.trajectory === b.trajectory && LISTS.every((k) => JSON.stringify(a[k]) === JSON.stringify(b[k]));

/** An approval needs a note worth sending: something said about the week. */
export function approvable(body: ParentReportBody): boolean {
  return body.trajectory.trim().length > 0;
}

export function applyReportPatch(
  report: ParentReport,
  patch: ReportPatch,
  now: string,
): { ok: true; report: ParentReport } | { ok: false; error: string } {
  if (patch.body !== undefined && !validBody(patch.body)) return { ok: false, error: "The note is not in the expected shape." };
  if (patch.approved !== undefined && typeof patch.approved !== "boolean") return { ok: false, error: "approved must be true or false." };
  const next: ParentReport = { ...report };
  const changed = patch.body !== undefined && !same(patch.body, report.body);
  if (patch.body && changed) {
    // Only the five known fields are kept.
    next.body = { trajectory: patch.body.trajectory, strengths: patch.body.strengths, wins: patch.body.wins, working: patch.body.working, atHome: patch.body.atHome };
    next.editedByTutor = true;
    // The approved version is no longer the one on the page.
    delete next.approvedAt;
  }
  if (patch.approved === true) {
    if (!approvable(next.body)) return { ok: false, error: "Say something about the week before approving." };
    // Approving again is safe: it keeps the first approval time.
    next.approvedAt = next.approvedAt ?? now;
  }
  if (patch.approved === false) delete next.approvedAt;
  return { ok: true, report: next };
}
