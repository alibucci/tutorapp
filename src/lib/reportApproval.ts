import { createHash } from "crypto";
import type {
  Lesson,
  ParentReport,
  ParentReportBody,
  ParentReportEvidence,
  ParentReportRevision,
  Student,
} from "./types";

/**
 * The weekly note's approval is bound to the text the tutor approved (D35,
 * F16-T03): a parent only ever sees words a tutor approved. So changing the
 * words takes the approval away again, and a tutor who wants the edited
 * version seen must approve it in the same step or afterwards. Pure, so the
 * rule is testable without a store.
 *
 * An approval is also bound to the evidence the note was written from. A new
 * lesson in the week, a practice result that arrived, or a summary the tutor
 * corrected after the note was written makes it stale: the parent does not
 * see it again until the tutor revalidates it against the facts as they now
 * are. Nothing is rewritten behind the tutor's back - they decide whether the
 * approved words still hold, or ask for a fresh draft from current evidence.
 */
export type ReportPatch = {
  body?: ParentReportBody;
  approved?: boolean;
  /** The tutor turns the draft down; the reason is kept with it. */
  rejected?: { reason?: string };
  /** The tutor has re-checked the note against the evidence as it now is. */
  revalidated?: boolean;
  /** Write the note again from current evidence. Unapproved drafts only. */
  regenerate?: boolean;
};

/** What the caller knows that the stored note does not. */
export type ReportChange = {
  /** Who is making the change, for the revision history. */
  by?: string;
  /** The evidence as it now is. Needed to revalidate or approve against it. */
  evidence?: ParentReportEvidence;
  /** The freshly written text, when the patch asks to regenerate. */
  fresh?: { body: ParentReportBody; model?: string };
};

const LISTS = ["strengths", "wins", "working", "atHome"] as const;
const FIELDS = ["trajectory", ...LISTS] as const;

/** The body is exactly the five fields the page reads: a string and four lists of strings. */
export function validBody(b: unknown): b is ParentReportBody {
  if (!b || typeof b !== "object") return false;
  const o = b as Record<string, unknown>;
  return (
    typeof o.trajectory === "string" &&
    LISTS.every((k) => Array.isArray(o[k]) && (o[k] as unknown[]).every((x) => typeof x === "string"))
  );
}

/** Only the five known fields are kept. */
const cleanBody = (b: ParentReportBody): ParentReportBody => ({
  trajectory: b.trajectory,
  strengths: b.strengths,
  wins: b.wins,
  working: b.working,
  atHome: b.atHome,
});

/** Compared field by field, so the order the keys arrive in does not matter. */
const same = (a: ParentReportBody, b: ParentReportBody) =>
  a.trajectory === b.trajectory && LISTS.every((k) => JSON.stringify(a[k]) === JSON.stringify(b[k]));

const changedFields = (a: ParentReportBody, b: ParentReportBody): (keyof ParentReportBody)[] =>
  FIELDS.filter((k) => (k === "trajectory" ? a.trajectory !== b.trajectory : JSON.stringify(a[k]) !== JSON.stringify(b[k])));

/** An approval needs a note worth sending: something said about the week. */
export function approvable(body: ParentReportBody): boolean {
  return body.trajectory.trim().length > 0;
}

/**
 * The digest of the evidence a note for this week was written from: the
 * lessons themselves, their summaries (a correction changes the summary, not
 * the lesson date), their practice results, and the learner's own evidence
 * up to the end of the week. Sorted, so the same evidence always gives the
 * same digest.
 */
export function reportEvidence(
  lessons: Lesson[],
  student: Pick<Student, "skills">,
  weekEnd: string,
  now: string = new Date().toISOString(),
): ParentReportEvidence {
  const inWeek = (at: string) => at.slice(0, 10) <= weekEnd;
  const rows = lessons
    .map((l) =>
      [
        l.id,
        l.createdAt,
        l.title,
        JSON.stringify(l.summary ?? null),
        l.homework?.sentAt ?? "",
        JSON.stringify(
          (l.homework?.results ?? []).map((r) => [
            r.kind,
            r.index ?? 0,
            r.topic,
            r.right,
            r.total,
            r.finishedAt,
            r.attempts ?? 1,
            r.firstRight ?? null,
            r.firstTotal ?? null,
          ]),
        ),
      ].join("\u0000"),
    )
    .sort();
  const skills = (student.skills ?? [])
    .map((s) => [s.id ?? s.topic, s.topic, JSON.stringify((s.evidence ?? []).filter((e) => inWeek(e.at)))].join("\u0000"))
    .sort();
  const digest = createHash("sha256").update(JSON.stringify({ lessons: rows, skills })).digest("hex");
  const upTo = [
    ...lessons.flatMap((l) => [
      l.createdAt,
      l.summary?.generatedAt,
      l.homework?.sentAt,
      ...(l.homework?.results ?? []).map((r) => r.finishedAt),
    ]),
    ...(student.skills ?? []).flatMap((s) => (s.evidence ?? []).filter((e) => inWeek(e.at)).map((e) => e.at)),
  ]
    .filter((at): at is string => Boolean(at))
    .sort()
    .at(-1);
  return { digest, ...(upTo && { upTo }), at: now };
}

/** True when the note carries a fingerprint and the evidence no longer matches it. */
export function reportIsStale(report: ParentReport, current: ParentReportEvidence): boolean {
  if (!report.evidence) return false;
  return report.evidence.digest !== current.digest;
}

/** The one rule the parent's page and the tutor's screens agree on. */
export function reportVisibleToParent(report: ParentReport, current: ParentReportEvidence): boolean {
  return Boolean(report.approvedAt) && !reportIsStale(report, current);
}

/**
 * How a family reached the note: their private link, or their signed-in
 * family page. Both are the same family; the link is the exact one that
 * belongs to this child.
 */
export type ReportViewer = { via: "link"; key: string } | { via: "family"; studentId: string };

/**
 * Why a note is (not) shown. The parent's page only ever renders "visible";
 * the reason is for the tests and for anyone reading a screen that had to
 * explain itself.
 */
export type ReportAccess = "visible" | "wrong-family" | "archived" | "revoked" | "unapproved" | "stale";

/**
 * Who may see a weekly note (F16-T04, D42).
 *
 * Publication is visibility, not sending: an approved, non-stale note is
 * shown on the family's own page behind the link that already belongs to
 * that child. Nothing is sent anywhere - no email, WhatsApp, push or text -
 * so there is no send state, no recipient address, no retry and no outbound
 * call to add here later. Do not grow one: if the summary is ever delivered
 * somewhere, that is a new product decision, not a missing branch.
 *
 * The link is the authorisation: it must be this child's own parentKey,
 * exactly, on a record that is not archived. A sibling's link, another
 * family's link and a made-up link all reach no note. The current tutor must
 * also be the one who published it: when the child moves to another tutor,
 * the old tutor's publication stops showing until the new tutor publishes it
 * again (see revokeStudentReports in the store). Approval and evidence stay
 * where they were - reportVisibleToParent is reused, never re-implemented.
 */
export function reportAccess(
  report: ParentReport,
  student: Pick<Student, "id" | "parentKey" | "tutorId" | "archivedAt">,
  current: ParentReportEvidence,
  viewer: ReportViewer,
): ReportAccess {
  if (report.studentId !== student.id) return "wrong-family";
  if (viewer.via === "link") {
    if (!viewer.key || viewer.key !== student.parentKey) return "wrong-family";
  } else if (viewer.studentId !== student.id) {
    return "wrong-family";
  }
  if (student.archivedAt) return "archived";
  if (report.revokedAt || (report.publishedBy && report.publishedBy !== student.tutorId)) return "revoked";
  if (!report.approvedAt) return "unapproved";
  if (reportIsStale(report, current)) return "stale";
  return "visible";
}

/** The page's rule: only this one result is rendered. */
export function reportVisibleToFamily(
  report: ParentReport,
  student: Pick<Student, "id" | "parentKey" | "tutorId" | "archivedAt">,
  current: ParentReportEvidence,
  viewer: ReportViewer,
): boolean {
  return reportAccess(report, student, current, viewer) === "visible";
}

/**
 * A one-way fingerprint of the family link for the audit: enough to say which
 * link could open the note, never the link itself (a key, not a name).
 */
export function linkFingerprint(key: string): string {
  return createHash("sha256").update(key).digest("hex").slice(0, 16);
}

const revision = (kind: ParentReportRevision["kind"], by: string, at: string, body: ParentReportBody): ParentReportRevision => ({
  at,
  by,
  kind,
  body,
});

export function applyReportPatch(
  report: ParentReport,
  patch: ReportPatch,
  now: string,
  change: ReportChange = {},
): { ok: true; report: ParentReport } | { ok: false; error: string } {
  const by = change.by || "tutor";

  if (patch.body !== undefined && !validBody(patch.body)) return { ok: false, error: "The note is not in the expected shape." };
  if (patch.approved !== undefined && typeof patch.approved !== "boolean") return { ok: false, error: "approved must be true or false." };
  if (patch.revalidated !== undefined && typeof patch.revalidated !== "boolean")
    return { ok: false, error: "revalidated must be true or false." };
  if (patch.regenerate !== undefined && typeof patch.regenerate !== "boolean")
    return { ok: false, error: "regenerate must be true or false." };
  if (patch.rejected !== undefined && (!patch.rejected || typeof patch.rejected !== "object"))
    return { ok: false, error: "A rejection needs a reason." };

  // Writing the note again. Never over an approved version: the tutor withdraws
  // the approval first, so the parent never silently loses what was approved.
  if (patch.regenerate === true) {
    if (report.approvedAt) {
      return { ok: false, error: "This note is approved. Withdraw the approval before regenerating it." };
    }
    if (!change.fresh || !validBody(change.fresh.body)) return { ok: false, error: "There is no new draft to put in its place." };
    if (!change.evidence) return { ok: false, error: "The evidence it would be written from was not read." };
    const body = cleanBody(change.fresh.body);
    const next: ParentReport = {
      ...report,
      body,
      // The first generated text stays on the record; each later draft is in revisions.
      original: report.original ?? report.body,
      evidence: change.evidence,
      generatedAt: now,
      editedByTutor: false,
      revisions: [...(report.revisions ?? []), revision("regenerated", by, now, body)],
      ...(change.fresh.model && { model: change.fresh.model }),
    };
    delete next.rejectedAt;
    delete next.rejectionReason;
    delete next.revalidatedAt;
    delete next.revalidatedBy;
    return { ok: true, report: next };
  }

  // Turning the draft down. The text and its history stay; only the reason is added.
  if (patch.rejected !== undefined) {
    if (report.approvedAt) {
      return { ok: false, error: "This note is approved. Withdraw the approval before rejecting it." };
    }
    const reason = typeof patch.rejected.reason === "string" ? patch.rejected.reason.trim() : "";
    if (!reason) return { ok: false, error: "Say why you are rejecting this draft." };
    return {
      ok: true,
      report: {
        ...report,
        rejectedAt: now,
        rejectionReason: reason.slice(0, 500),
        revisions: [...(report.revisions ?? []), { ...revision("rejected", by, now, report.body), reason }],
      },
    };
  }

  const next: ParentReport = { ...report };
  const changed = patch.body !== undefined && !same(cleanBody(patch.body), report.body);
  if (changed) {
    // The text that was there before the first edit is the generated text.
    next.original = report.original ?? report.body;
    next.body = cleanBody(patch.body!);
    next.editedByTutor = true;
    // The approved version is no longer the one on the page.
    delete next.approvedAt;
    // A changed text is a new draft: the old revalidation and rejection do not carry over.
    delete next.revalidatedAt;
    delete next.revalidatedBy;
    delete next.rejectedAt;
    delete next.rejectionReason;
    next.revisions = [
      ...(report.revisions ?? []),
      { at: now, by, kind: "edited", changed: changedFields(report.body, next.body), body: next.body },
    ];
  }

  if (patch.approved === true) {
    if (!approvable(next.body)) return { ok: false, error: "Say something about the week before approving." };
    // Approving a note written from evidence that has since moved waits for the tutor to look again.
    if (change.evidence && reportIsStale(next, change.evidence)) {
      return { ok: false, error: "The evidence changed since this note was written. Revalidate it, or write it again first." };
    }
    // Approving again is safe: it keeps the first approval time.
    next.approvedAt = next.approvedAt ?? now;
    // Publication is visibility on the family's page (F16-T04): the first
    // approval is when the family could first see it, and the tutor approving
    // now is the one it is published for. Nothing is sent (D42). A note that
    // was revoked because the child changed tutor becomes visible again when
    // the tutor who now teaches them approves it.
    next.publishedAt = next.publishedAt ?? now;
    next.publishedBy = by;
    delete next.revokedAt;
    delete next.revokedReason;
    // An approval overrides an earlier rejection.
    delete next.rejectedAt;
    delete next.rejectionReason;
  }

  if (patch.revalidated === true) {
    if (!change.evidence) return { ok: false, error: "The current evidence was not read." };
    next.revalidatedAt = now;
    next.revalidatedBy = by;
    // The tutor has confirmed the text against the facts as they now are.
    next.evidence = change.evidence;
  }

  if (patch.approved === false) delete next.approvedAt;
  return { ok: true, report: next };
}
