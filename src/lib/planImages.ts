import { PictureError, canDrawPictures, drawPictures } from "./imageGen";
import { canUsePixabay, searchPhoto } from "./pixabaySearch";
import { deletePlanImage, getPlan, getTutor, listPlanRevisions, listPlans, savePlanImage, updateTutor } from "./store";
import { themeFor } from "./deckTheme";
import { studentsOf, updateCard } from "./plans";
import type { DeckTheme, LessonMaterials, LessonPlan, PlanCard } from "./types";
import { withUsage } from "./usage";

/**
 * Pictures for slides and colouring pages. Drawn once, when the lesson is
 * written, and kept as files. Drawing is paid for and sometimes refused, so:
 * - it runs only where the server has it switched on (HOMEWORK_PICTURE_AI);
 * - a lesson gets at most PLAN_IMAGES_PER_CARD pictures, a tutor at most
 *   PLAN_IMAGES_PER_MONTH a month;
 * - one picture at a time for the whole server (2 cores, 2 GB);
 * - a picture that fails is simply not there: the slide shows its emoji, the
 *   colouring page its word in outline. The lesson never waits for one;
 * - slides are drawn for children only (the young and primary looks,
 *   decision D46): teenagers and adults get photographs from another
 *   source, never a drawing made for a child.
 */

const PER_CARD = Number(process.env.PLAN_IMAGES_PER_CARD ?? 6);
const PER_MONTH = Number(process.env.PLAN_IMAGES_PER_MONTH ?? 150);

const SLIDE_STYLE = (picture: string) =>
  `A simple, friendly picture for children learning English: ${picture}. Flat bright colours, clean shapes, plain background. No text, no letters, no numbers.`;
const COLORING_STYLE = (picture: string) =>
  `A black and white colouring page for young children: ${picture}. Thick clean black outlines on a white background, no shading, no colour, no text.`;

/** One drawing at a time across the server. */
let queue: Promise<unknown> = Promise.resolve();
function oneAtATime<T>(run: () => Promise<T>): Promise<T> {
  const next = queue.then(run, run);
  queue = next.catch(() => {});
  return next;
}

const thisMonth = () => new Date().toISOString().slice(0, 7);

/** A picture that was not drawn goes back to the month. */
async function refund(tutorId: string): Promise<void> {
  await updateTutor(tutorId, (t) =>
    t.planImages?.month === thisMonth() && t.planImages.count > 0
      ? { planImages: { month: thisMonth(), count: t.planImages.count - 1 } }
      : null,
  );
}

/** Take one picture from the tutor's month. False when the month is used up. */
async function spend(tutorId: string): Promise<boolean> {
  let allowed = false;
  await updateTutor(tutorId, (t) => {
    const used = t.planImages?.month === thisMonth() ? t.planImages.count : 0;
    if (used >= PER_MONTH) return null;
    allowed = true;
    return { planImages: { month: thisMonth(), count: used + 1 } };
  });
  return allowed;
}

export function picturesOn(): boolean {
  return canDrawPictures();
}

/** Whether a lesson in this look gets drawn slide pictures: children's looks only. */
export function slidePicturesFor(theme: DeckTheme | undefined): boolean {
  return theme === "young" || theme === "primary";
}

/** Whether a lesson in this look gets Pixabay photos instead: teens and adults (D46), never a child's look. */
export function photoPicturesFor(theme: DeckTheme | undefined): boolean {
  return theme === "teen" || theme === "adult";
}

/** The look a card's pictures are drawn for: as its deck is drawn (deckFor.ts). */
async function themeOf(plan: Pick<LessonPlan, "studentId" | "groupId">, card: PlanCard): Promise<DeckTheme | undefined> {
  const { students } = await studentsOf(plan);
  return themeFor(card, students.map((s) => s.profile?.age).filter((a): a is number => typeof a === "number"));
}

/** Whether the tutor can ask for a slide picture on this card at all, drawn or Pixabay. */
export async function canDrawSlides(plan: Pick<LessonPlan, "studentId" | "groupId">, card: PlanCard): Promise<boolean> {
  const theme = await themeOf(plan, card);
  return (picturesOn() && slidePicturesFor(theme)) || (canUsePixabay() && photoPicturesFor(theme));
}

/**
 * What still wants a picture on this card, in the order it is drawn: the
 * colouring page, then the slides - drawn for children, a Pixabay photo for
 * teens and adults (D46). `provider` says which service fetches it.
 */
export function wanted(
  m: LessonMaterials,
  theme?: DeckTheme,
): { kind: "slide" | "sheet"; id: string; prompt: string; provider: "wan" | "pixabay" }[] {
  const out: { kind: "slide" | "sheet"; id: string; prompt: string; provider: "wan" | "pixabay" }[] = [];
  for (const sheet of m.sheets) {
    if (sheet.kind === "coloring" && sheet.picture && !sheet.image) {
      out.push({ kind: "sheet", id: sheet.id, prompt: COLORING_STYLE(sheet.picture), provider: "wan" });
    }
  }
  if (slidePicturesFor(theme)) {
    for (const slide of m.slides) {
      if (slide.picture && !slide.image) out.push({ kind: "slide", id: slide.id, prompt: SLIDE_STYLE(slide.picture), provider: "wan" });
    }
  } else if (photoPicturesFor(theme)) {
    // The slide's own short, generic scene (no student name or note) is the search query as-is.
    for (const slide of m.slides) {
      if (slide.picture && !slide.image) out.push({ kind: "slide", id: slide.id, prompt: slide.picture, provider: "pixabay" });
    }
  }
  const already = m.slides.filter((s) => s.image).length + m.sheets.filter((s) => s.image).length;
  return out.slice(0, Math.max(0, PER_CARD - already));
}

/**
 * Draw what the card's materials still lack, one by one, saving each as it
 * comes. `only` limits it to one slide (a picture asked for again).
 */
export async function drawForCard(planId: string, cardId: string, only?: string): Promise<void> {
  if (!canDrawPictures() && !canUsePixabay()) return;
  const plan = await getPlan(planId);
  const card = plan?.cards.find((c) => c.id === cardId);
  if (!plan || !card?.materials) return;
  const available = { wan: canDrawPictures(), pixabay: canUsePixabay() };
  // Only ever try a provider that is actually on: a colouring sheet (always
  // "wan") must not block a teen/adult lesson's Pixabay photos just because
  // Wan itself is off - the common production shape (D46: either may be off).
  const todo = wanted(card.materials, await themeOf(plan, card)).filter((w) => (!only || w.id === only) && available[w.provider]);
  // A provider that fails outright (bad key, access denied) stays down for
  // the rest of this card; the other provider's items still get tried.
  const down = new Set<"wan" | "pixabay">();
  for (let i = 0; i < todo.length; i++) {
    const item = todo[i];
    if (down.has(item.provider)) continue;
    // Pixabay is free (H331: it must not spend from Wan's paid monthly
    // allowance - the images_free meter already prices it at nothing).
    if (item.provider === "wan" && !(await spend(plan.tutorId))) {
      console.warn(`[plan images] ${plan.tutorId} has used this month's pictures`);
      break;
    }
    await updateCard(planId, cardId, (c) =>
      c.building ? { building: { since: new Date().toISOString(), step: `Drawing pictures (${i + 1} of ${todo.length})` } } : null,
    );
    let name: string | undefined;
    let credit: { name: string; sourceUrl: string } | undefined;
    if (item.provider === "pixabay") {
      const photo = await withUsage({ purpose: "image", tutorId: plan.tutorId }, () => searchPhoto(item.prompt));
      if (!photo) {
        // No safe/relevant result, rate-limited, or unreachable: this slide
        // keeps its emoji - never a broken layout, never a hard failure.
        // Nothing was spent from the month, so nothing to refund either.
        continue;
      }
      name = await savePlanImage(planId, photo.data, photo.ext);
      credit = photo.credit;
    } else {
      try {
        // Pictures are priced apart from the plan's writing, still the plan's tutor's.
        const [image] = await withUsage({ purpose: "image", tutorId: plan.tutorId }, () =>
          oneAtATime(() => drawPictures(item.prompt, 1)),
        );
        name = await savePlanImage(planId, image.data, image.ext);
      } catch (e) {
        // Refused or unreachable: this slide keeps its emoji, and the picture
        // is not counted against the month.
        console.warn("[plan images]", e instanceof PictureError ? e.message : e);
        await refund(plan.tutorId);
        // The service refuses this account outright: the rest of its items
        // would fail too - but a working Pixabay item still gets its turn.
        if (e instanceof Error && /AccessDenied|InvalidApiKey|not set up/i.test(e.message)) down.add("wan");
        continue;
      }
    }
    const saved = await updateCard(planId, cardId, (c) => {
      if (!c.materials) return null;
      const put = <T extends { id: string; image?: string; imageCredit?: typeof credit }>(list: T[]) =>
        list.map((x) => (x.id === item.id ? { ...x, image: name, ...(credit && { imageCredit: credit }) } : x));
      return {
        materials: {
          ...c.materials,
          slides: item.kind === "slide" ? put(c.materials.slides) : c.materials.slides,
          sheets: item.kind === "sheet" ? put(c.materials.sheets) : c.materials.sheets,
        },
      };
    });
    // The slide went while it was drawn (deleted, or the lesson rebuilt).
    const landed = saved?.card.materials &&
      [...saved.card.materials.slides, ...saved.card.materials.sheets].some((x) => x.image === name);
    if (!landed) await deletePlanImage(name);
  }
}

/** Every picture the kept versions of these plans' lessons show (F06-T04). */
async function keptVersionImages(planIds: readonly string[]): Promise<string[]> {
  const kept = (await Promise.all(planIds.map((id) => listPlanRevisions(id)))).flat();
  return kept
    .flatMap((c) => c.revisions.flatMap((r) => [...r.slides, ...r.sheets].map((x) => x.image)))
    .filter((n): n is string => Boolean(n));
}

/** Pictures the old materials had that nothing shows any more: deleted. */
export async function dropUnused(tutorId: string, old: LessonMaterials | undefined): Promise<void> {
  if (!old) return;
  // Slides held aside (Undo, the AI's proposals) are the lesson's too.
  const before = [...old.slides, ...old.sheets, ...(old.held ?? []).map((h) => h.slide)].map((x) => x.image).filter((n): n is string => Boolean(n));
  if (!before.length) return;
  const plans = await listPlans(tutorId);
  const inUse = new Set(
    plans.flatMap((p: { cards: PlanCard[] }) =>
      p.cards.flatMap((c) =>
        [...(c.materials?.slides ?? []), ...(c.materials?.sheets ?? []), ...(c.materials?.held ?? []).map((h) => h.slide)].map((x) => x.image),
      ),
    ),
  );
  // Kept versions of the lessons (F06-T04) show them too: one put back must be whole.
  for (const id of await keptVersionImages(plans.map((p) => p.id))) inUse.add(id);
  await Promise.all(before.filter((n) => !inUse.has(n)).map((n) => deletePlanImage(n)));
}

/** Used by the admin view later; here so the cap has one reader. */
export async function picturesLeft(tutorId: string): Promise<number> {
  const t = await getTutor(tutorId);
  const used = t?.planImages?.month === thisMonth() ? t.planImages.count : 0;
  return Math.max(0, PER_MONTH - used);
}
