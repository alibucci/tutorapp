import { randomUUID } from "crypto";
import type { LessonMaterials } from "./types";

/**
 * A lesson's materials for a copy of the lesson (F06-T04, PE-06): a duplicate
 * in the same plan or a lesson copied in from another plan.
 *
 * - Every slide and sheet gets a new id, and every quiz a new id at version 1:
 *   answers given on the original stay the original's and are never read as
 *   answers to the copy.
 * - Slides held aside are not copied: they were the original's (taken out of
 *   it or proposed for it), and bringing one back would bring back its quiz.
 * - The tutor's last rebuild wish was said for the original's children; it
 *   does not go to another plan.
 *
 * Pictures are shared files: the copy points at the same ones.
 */
export function copiedMaterials(m: LessonMaterials, opts: { otherPlan: boolean }): LessonMaterials {
  const out: LessonMaterials = {
    ...m,
    slides: m.slides.map((s) => ({
      ...s,
      id: randomUUID(),
      ...(s.check && { check: { ...s.check, id: randomUUID(), version: 1 } }),
    })),
    sheets: m.sheets.map((s) => ({ ...s, id: randomUUID() })),
  };
  delete out.held;
  if (opts.otherPlan) delete out.wish;
  return out;
}
