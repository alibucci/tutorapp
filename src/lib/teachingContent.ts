import { hash } from "./deckCompose";
import type { LanguageReview, LessonMaterials, PlanCard, Slide } from "./types";

/**
 * Cosmetic or substantive (F06-T05): what of a lesson its learners read,
 * hear and answer, apart from how it looks and where it sits.
 *
 * A change to a slide's look - its composition, drawn icon, emoji or
 * picture - or to the order of the slides, or to the tutor's own notes,
 * leaves what the learners are taught as it was. What was worked out from
 * that content (the language and level check) still holds and is not asked
 * for again. A change to the words, the tasks or the answers does change it:
 * such a result is shown as made for an earlier version of the lesson.
 *
 * Pure and small, so the editor and the server read it the same way.
 */

/** What a slide shows only by its look, never what it teaches (F06 PE-04). */
const LOOKS = new Set(["variant", "icon", "emoji", "image", "art", "picture"]);
/** Not content at all: who changed it, where it came from, the tutor's own notes. */
const NOT_CONTENT = new Set(["id", "editedAt", "activityId", "notes"]);

/** One slide's teaching, with the quiz's task and mode but not its id or version. */
function teaching(s: Slide): unknown {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(s)) {
    if (LOOKS.has(k) || NOT_CONTENT.has(k) || v === undefined) continue;
    out[k] = k === "check" && s.check ? { mode: s.check.mode, exercise: s.check.exercise } : v;
  }
  return out;
}

/** JSON with the keys in order, so the same content always reads the same. */
function canonical(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canonical).join(",")}]`;
  if (v && typeof v === "object") {
    const o = v as Record<string, unknown>;
    return `{${Object.keys(o)
      .filter((k) => o[k] !== undefined)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${canonical(o[k])}`)
      .join(",")}}`;
  }
  return JSON.stringify(v);
}

/**
 * A fingerprint of what the learners are taught: every slide's teaching and
 * every sheet, in any order. The same after a cosmetic change, different
 * after a substantive one.
 */
export function teachingVersion(m: Pick<LessonMaterials, "slides" | "sheets">): string {
  const parts = [...m.slides.map((s) => canonical(teaching(s))), ...m.sheets.map((s) => canonical({ ...s, id: undefined }))].sort();
  return hash(parts.join("\n")).toString(36);
}

/**
 * Whether the language and level check was made for the lesson as it is
 * now. A check made before it recorded what it read goes by the build and
 * the outline, as before; one that did goes by the content as well, so a
 * tutor's change to the words shows it as out of date, and a new picture
 * does not.
 */
export function languageReviewCurrent(r: LanguageReview, card: Pick<PlanCard, "materials" | "blueprint">): boolean {
  if (r.blueprintVersion !== card.blueprint?.version) return false;
  if (!card.materials) return false;
  if (r.read) return r.read === teachingVersion(card.materials);
  return r.builtAt === card.materials.builtAt;
}
