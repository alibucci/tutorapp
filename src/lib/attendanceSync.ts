import { holdAfterCorrection } from "./attendance";
import { getLesson, updateLesson } from "./store";
import type { Lesson } from "./types";

/**
 * The tutor corrected a group lesson's attendance after it was split into
 * each child's own lesson (founder decision, 14 Dec 2026): bring each
 * child's absence hold in line, under that lesson's lock. A child newly
 * marked absent is held - and a run already building their homework then
 * stops short of sending, since the send is decided again under the lock. A
 * child no longer marked absent is let go. Sent homework and a hold the
 * tutor already lifted are never touched.
 *
 * Returns the lessons let go, for the caller to start their homework.
 */
export async function syncAttendanceHolds(group: Pick<Lesson, "kind" | "attendance" | "groupLessonIds">): Promise<string[]> {
  if (group.kind !== "group" || !group.groupLessonIds?.length) return [];
  const released: string[] = [];
  const now = new Date().toISOString();
  for (const id of group.groupLessonIds) {
    if (!(await getLesson(id))) continue;
    let letGo = false;
    await updateLesson(id, (current) => {
      const change = holdAfterCorrection(group, current, now);
      if (!change) return null;
      if ("hold" in change) return { attendanceHeld: change.hold };
      letGo = true;
      return { attendanceHeld: undefined };
    });
    if (letGo) released.push(id);
  }
  return released;
}
