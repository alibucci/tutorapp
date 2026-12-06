import { LIMIT, readJson } from "@/lib/http";
import { NextResponse } from "next/server";
import { studentFor } from "@/lib/access";
import { getReport, saveReport } from "@/lib/store";
import { applyReportPatch } from "@/lib/reportApproval";
import type { ParentReportBody } from "@/lib/types";

type Params = { params: Promise<{ id: string }> };

/** Edit the draft and/or approve it. Approval is what makes it visible, and an edit withdraws it. */
export async function PATCH(request: Request, { params }: Params) {
  const { id } = await params;
  const report = await getReport(id);
  if (!report || !(await studentFor(report.studentId))) {
    return NextResponse.json({ error: "No such report." }, { status: 404 });
  }

  const parsed = await readJson<{
    body?: ParentReportBody;
    approved?: boolean;
  }>(request, LIMIT.medium);
  if (parsed instanceof Response) return parsed;
  const patch = parsed && typeof parsed === "object" ? parsed : {};

  const result = applyReportPatch(report, patch, new Date().toISOString());
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: 400 });

  return NextResponse.json(await saveReport(result.report));
}
