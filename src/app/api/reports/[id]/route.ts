import { LIMIT, readJson } from "@/lib/http";
import { NextResponse } from "next/server";
import { failureStatus } from "@/lib/billingGuard";
import { studentFor } from "@/lib/access";
import { getReport, listLessons, logReportAccess, saveReport } from "@/lib/store";
import { draftParentReport, lessonsInWeek } from "@/lib/parentReport";
import { applyReportPatch, linkFingerprint, reportEvidence, type ReportPatch } from "@/lib/reportApproval";
import { withUsage } from "@/lib/usage";

type Params = { params: Promise<{ id: string }> };

/**
 * Edit the draft, approve it, revalidate it, reject it or write it again.
 * Approval is what makes it visible, an edit withdraws it, and evidence that
 * changed since it was written keeps it hidden until the tutor revalidates.
 *
 * Approving is publication (F16-T04): the note becomes visible on the family's
 * own page behind their link. There is no send - no address, no channel, no
 * retry, no outbound call (D42). Do not add one here thinking it is missing.
 */
export async function PATCH(request: Request, { params }: Params) {
  const { id } = await params;
  const report = await getReport(id);
  const found = report ? await studentFor(report.studentId) : null;
  if (!report || !found) {
    return NextResponse.json({ error: "No such report." }, { status: 404 });
  }

  const parsed = await readJson<ReportPatch>(request, LIMIT.medium);
  if (parsed instanceof Response) return parsed;
  const patch = parsed && typeof parsed === "object" ? parsed : {};

  const lessons = lessonsInWeek(await listLessons(report.studentId), report.weekStart, report.weekEnd);
  const evidence = reportEvidence(lessons, found.student, report.weekEnd);

  // Writing it again reads the same week from the store and asks the model for
  // fresh words. An approved note is refused before anything is generated.
  let fresh: { body: Awaited<ReturnType<typeof draftParentReport>>["body"]; model: string } | undefined;
  if (patch.regenerate === true) {
    if (report.approvedAt) {
      return NextResponse.json(
        { error: "This note is approved. Withdraw the approval before regenerating it." },
        { status: 409 },
      );
    }
    if (!lessons.length) {
      return NextResponse.json({ error: "No lessons in that week to write from." }, { status: 400 });
    }
    try {
      const draft = await withUsage(
        { purpose: "parent_report", studentId: found.student.id, tutorId: found.student.tutorId },
        () => draftParentReport(found.student, lessons, report.weekStart, report.weekEnd),
      );
      fresh = { body: draft.body, model: draft.model };
    } catch (e) {
      const message = e instanceof Error ? e.message : "Could not write the note again.";
      return NextResponse.json({ error: message }, { status: failureStatus(e) });
    }
  }

  const result = applyReportPatch(report, patch, new Date().toISOString(), {
    by: found.student.tutorId,
    evidence,
    ...(fresh && { fresh }),
  });
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: 400 });

  const saved = await saveReport(result.report);
  // One audit line when the note first becomes visible, or when a tutor who
  // now teaches the child publishes it again - never twice for the same
  // publication (logReportAccess skips a repeat). A refusal above wrote
  // nothing, so a refused approval leaves no publication line.
  if (saved.publishedAt && saved.publishedBy && (report.publishedAt !== saved.publishedAt || report.publishedBy !== saved.publishedBy)) {
    await logReportAccess({
      event: "report.published",
      reportId: saved.id,
      studentId: saved.studentId,
      tutorId: saved.publishedBy,
      keyId: linkFingerprint(found.student.parentKey),
    });
  }
  return NextResponse.json(saved);
}
