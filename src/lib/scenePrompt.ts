import { z } from "zod";
import { MODEL_FAST, complete } from "./llm";
import type { GameStyle } from "./gameStyles";
import { AGE_UNKNOWN } from "./learnerContext";
import { isChild } from "./profile";
import type { Lesson, StudentProfile } from "./types";

const SceneSchema = z.object({
  scene: z
    .string()
    .min(20)
    .max(600)
    .describe("The picture, in English, as one paragraph for an image model"),
});

const SYSTEM = `You describe one picture for a learner's English homework.

The learner will look at it and answer three things: describe what you see, say
what you think will happen next, and give three adjectives for the situation.
So the picture must:
- show a single clear moment with something happening - people or animals in
  the middle of doing something, not a calm landscape;
- leave an obvious "what happens next" (a ball about to land, a cake about to
  fall, a storm arriving, someone about to open a door);
- have a mood that invites adjectives (busy, messy, surprising, cosy, windy);
- give the learner words to practise from this lesson - if they struggled with
  the past tense, show actions that are easy to narrate; if the lesson was
  about food, put food in it.

Rules:
- Safe and friendly for the learner described below. No violence, weapons, injury, fear,
  romance, religion or politics, whatever the lesson discussed.
- No text, signs, letters or numbers anywhere in the picture.
- Never name a game, brand, film or character. Describe what things look like.
- One paragraph, concrete and visual: who, doing what, where, what is about
  to happen. 40 to 90 words.`;

/**
 * What the scene is written from: who the learner is, what the lesson was,
 * and the programme's topics to avoid. Those are a hard limit everywhere,
 * picture ideas included (PREFERENCE_RULES in profile.ts), and the picture was
 * the one thing made for a learner that never heard them (F01-T11 audit).
 * The rest of the programme stays out on purpose: a curriculum such as Bible
 * stories is not for a homework picture, which the rules above keep free of
 * religion. Pure, so the tests read it.
 */
export function sceneBrief(lesson: Pick<Lesson, "summary">, previous?: string, profile?: StudentProfile): string {
  const s = lesson.summary;
  const avoid = profile?.learning?.avoid?.trim();
  return [
    isChild(profile)
      ? `Learner: a child${profile?.age ? ` of ${profile.age}` : ` of about ${AGE_UNKNOWN}`}`
      : `Learner: ${profile?.age ? `${profile.age} years old` : "a teenager or adult"}. Show their grown-up world, not a cartoon for children.`,
    profile?.about ? `About them: ${profile.about}` : "",
    `Lesson topics: ${s?.covered.join("; ") || "general English"}`,
    `What was hard: ${s?.struggles.map((x) => x.what).join("; ") || "nothing recorded"}`,
    s?.homeworkFocus ? `Practice focus: ${s.homeworkFocus}` : "",
    // Named here only: an image model draws what a scene names, "no spiders" included, and
    // the scene is all the drawing service is sent.
    avoid ? `Topics the family asked to avoid - leave them out of the picture entirely, and never name them in the scene: ${avoid}` : "",
    previous ? `\nA different scene from this one, which was used already:\n${previous}` : "",
  ]
    .filter(Boolean)
    .join("\n");
}

/**
 * The scene for a lesson's homework picture, from the summary rather than the
 * raw transcript: shorter, already free of the student's name, and it says
 * what was hard. A previous scene can be passed so a redraw differs.
 */
export async function writeScene(
  lesson: Lesson,
  style: GameStyle,
  previous?: string,
  profile?: StudentProfile,
): Promise<string> {
  const { scene } = await complete({
    system: SYSTEM,
    user: sceneBrief(lesson, previous, profile),
    schema: SceneSchema,
    schemaName: "Scene",
    model: MODEL_FAST,
    effort: "low",
    maxTokens: 3000,
  });
  return scene;
}

/** The full prompt: the scene, then how it should look. */
export function picturePrompt(scene: string, style: GameStyle): string {
  return `${scene}\n\nStyle: ${style.imageStyle}. Clear composition, one moment, no text anywhere.`;
}
