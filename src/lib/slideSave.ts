import { randomUUID } from "crypto";
import { z } from "zod";
import { cleanSlide } from "./lessonPlan";
import { SLIDE_LAYOUTS, SLIDE_PARTS, type Slide } from "./types";

/**
 * The slide list as the tutor's editor saves it (the card PATCH), and how it
 * becomes the lesson's slides. Kept apart from the route so a test can show
 * that saving a lesson unchanged leaves every slide exactly as it was.
 */
export const SlideIn = z.object({
  id: z.string().max(80).optional(),
  part: z.enum(SLIDE_PARTS),
  title: z.string().max(200).default(""),
  text: z.string().max(400).optional(),
  say: z.string().max(200).optional(),
  emoji: z.string().max(32).optional(),
  notes: z.string().max(1000).optional(),
  harder: z
    .object({ title: z.string().max(200).optional(), text: z.string().max(400).optional(), say: z.string().max(200).optional() })
    .nullable()
    .optional(),
  image: z.string().max(120).optional(),
  removeImage: z.boolean().optional(),
  // The components (F04): the editor sends them back as the tutor left them;
  // cleanSlide holds them to their limits. Loose here on purpose, so a tutor's
  // half-finished quiz is saved and the checks say what is missing.
  layout: z.enum(SLIDE_LAYOUTS).optional(),
  points: z.array(z.string().max(1000)).max(20).optional(),
  terms: z
    .array(z.object({ word: z.string().max(200), meaning: z.string().max(400).optional(), emoji: z.string().max(32).optional(), say: z.string().max(200).optional() }))
    .max(20)
    .optional(),
  passage: z.string().max(3000).optional(),
  lines: z.array(z.object({ who: z.string().max(200), line: z.string().max(1000) })).max(20).optional(),
  table: z.object({ head: z.array(z.string().max(200)).max(6), rows: z.array(z.array(z.string().max(200)).max(6)).max(12) }).nullable().optional(),
  answers: z.array(z.string().max(1000)).max(20).optional(),
  /** Only the exercise: the check's id, version and mode stay the server's. */
  check: z.object({ exercise: z.unknown() }).nullable().optional(),
  // The composition the tutor chose and the drawn icon (F04 v1.1 stage 0).
  // cleanSlide keeps a variant only of the slide's own layout, and an icon
  // only from the bundled set.
  variant: z.string().max(40).optional(),
  icon: z.string().max(60).optional(),
});
export type SlideIn = z.infer<typeof SlideIn>;

/** Same words on screen and in the notes: not a change worth keeping on a rebuild. */
export function sameSlide(a: Slide, b: Omit<Slide, "id">): boolean {
  const keys = ["part", "layout", "title", "text", "say", "emoji", "notes", "image", "art", "passage", "variant", "icon"] as const;
  const parts = ["harder", "points", "terms", "lines", "table", "answers"] as const;
  return (
    keys.every((k) => (a[k] ?? "") === (b[k] ?? "")) &&
    parts.every((k) => JSON.stringify(a[k] ?? null) === JSON.stringify(b[k] ?? null)) &&
    // The check's id and version are the server's: same task, same check.
    JSON.stringify(a.check ?? null) === JSON.stringify(b.check ?? null)
  );
}

/**
 * The lesson's slides after the tutor's save. A slide the tutor did not
 * change is kept exactly as stored; a changed one keeps its id and gets
 * editedAt. What only the server sets is carried over from the stored slide,
 * never taken from the editor: the picture prompt, the plan activity, a
 * Bible story's ready-made picture, and a drawn picture unless it is one this
 * lesson already has.
 */
export function savedSlides(stored: Slide[], input: SlideIn[], ctx: { topic: string; now: string }): Slide[] {
  const before = new Map(stored.map((s) => [s.id, s]));
  // A picture can only be one this lesson already has: never a path or a
  // file of somebody else's.
  const ownImages = new Set(stored.map((s) => s.image).filter(Boolean));
  const slides: Slide[] = [];
  for (const s of input) {
    const old = s.id ? before.get(s.id) : undefined;
    // A check edited by hand keeps its id; a changed task is one version
    // up, so answers say which version they were given to (F06 PE-08).
    const { check, ...rest } = s;
    const clean = cleanSlide({ ...rest, title: s.title || "", ...(check && { exercise: check.exercise }) }, { topic: ctx.topic, old: old?.check });
    if (!clean) continue;
    const image = s.removeImage ? undefined : s.image && ownImages.has(s.image) ? s.image : old?.image;
    // A slide edited by hand stays tied to the activity it was written for.
    const next = {
      ...clean,
      picture: old?.picture,
      ...(old?.art && { art: old.art }),
      ...(old?.activityId && { activityId: old.activityId }),
      ...(image && { image }),
    };
    if (old && sameSlide(old, next)) slides.push(old);
    else slides.push({ id: old?.id ?? randomUUID(), ...next, editedAt: ctx.now });
  }
  return slides;
}
