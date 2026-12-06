import type { ParentReport, ParentReportBody } from "./types";

/**
 * The weekly note's approval is bound to the text the tutor approved (D35,
 * F16-T03): a parent only ever sees words a tutor approved. So changing the
 * words takes the approval away again, and a tutor who wants the edited
 * version seen must approve it in the same step or afterwards. Pure, so the
 * rule is testable without a store.
 */
export type ReportPatch = { body?: ParentReportBody; approved?: boolean };

const same = (a: ParentReportBody, b: ParentReportBody) => JSON.stringify(a) === JSON.stringify(b);

/** An approval needs a note worth sending: something said about the week. */
export function approvable(body: ParentReportBody): boolean {
  return body.trajectory.trim().length > 0;
}

export function applyReportPatch(
  report: ParentReport,
  patch: ReportPatch,
  now: string,
): { ok: true; report: ParentReport } | { ok: false; error: string } {
  const next: ParentReport = { ...report };
  const changed = Boolean(patch.body) && !same(patch.body!, report.body);
  if (patch.body && changed) {
    next.body = patch.body;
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
