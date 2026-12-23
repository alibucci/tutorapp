/**
 * drawForCard end-to-end (F04-T04 stage 1, H331 fixes): a Wan failure or
 * Wan-being-off must stop only Wan's own items, never a working Pixabay
 * item on the same card (#1); Pixabay is free and must not spend the
 * tutor's paid monthly allowance (the "150 allowance" question). Fictional
 * accounts only; the store writes under process.cwd()/data, so the suite
 * runs in a temp folder. No real Pixabay/DashScope service is called.
 */
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

process.chdir(mkdtempSync(path.join(tmpdir(), "aloudli-draw-")));
process.env.PIXABAY_PHOTOS = "on";
process.env.PIXABAY_API_KEY = "test-only-key";
delete process.env.HOMEWORK_PICTURE_AI;
delete process.env.DASHSCOPE_API_KEY;

const store = await import("../src/lib/store.ts");
const { drawForCard, picturesOn } = await import("../src/lib/planImages.ts");
const { canDrawSlides } = await import("../src/lib/planImages.ts");

const PNG = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);

function stubPixabay() {
  const real = globalThis.fetch;
  globalThis.fetch = async (url) => {
    const u = String(url);
    if (u.includes("pixabay.com/api/")) {
      return new Response(JSON.stringify({ hits: [{ id: 1, pageURL: "https://pixabay.com/photos/1", webformatURL: "https://pixabay.com/x/1.jpg", user: "Jane" }] }), { status: 200 });
    }
    return new Response(PNG, { status: 200, headers: { "Content-Type": "image/png" } });
  };
  return () => { globalThis.fetch = real; };
}

async function makeTutorAndStudent(age) {
  const tutor = await store.createTutor({ email: `t-${Math.random()}@example.com`, name: "Tutor", passwordHash: "x" });
  const student = await store.createStudent("Learner", tutor.id);
  await store.updateStudent(student.id, { profile: { age } });
  return { tutor, student };
}

test("Wan off, Pixabay on: a card with a colouring sheet (wan) and a slide (pixabay) still gets the slide's photo - a dead provider must not block the other (H331 #1)", async () => {
  assert.ok(!picturesOn(), "Wan is off in this test");
  const restore = stubPixabay();
  try {
    const { tutor, student } = await makeTutorAndStudent(16); // teen: Pixabay theme
    const plan = await store.createPlan({ tutorId: tutor.id, studentId: student.id, durationMinutes: 30 });
    const card = {
      id: "c1",
      topic: "Animals",
      words: [],
      goal: "",
      source: "tutor",
      status: "planned",
      materials: {
        slides: [{ id: "s1", title: "Farm", picture: "a cow in a field" }],
        sheets: [{ id: "sh1", kind: "coloring", title: "Colour", items: ["cow"], picture: "a cow" }],
        videos: [],
        builtAt: new Date().toISOString(),
      },
    };
    await store.updatePlan(plan.id, { cards: [card] });

    await drawForCard(plan.id, card.id);

    const after = await store.getPlan(plan.id);
    const slide = after.cards[0].materials.slides[0];
    const sheet = after.cards[0].materials.sheets[0];
    assert.ok(slide.image, "the Pixabay slide still got its photo");
    assert.deepEqual(slide.imageCredit, { name: "Jane", sourceUrl: "https://pixabay.com/photos/1" });
    assert.ok(!sheet.image, "the colouring sheet (wan-only) has no photo while Wan is off - it keeps its outline, not a crash");
  } finally {
    restore();
  }
});

test("Pixabay items do not spend the tutor's paid monthly allowance (H331: free photos must not count against the 150 cap)", async () => {
  const restore = stubPixabay();
  try {
    const { tutor, student } = await makeTutorAndStudent(30); // adult: Pixabay theme
    const plan = await store.createPlan({ tutorId: tutor.id, studentId: student.id, durationMinutes: 30 });
    const card = {
      id: "c1",
      topic: "Travel",
      words: [],
      goal: "",
      source: "tutor",
      status: "planned",
      materials: {
        slides: [{ id: "s1", title: "Airport", picture: "an airport gate" }],
        sheets: [],
        videos: [],
        builtAt: new Date().toISOString(),
      },
    };
    await store.updatePlan(plan.id, { cards: [card] });

    await drawForCard(plan.id, card.id);

    const after = await store.getPlan(plan.id);
    assert.ok(after.cards[0].materials.slides[0].image, "the photo was drawn");
    const spentTutor = await store.getTutor(tutor.id);
    assert.equal(spentTutor.planImages?.count ?? 0, 0, "a free Pixabay photo spent nothing from the month");
  } finally {
    restore();
  }
});

test("picturesOn() || canDrawSlides(...) starts drawing whenever Wan is on, even for a teen/adult card with Pixabay off (H331 #4, exact plans.ts expression)", async () => {
  delete process.env.PIXABAY_PHOTOS;
  process.env.HOMEWORK_PICTURE_AI = "on";
  process.env.DASHSCOPE_API_KEY = "test-only";
  try {
    assert.ok(picturesOn());
    const { tutor: t1, student: teen } = await makeTutorAndStudent(16);
    const plan1 = await store.createPlan({ tutorId: t1.id, studentId: teen.id, durationMinutes: 30 });
    const card1 = { id: "c1", topic: "x", words: [], goal: "", source: "tutor", status: "planned" };
    assert.equal(picturesOn() || (await canDrawSlides(plan1, card1)), true, "Wan on alone must start drawing for a teen card, Pixabay off: the colouring sheet still needs drawing");

    const { tutor: t2, student: none } = await makeTutorAndStudent(undefined);
    const plan2 = await store.createPlan({ tutorId: t2.id, studentId: none.id, durationMinutes: 30 });
    assert.equal(picturesOn() || (await canDrawSlides(plan2, card1)), true, "Wan on alone must start drawing for a card with no look at all too");
  } finally {
    delete process.env.HOMEWORK_PICTURE_AI;
    delete process.env.DASHSCOPE_API_KEY;
    process.env.PIXABAY_PHOTOS = "on";
  }
});
