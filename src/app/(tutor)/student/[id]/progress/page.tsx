import { notFound, redirect } from "next/navigation";
import { studentFor } from "@/lib/access";
import { tabHref } from "@/lib/studentPage";

/**
 * Progress is a tab of the student page now (UI/UX V2): an old link lands
 * there. Still checked here first, so this address answers exactly as the
 * student page does for a child that is not the tutor's.
 */
export default async function ProgressPage({ params }: { params: Promise<{ id: string }> }) {
  const found = await studentFor((await params).id);
  if (!found) notFound();
  redirect(tabHref(found.student.id, "progress"));
}
