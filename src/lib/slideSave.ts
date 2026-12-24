import { randomUUID } from "crypto";
import { z } from "zod";
import { cleanSlide } from "./lessonPlan";
import { SLIDE_LAYOUTS, SLIDE_PARTS, type Exercise, type HeldSlide, type LiveCheck, type Slide } from "./types";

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
  // A Pixabay photo's credit travels with its image, wherever that image goes.
  const creditByImage = new Map(stored.filter((s) => s.image && s.imageCredit).map((s) => [s.image as string, s.imageCredit]));
  const slides: Slide[] = [];
  for (const s of input) {
    const old = s.id ? before.get(s.id) : undefined;
    // A check edited by hand keeps its id; a changed task is one version
    // up, so answers say which version they were given to (F06 PE-08).
    const { check, ...rest } = s;
    const clean = cleanSlide({ ...rest, title: s.title || "", ...(check && { exercise: check.exercise }) }, { topic: ctx.topic, old: old?.check });
    if (!clean) continue;
    const image = s.removeImage ? undefined : s.image && ownImages.has(s.image) ? s.image : old?.image;
    const imageCredit = image && (image === old?.image ? old?.imageCredit : creditByImage.get(image));
    // A slide edited by hand stays tied to the activity it was written for.
    const next = {
      ...clean,
      picture: old?.picture,
      ...(old?.art && { art: old.art }),
      ...(old?.activityId && { activityId: old.activityId }),
      ...(image && { image }),
      ...(imageCredit && { imageCredit }),
    };
    if (old && sameSlide(old, next)) slides.push(old);
    else slides.push({ id: old?.id ?? randomUUID(), ...next, editedAt: ctx.now });
  }
  return slides;
}

// ---------------------------------------------------------------------------
// Edit operations (F06-T02): what the slide workspace sends
// ---------------------------------------------------------------------------

/** At most this many slides in a lesson, however they got there. */
export const SLIDES_MAX = 40;

const Ref = z.string().min(1).max(80);
export const OpIn = z.discriminatedUnion("op", [
  z.object({ op: z.literal("set"), id: Ref, was: z.string().max(20), slide: SlideIn }),
  z.object({
    op: z.literal("add"),
    key: Ref,
    after: Ref.nullable(),
    id: Ref.optional(),
    from: Ref.optional(),
    /** A quiz put back by Undo: its own id and version, so answers already given still point at it. */
    restore: z
      .object({
        id: Ref,
        version: z.number().int().min(1).max(100_000),
        mode: z.enum(["practice", "check"]),
        objectiveIds: z.array(z.string().max(80)).max(16).optional(),
        exercise: z.unknown(),
      })
      .optional(),
    slide: SlideIn,
  }),
  /** `was`: the slide as the tutor last saw it; one that changed since is not deleted. */
  z.object({ op: z.literal("delete"), id: Ref, was: z.string().max(20).optional() }),
  z.object({ op: z.literal("order"), refs: z.array(Ref).max(SLIDES_MAX * 2) }),
]);
/** `ai`: the batch takes in an AI rewrite the tutor accepted, so the lesson before it is kept as a version (F06-T04). */
export const OpsIn = z.object({ ops: z.array(OpIn).min(1).max(120), ai: z.boolean().optional() });
export type OpIn = z.infer<typeof OpIn>;

/**
 * A change that only rearranges how a slide looks (F06 PE-04): its
 * composition, its drawn icon, its emoji, its picture. It does not make the
 * slide the tutor's, so a rebuild may still write it again.
 */
const LOOKS = ["variant", "icon", "emoji", "image"] as const;
export function sameTeaching(a: Slide, b: Omit<Slide, "id">): boolean {
  const strip = (s: Omit<Slide, "id">) => Object.fromEntries(Object.entries(s).filter(([k]) => !(LOOKS as readonly string[]).includes(k)));
  return sameSlide(strip(a) as Slide, strip(b) as Omit<Slide, "id">);
}

/** One slide as the tutor left it, cleaned, with what only the server sets carried from `old` (or the slide it was copied from). */
function merged(
  input: SlideIn,
  old: Slide | undefined,
  ctx: { topic: string; ownImages: Set<string | undefined>; creditByImage: Map<string, Slide["imageCredit"]> },
  source?: Slide,
  restore?: LiveCheck,
) {
  const { check, ...rest } = input;
  const clean = cleanSlide(
    { ...rest, title: input.title || "", ...(check && { exercise: check.exercise }) },
    { topic: ctx.topic, old: old?.check ?? restore },
  );
  if (!clean) return null;
  // A copied quiz is a new one (its own id, version 1) that checks what the original checked.
  if (clean.check && !old && !restore && source?.check) {
    clean.check = { ...clean.check, mode: source.check.mode, ...(source.check.objectiveIds && { objectiveIds: [...source.check.objectiveIds] }) };
  }
  const base = old ?? source;
  const image = input.removeImage ? undefined : input.image && ctx.ownImages.has(input.image) ? input.image : base?.image;
  // A Pixabay photo's credit travels with its image, wherever that image goes.
  const imageCredit = image && (image === base?.image ? base?.imageCredit : ctx.creditByImage.get(image));
  return {
    ...clean,
    picture: base?.picture,
    ...(base?.art && { art: base.art }),
    ...(base?.activityId && { activityId: base.activityId }),
    ...(image && { image }),
    ...(imageCredit && { imageCredit }),
  };
}

/** At most this many slides are held aside for a lesson (HeldSlide). */
export const HELD_MAX = 60;

/**
 * The slides held aside after a change: the ones just taken out first, then
 * the rest, none that is in the lesson again, at most HELD_MAX.
 */
export function heldAfter(held: readonly HeldSlide[] | undefined, add: readonly HeldSlide[], slides: readonly Slide[]): HeldSlide[] {
  const inLesson = new Set(slides.map((s) => s.id));
  const seen = new Set<string>();
  return [...add, ...(held ?? [])]
    .filter((h) => !inLesson.has(h.slide.id) && !seen.has(h.slide.id) && seen.add(h.slide.id))
    .slice(0, HELD_MAX);
}

/**
 * The workspace's operations on the stored slides, in order. A change to a
 * slide that is not as the tutor last saw it (`was`) is refused and the
 * stored slide kept: the app may have shortened it, or another tab saved it
 * (F06 safeguard D); so is deleting one. A slide that comes back with an id
 * the lesson held aside (`held`: taken out by the tutor, or proposed by the
 * AI) gets what only the server sets from there - its picture, plan activity
 * and quiz - and one put back unchanged by Undo is exactly as it was. Only a
 * change to what a slide teaches marks it the tutor's (editedAt); its look
 * and its place do not. `removed`: the slides this batch took out.
 */
export function applySlideOps(
  stored: Slide[],
  ops: OpIn[],
  ctx: { topic: string; now: string; hashOf: (s: Slide) => string; newId?: () => string; held?: readonly HeldSlide[] },
):
  | { slides: Slide[]; keys: Record<string, string>; refused: { id: string; reason: "changed" | "gone" }[]; removed: Slide[] }
  | { error: string } {
  const newId = ctx.newId ?? randomUUID;
  const ownImages = new Set(stored.map((s) => s.image).filter(Boolean));
  // A Pixabay photo's credit travels with its image, wherever that image goes.
  const creditByImage = new Map(stored.filter((s) => s.image && s.imageCredit).map((s) => [s.image as string, s.imageCredit]));
  const original = new Map(stored.map((s) => [s.id, s]));
  const held = new Map((ctx.held ?? []).map((h) => [h.slide.id, h]));
  let slides = [...stored];
  const removed: Slide[] = [];
  const keys: Record<string, string> = {};
  const refused: { id: string; reason: "changed" | "gone" }[] = [];
  const resolve = (ref: string) => keys[ref] ?? ref;
  const cleanCtx = { topic: ctx.topic, ownImages, creditByImage };

  for (const op of ops) {
    if (op.op === "set") {
      const at = slides.findIndex((s) => s.id === op.id);
      if (at < 0) {
        refused.push({ id: op.id, reason: "gone" });
        continue;
      }
      const old = slides[at];
      if (ctx.hashOf(old) !== op.was) {
        refused.push({ id: op.id, reason: "changed" });
        continue;
      }
      const next = merged(op.slide, old, cleanCtx);
      if (!next) continue;
      if (sameSlide(old, next)) continue;
      const editedAt = sameTeaching(old, next) ? old.editedAt : ctx.now;
      slides[at] = { id: old.id, ...next, ...(editedAt && { editedAt }) };
    } else if (op.op === "add") {
      const id = op.id && !slides.some((s) => s.id === op.id) ? op.id : newId();
      const back = id === op.id ? held.get(id) : undefined;
      const source = back?.slide ?? (op.from ? (slides.find((s) => s.id === op.from) ?? original.get(op.from)) : undefined);
      // Its old quiz id only when it came back with its old slide id and no other slide has that quiz.
      const quiz = back?.slide.check ?? (op.restore && { ...op.restore, exercise: op.restore.exercise as Exercise });
      const restore = quiz && id === op.id && !slides.some((s) => s.check?.id === quiz.id) ? (quiz as LiveCheck) : undefined;
      const next = merged(op.slide, undefined, cleanCtx, source, restore);
      if (!next) continue;
      keys[op.key] = id;
      const after = op.after === null ? -1 : slides.findIndex((s) => s.id === resolve(op.after!));
      const at = op.after === null ? 0 : after < 0 ? slides.length : after + 1;
      // Put back unchanged: exactly as it was. Otherwise made or accepted by the tutor: a rebuild keeps it.
      const slide = back?.why === "removed" && sameSlide(back.slide, next) ? back.slide : { id, ...next, editedAt: ctx.now };
      slides.splice(at, 0, slide);
    } else if (op.op === "delete") {
      const gone = slides.find((s) => s.id === op.id);
      if (!gone) continue;
      if (op.was && ctx.hashOf(gone) !== op.was) {
        refused.push({ id: op.id, reason: "changed" });
        continue;
      }
      removed.push(gone);
      slides = slides.filter((s) => s.id !== op.id);
    } else {
      const place = new Map(op.refs.map((r, n) => [resolve(r), n]));
      // Slides the editor did not list (added elsewhere meanwhile) keep their place after the listed ones.
      slides = slides
        .map((s, n) => ({ s, n }))
        .sort((a, b) => (place.get(a.s.id) ?? op.refs.length + a.n) - (place.get(b.s.id) ?? op.refs.length + b.n))
        .map((x) => x.s);
    }
  }
  if (slides.length > SLIDES_MAX) return { error: `A lesson can have at most ${SLIDES_MAX} slides.` };
  if (!slides.length) return { error: "A lesson needs at least one slide." };
  return { slides, keys, refused, removed: removed.filter((s) => !slides.some((x) => x.id === s.id)) };
}
