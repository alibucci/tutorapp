/**
 * A learner's materials (UI/UX V2, Student Materials): every lesson, homework,
 * Smart Review, lesson summary and weekly note made for them, as one list the
 * tutor can filter, search and sort. Nothing is copied or stored again: each
 * item points at the record it comes from and opens it where it is already
 * worked on (the lesson's review page, the homework as the learner sees it,
 * the weekly note in its panel). Only this learner's own records come in;
 * a group lesson reaches here as the child's own split lesson.
 *
 * Pure, so `scripts/materials.test.mjs` can hold it to its word.
 */
import { homeworkDone } from "./homework";
import { reviewState } from "./review";
import { lessonKind, nextStep } from "./studentPage";
import type { Lesson, MaterialMeta, ParentReport } from "./types";

import { MATERIAL_CATEGORIES, filterMaterials, type MaterialCategory, type MaterialItem, type MaterialSort, type MaterialTone } from "./materialList";

export { MATERIAL_CATEGORIES, filterMaterials };
export type { MaterialCategory, MaterialItem, MaterialSort, MaterialTone };

const DAY_MONTH = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });

/** "1 – 7 Dec", or "29 Nov – 5 Dec" across a month. */
export function weekRange(start: string, end: string): string {
  const a = new Date(`${start.slice(0, 10)}T00:00:00Z`);
  const b = new Date(`${end.slice(0, 10)}T00:00:00Z`);
  return a.getUTCMonth() === b.getUTCMonth()
    ? `${a.getUTCDate()} – ${DAY_MONTH.format(b)}`
    : `${DAY_MONTH.format(a)} – ${DAY_MONTH.format(b)}`;
}

/** Where a weekly note stands. Approval is visibility in the app, never a send (D42). */
export function noteState(r: Pick<ParentReport, "approvedAt" | "rejectedAt">): { text: string; tone: MaterialTone } {
  if (r.rejectedAt) return { text: "Turned down", tone: "quiet" };
  if (r.approvedAt) return { text: "Approved", tone: "done" };
  return { text: "Waiting for you", tone: "warn" };
}

const toneOf = (cls: string): MaterialTone =>
  cls.includes("warn") ? "warn" : cls.includes("live") ? "done" : cls.includes("info") ? "info" : "quiet";

/** Homework's own state: a draft waits for the tutor; once sent, how far the learner got. */
function homeworkState(lesson: Lesson): { text: string; tone: MaterialTone } {
  const h = lesson.homework!;
  if (!h.sentAt) return { text: "Draft - check and send", tone: "warn" };
  if (homeworkDone(h)) return { text: "Done", tone: "done" };
  if (h.results?.length || h.answers) return { text: "In progress", tone: "info" };
  return { text: "Sent", tone: "quiet" };
}

const words = (...parts: (string | undefined)[]) => parts.filter(Boolean).join(" ").toLowerCase();

/** The tutor's own name and archiving over a material (UI/UX V2): searchable by either name. */
function withMeta(item: MaterialItem, meta: MaterialMeta | undefined): MaterialItem {
  const title = meta?.title?.trim();
  return {
    ...item,
    ...(title && title !== item.title && { title, original: item.title, search: `${title.toLowerCase()} ${item.search}` }),
    ...(meta?.archivedAt && { archived: true }),
  };
}

/**
 * Everything made for the learner, newest first. `studentKey` builds the
 * learner's own view of a homework; it never leaves the tutor's page.
 */
export function materialsOf(input: { lessons: Lesson[]; reports: ParentReport[]; studentKey: string }): MaterialItem[] {
  const out: MaterialItem[] = [];
  for (const l of input.lessons) {
    const base = `/lesson/${l.id}`;
    const topics = [...(l.summary?.covered ?? []), ...(l.homework?.exercises ?? []).map((e) => e.topic)];
    // A Smart Review is its own kind of material: practice made between lessons.
    if (l.review) {
      const s = reviewState(l);
      out.push(withMeta({
        key: `review:${l.id}`,
        category: "review",
        title: l.title,
        date: l.createdAt,
        kind: "Smart Review",
        state: { text: s.state, tone: toneOf(s.tone) },
        href: `${base}/review?view=homework`,
        ...(l.homework?.sentAt && l.homework.exercises?.length && { preview: `/s/${input.studentKey}/quest/${l.id}` }),
        lessonId: l.id,
        search: words(l.title, "smart review", ...topics),
      }, l.materialMeta?.review));
      continue;
    }
    // Extra homework is homework, not a lesson; a lesson is a lesson.
    if (l.kind !== "practice") {
      const step = nextStep(l);
      out.push(withMeta({
        key: `lesson:${l.id}`,
        category: "lesson",
        title: l.title,
        date: l.createdAt,
        kind: lessonKind(l),
        state: { text: step.text, tone: toneOf(step.tone) },
        href: step.href,
        lessonId: l.id,
        ...(l.planCard && { reuse: { planId: l.planCard.planId, cardId: l.planCard.cardId } }),
        search: words(l.title, lessonKind(l), ...topics),
      }, l.materialMeta?.lesson));
    }
    const h = l.homework;
    if (h && (h.exercises?.length || h.imageFile)) {
      const games = h.exercises?.length ?? 0;
      out.push(withMeta({
        key: `homework:${l.id}`,
        category: "homework",
        title: l.title,
        date: h.sentAt ?? l.createdAt,
        kind: [l.kind === "practice" ? "extra homework" : "after the lesson", games ? `${games} ${games === 1 ? "game" : "games"}` : "", h.imageFile ? "a picture" : ""]
          .filter(Boolean)
          .join(" · "),
        state: homeworkState(l),
        href: `${base}/review?view=homework`,
        preview: `/s/${input.studentKey}/quest/${l.id}`,
        ...(h.imageFile && { thumb: `/api/lessons/${l.id}/homework/image?f=${encodeURIComponent(h.imageFile)}` }),
        lessonId: l.id,
        search: words(l.title, "homework", h.focus, ...topics),
      }, l.materialMeta?.homework));
    }
    if (l.summary && l.kind !== "practice") {
      const note = l.parentMessage;
      out.push(withMeta({
        key: `summary:${l.id}`,
        category: "summary",
        title: l.title,
        date: l.summary.generatedAt || l.createdAt,
        kind: note ? "summary and a note for the parents" : "lesson summary",
        state: note
          ? note.copiedAt
            ? { text: "Parent note copied", tone: "done" }
            : { text: "Parent note not copied yet", tone: "quiet" }
          : { text: "Summary", tone: "quiet" },
        href: `${base}/review`,
        lessonId: l.id,
        search: words(l.title, "summary", l.summary.whatMatters, ...l.summary.covered),
      }, l.materialMeta?.summary));
    }
  }
  for (const r of input.reports) {
    const week = weekRange(r.weekStart, r.weekEnd);
    out.push(withMeta({
      key: `report:${r.id}`,
      category: "report",
      title: `Weekly note, ${week}`,
      date: r.weekStart,
      kind: `${r.lessonIds.length} ${r.lessonIds.length === 1 ? "lesson" : "lessons"}`,
      state: noteState(r),
      // The note is read, edited and approved in its own panel beside the list.
      href: `#report-${r.id}`,
      search: words("weekly note parent report", week, r.body.trajectory),
    }, r.materialMeta));
  }
  return out.sort((a, b) => b.date.localeCompare(a.date) || a.key.localeCompare(b.key));
}
